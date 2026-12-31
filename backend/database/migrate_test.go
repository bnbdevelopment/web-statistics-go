package database

import (
	"fmt"
	"os"
	"sync"
	"testing"
	"time"

	"statistics/structs"

	"gorm.io/driver/postgres"
	"gorm.io/gorm"
)

func migrationDB(t *testing.T) *gorm.DB {
	t.Helper()
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("set TEST_DATABASE_URL to test database migrations")
	}
	db, err := gorm.Open(postgres.Open(dsn), &gorm.Config{})
	if err != nil {
		t.Fatal(err)
	}
	pool, err := db.DB()
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { pool.Close() })

	tx := db.Begin()
	t.Cleanup(func() { tx.Rollback() })
	if err := tx.Exec("CREATE SCHEMA webstats_migration_test").Error; err != nil {
		t.Fatal(err)
	}
	if err := tx.Exec("SET LOCAL search_path TO webstats_migration_test, public").Error; err != nil {
		t.Fatal(err)
	}
	old := Session
	Session = tx
	t.Cleanup(func() { Session = old })
	return tx
}

func TestLegacyMigrationPreservesOrdinaryTable(t *testing.T) {
	tx := migrationDB(t)
	if err := tx.Exec("CREATE TABLE web_metrics (id bigserial PRIMARY KEY, timestamp timestamptz)").Error; err != nil {
		t.Fatal(err)
	}
	if err := tx.Exec("INSERT INTO web_metrics (timestamp) VALUES (now())").Error; err != nil {
		t.Fatal(err)
	}
	if err := Migrate(); err != nil {
		t.Fatal(err)
	}
	var preserved bool
	if err := tx.Raw(`SELECT count(*) = 1 AND to_regclass('webstats_migration_test.web_metrics_hourly') IS NULL
 FROM web_metrics`).Scan(&preserved).Error; err != nil || !preserved {
		t.Fatalf("expected legacy data without a continuous aggregate: %v", err)
	}
}

func TestConcurrentFreshMigration(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("set TEST_DATABASE_URL to test concurrent database migrations")
	}
	schema := fmt.Sprintf("webstats_concurrent_%d", time.Now().UnixNano())
	admin, err := gorm.Open(postgres.Open(dsn), &gorm.Config{})
	if err != nil {
		t.Fatal(err)
	}
	adminPool, err := admin.DB()
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		_ = admin.Exec("DROP SCHEMA IF EXISTS " + schema + " CASCADE").Error
		_ = adminPool.Close()
	})
	if err := admin.Exec("CREATE SCHEMA " + schema).Error; err != nil {
		t.Fatal(err)
	}

	openScoped := func() *gorm.DB {
		t.Helper()
		db, err := gorm.Open(postgres.Open(dsn), &gorm.Config{})
		if err != nil {
			t.Fatal(err)
		}
		pool, err := db.DB()
		if err != nil {
			t.Fatal(err)
		}
		pool.SetMaxOpenConns(1)
		t.Cleanup(func() { _ = pool.Close() })
		if err := db.Exec("SET search_path TO " + schema + ", public").Error; err != nil {
			t.Fatal(err)
		}
		return db
	}

	db1 := openScoped()
	db2 := openScoped()

	start := make(chan struct{})
	errs := make(chan error, 2)
	var wg sync.WaitGroup
	for _, db := range []*gorm.DB{db1, db2} {
		wg.Add(1)
		go func(conn *gorm.DB) {
			defer wg.Done()
			<-start
			errs <- migrate(conn)
		}(db)
	}
	close(start)
	wg.Wait()
	close(errs)
	for err := range errs {
		if err != nil {
			t.Fatalf("concurrent migrate failed: %v", err)
		}
	}

	if err := admin.Exec("SET search_path TO " + schema + ", public").Error; err != nil {
		t.Fatal(err)
	}
	var exists bool
	if err := admin.Raw(`SELECT to_regclass(?) IS NOT NULL`, schema+".web_metrics").Scan(&exists).Error; err != nil || !exists {
		t.Fatalf("expected web_metrics table in %s: %v", schema, err)
	}

	var installed bool
	if err := admin.Raw("SELECT EXISTS (SELECT FROM pg_extension WHERE extname='timescaledb')").Scan(&installed).Error; err != nil {
		t.Fatal(err)
	}
	if installed {
		var partitioned bool
		if err := admin.Raw(`SELECT EXISTS (SELECT FROM timescaledb_information.hypertables
 WHERE hypertable_schema=? AND hypertable_name='web_metrics')`, schema).Scan(&partitioned).Error; err != nil || !partitioned {
			t.Fatalf("expected hypertable in %s: %v", schema, err)
		}
		var policies int
		if err := admin.Raw(`SELECT count(*) FROM timescaledb_information.continuous_aggregates a
 JOIN timescaledb_information.jobs j ON j.hypertable_schema = a.materialization_hypertable_schema
 AND j.hypertable_name = a.materialization_hypertable_name
 WHERE a.view_schema = ? AND a.view_name = 'web_metrics_hourly'
 AND a.hypertable_schema = ? AND a.hypertable_name = 'web_metrics'
 AND NOT a.materialized_only AND j.proc_name = 'policy_refresh_continuous_aggregate' AND j.scheduled`, schema, schema).Scan(&policies).Error; err != nil || policies != 1 {
			t.Fatalf("expected one scheduled refresh policy, got %d: %v", policies, err)
		}
	}
}

func TestFreshMigrationAndRestart(t *testing.T) {
	tx := migrationDB(t)
	if err := Migrate(); err != nil {
		t.Fatal(err)
	}

	var installed bool
	if err := tx.Raw("SELECT EXISTS (SELECT FROM pg_extension WHERE extname='timescaledb')").Scan(&installed).Error; err != nil {
		t.Fatal(err)
	}
	if installed {
		var partitioned bool
		if err := tx.Raw(`SELECT EXISTS (SELECT FROM timescaledb_information.hypertables
 WHERE hypertable_schema=current_schema() AND hypertable_name='web_metrics')`).Scan(&partitioned).Error; err != nil || !partitioned {
			t.Fatalf("expected hypertable: %v", err)
		}
	}
	now := time.Now()
	rows := []structs.WebMetric{{Timestamp: now, Site: "test.hu"}, {Timestamp: now, Site: "test.hu"}}
	if err := tx.Create(&rows).Error; err != nil {
		t.Fatal(err)
	}
	if rows[0].Id == 0 || rows[0].Id == rows[1].Id {
		t.Fatal("expected distinct generated IDs")
	}
	if err := Migrate(); err != nil {
		t.Fatal(err)
	}
	var count int64
	if err := tx.Table("webstats_migration_test.web_metrics").Count(&count).Error; err != nil || count != 2 {
		t.Fatalf("expected both rows after restart, got %d: %v", count, err)
	}
	if installed {
		var policies int
		if err := tx.Raw(`SELECT count(*) FROM timescaledb_information.continuous_aggregates a
 JOIN timescaledb_information.jobs j ON j.hypertable_schema = a.materialization_hypertable_schema
 AND j.hypertable_name = a.materialization_hypertable_name
 WHERE a.view_schema = current_schema() AND a.view_name = 'web_metrics_hourly'
 AND a.hypertable_schema = current_schema() AND a.hypertable_name = 'web_metrics'
 AND NOT a.materialized_only AND j.proc_name = 'policy_refresh_continuous_aggregate' AND j.scheduled`).Scan(&policies).Error; err != nil || policies != 1 {
			t.Fatalf("expected one scheduled refresh for a real-time aggregate, got %d: %v", policies, err)
		}
		count = 0
		if err := tx.Raw("SELECT requests FROM web_metrics_hourly WHERE site = 'test.hu'").Scan(&count).Error; err != nil || count != 2 {
			t.Fatalf("expected both rows before first refresh, got %d: %v", count, err)
		}
	}
}
