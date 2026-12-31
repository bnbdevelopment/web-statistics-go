package database

import (
	"fmt"
	"log"
	"os"
	"statistics/structs"
	"time"

	"gorm.io/driver/postgres"
	"gorm.io/gorm"
)

var Session *gorm.DB

func DatabaseInitSession() error {
	if err := Connect(); err != nil {
		return err
	}

	return Migrate()
}

// Connect initializes the database session without changing the schema.
func Connect() error {
	host := getEnv("DB_HOST", "timescaledb")
	user := getEnv("DB_USER", "root")
	password := getEnv("DB_PASSWORD", "12345")
	dbname := getEnv("DB_NAME", "statistics")
	port := getEnv("DB_PORT", "5432")
	sslmode := getEnv("DB_SSLMODE", "disable")

	dsn := fmt.Sprintf("host=%s user=%s password=%s dbname=%s port=%s sslmode=%s",
		host, user, password, dbname, port, sslmode)

	db, err := gorm.Open(postgres.Open(dsn), &gorm.Config{})
	if err != nil {
		return err
	}

	// Configure connection pool
	if sqlDB, err := db.DB(); err == nil {
		sqlDB.SetMaxOpenConns(50)
		sqlDB.SetMaxIdleConns(25)
		sqlDB.SetConnMaxLifetime(5 * time.Minute)
	}

	// Start asynchronous batch ingestion worker (10k buffer, 500 batch, 500ms flush)
	InitIngestionQueue(10000, 500, 500*time.Millisecond)

	Session = db
	return nil
}

// Migrate applies the schema changes required by the current backend version.
// It is intentionally separate from Connect so deployments can run it once
// before application containers start.
func Migrate() error {
	return migrate(Session)
}

func migrate(db *gorm.DB) error {
	if db == nil {
		return fmt.Errorf("database session is not initialized")
	}

	return db.Transaction(func(tx *gorm.DB) error {
		// Serialize concurrent Kubernetes migration init containers.
		if err := tx.Exec("SELECT pg_advisory_xact_lock(hashtext('web_statistics_migrate'))").Error; err != nil {
			return err
		}
		fresh := !tx.Migrator().HasTable(&structs.WebMetric{})
		if err := tx.AutoMigrate(&structs.WebMetric{}); err != nil {
			return err
		}

		// Existing tables may have an id-only primary key and live data.
		// Converting those to hypertables requires a separate migration.
		if fresh {
			var available bool
			if err := tx.Raw("SELECT EXISTS (SELECT FROM pg_available_extensions WHERE name = 'timescaledb')").Scan(&available).Error; err != nil {
				return err
			}
			if available {
				if err := tx.Transaction(func(ts *gorm.DB) error {
					if err := ts.Exec("CREATE EXTENSION IF NOT EXISTS timescaledb CASCADE").Error; err != nil {
						return err
					}
					return ts.Exec("SELECT create_hypertable('web_metrics', 'timestamp', if_not_exists => TRUE)").Error
				}); err != nil {
					log.Printf("TimescaleDB unavailable, keeping regular web_metrics table: %v", err)
				}
			}
		}
		for _, query := range []string{
			"CREATE INDEX IF NOT EXISTS idx_web_metrics_site_ts ON web_metrics (site, timestamp DESC)",
			"CREATE INDEX IF NOT EXISTS idx_web_metrics_session_ts ON web_metrics (session_id, timestamp ASC)",
			"CREATE INDEX IF NOT EXISTS idx_web_metrics_site_page_ts ON web_metrics (site, page, timestamp)",
			"CREATE INDEX IF NOT EXISTS idx_web_metrics_city_ts ON web_metrics (city, timestamp)",
		} {
			if err := tx.Exec(query).Error; err != nil {
				return err
			}
		}
		// Isolate optional DDL in a savepoint. A restricted migration role may
		// own the table but lack permission to schedule background jobs.
		if err := tx.Transaction(createHourlyRequests); err != nil {
			log.Printf("Hourly preaggregation unavailable, keeping raw requests: %v", err)
		}
		return nil
	})
}

func createHourlyRequests(tx *gorm.DB) error {
	var installed, hypertable bool
	if err := tx.Raw("SELECT EXISTS (SELECT FROM pg_extension WHERE extname='timescaledb')").Scan(&installed).Error; err != nil || !installed {
		return err
	}
	if err := tx.Raw(`SELECT EXISTS (SELECT FROM timescaledb_information.hypertables
 WHERE hypertable_schema = current_schema() AND hypertable_name = 'web_metrics')`).Scan(&hypertable).Error; err != nil || !hypertable {
		return err
	}

	// WITH NO DATA keeps backfill out of the migration. Real-time mode reads
	// the unmaterialized tail, including all history before the first refresh.
	if err := tx.Exec(`CREATE MATERIALIZED VIEW IF NOT EXISTS web_metrics_hourly
 WITH (timescaledb.continuous, timescaledb.materialized_only = false) AS
 SELECT time_bucket(INTERVAL '1 hour', timestamp) AS hour, site, count(*) AS requests
 FROM web_metrics GROUP BY 1, 2 WITH NO DATA`).Error; err != nil {
		return err
	}
	// TimescaleDB 2.11 cannot compare a NULL start offset on a repeated
	// if_not_exists call. Skip that call when the policy is already present.
	return tx.Exec(`SELECT add_continuous_aggregate_policy('web_metrics_hourly',
 start_offset => NULL, end_offset => INTERVAL '1 hour',
 schedule_interval => INTERVAL '15 minutes', if_not_exists => TRUE)
 WHERE NOT EXISTS (
 SELECT FROM timescaledb_information.continuous_aggregates a
 JOIN timescaledb_information.jobs j ON j.hypertable_schema = a.materialization_hypertable_schema
 AND j.hypertable_name = a.materialization_hypertable_name
 WHERE a.view_schema = current_schema() AND a.view_name = 'web_metrics_hourly'
 AND j.proc_name = 'policy_refresh_continuous_aggregate')`).Error
}

func getEnv(key, defaultValue string) string {
	if value := os.Getenv(key); value != "" {
		return value
	}
	return defaultValue
}
