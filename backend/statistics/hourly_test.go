package statistics

import (
	"context"
	"fmt"
	"os"
	"reflect"
	"statistics/database"
	"testing"
	"time"

	"gorm.io/driver/postgres"
	"gorm.io/gorm"
)

func hourlyDB(t *testing.T) *gorm.DB {
	t.Helper()
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("set TEST_DATABASE_URL to test hourly requests")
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
	pool.SetMaxOpenConns(1)
	if err := db.Exec("SET TIME ZONE 'Asia/Kathmandu'").Error; err != nil {
		t.Fatal(err)
	}
	return db
}

const hourlyFixture = `INSERT INTO web_metrics (timestamp, site) VALUES
 ('2026-03-29 00:14:59+00', 'a.hu'),
 ('2026-03-29 00:15:00+00', 'a.hu'),
 ('2026-03-29 01:00:00+00', 'a.hu'),
 ('2026-03-29 01:59:59+00', 'b.hu'),
 ('2026-03-29 03:00:00+00', 'a.hu'),
 ('2026-03-29 04:15:00+00', 'b.hu'),
 ('2026-03-29 04:16:00+00', 'a.hu')`

func checkHourly(t *testing.T, db *gorm.DB) {
	t.Helper()
	h := time.Date(2026, 3, 29, 0, 0, 0, 0, time.UTC)
	for _, tc := range []struct {
		w    Window
		want []HourCount
	}{
		{Window{"", h.Add(15 * time.Minute), h.Add(256 * time.Minute)}, []HourCount{
			{h, 1}, {h.Add(time.Hour), 2}, {h.Add(3 * time.Hour), 1}, {h.Add(4 * time.Hour), 1},
		}},
		{Window{"a.hu", h.Add(15 * time.Minute), h.Add(256 * time.Minute)}, []HourCount{
			{h, 1}, {h.Add(time.Hour), 1}, {h.Add(3 * time.Hour), 1},
		}},
		{Window{"b.hu", h.Add(time.Hour), h.Add(4 * time.Hour)}, []HourCount{{h.Add(time.Hour), 1}}},
		{Window{"", h.Add(15 * time.Minute), h.Add(30 * time.Minute)}, []HourCount{{h, 1}}},
	} {
		got, err := HourlyRequests(context.Background(), db, tc.w)
		if err != nil || !reflect.DeepEqual(got, tc.want) {
			t.Fatalf("%+v: got %v, want %v: %v", tc.w, got, tc.want, err)
		}
	}
}

func TestHourlyRequestsTemporaryTable(t *testing.T) {
	tx := hourlyDB(t).Begin()
	defer tx.Rollback()
	if err := tx.Exec("CREATE TEMP TABLE web_metrics (timestamp timestamptz, site text)").Error; err != nil {
		t.Fatal(err)
	}
	if err := tx.Exec(hourlyFixture).Error; err != nil {
		t.Fatal(err)
	}
	checkHourly(t, tx)
}

func TestHourlyRequestsRealTime(t *testing.T) {
	db := hourlyDB(t)
	var installed bool
	if err := db.Raw("SELECT EXISTS (SELECT FROM pg_extension WHERE extname='timescaledb')").Scan(&installed).Error; err != nil {
		t.Fatal(err)
	}
	if !installed {
		t.Skip("TimescaleDB is not installed")
	}
	// TimescaleDB requires a top-level CALL for a manual refresh.
	schema := fmt.Sprintf("hourly_test_%d", time.Now().UnixNano())
	if err := db.Exec("CREATE SCHEMA " + schema).Error; err != nil {
		t.Fatal(err)
	}
	defer db.Exec("DROP SCHEMA " + schema + " CASCADE")
	if err := db.Exec("SET search_path TO " + schema + ", public").Error; err != nil {
		t.Fatal(err)
	}
	old := database.Session
	database.Session = db
	defer func() { database.Session = old }()
	if err := database.Migrate(); err != nil {
		t.Fatal(err)
	}
	if err := db.Exec(hourlyFixture).Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Exec(`CALL refresh_continuous_aggregate('web_metrics_hourly',
 '2026-03-29 00:00:00+00'::timestamptz, '2026-03-29 03:00:00+00'::timestamptz)`).Error; err != nil {
		t.Fatal(err)
	}
	if !hourlyAvailable(db) {
		t.Fatal("expected to use the real-time aggregate")
	}
	checkHourly(t, db)
	if err := db.Exec("ALTER MATERIALIZED VIEW web_metrics_hourly SET (timescaledb.materialized_only = true)").Error; err != nil {
		t.Fatal(err)
	}
	checkHourly(t, db)
	if err := db.Exec("ALTER MATERIALIZED VIEW web_metrics_hourly SET (timescaledb.materialized_only = false)").Error; err != nil {
		t.Fatal(err)
	}
	var job int
	if err := db.Raw(`SELECT j.job_id FROM timescaledb_information.continuous_aggregates a
 JOIN timescaledb_information.jobs j ON j.hypertable_schema = a.materialization_hypertable_schema
 AND j.hypertable_name = a.materialization_hypertable_name
 WHERE a.view_schema = current_schema() AND a.view_name = 'web_metrics_hourly'
 AND j.proc_name = 'policy_refresh_continuous_aggregate'`).Scan(&job).Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Exec("CALL run_job(?)", job).Error; err != nil {
		t.Fatal(err)
	}
	checkHourly(t, db)

	t.Run("reader without aggregate privileges", func(t *testing.T) {
		tx := db.Begin()
		defer tx.Rollback()
		var superuser bool
		if err := tx.Raw("SELECT rolsuper FROM pg_roles WHERE rolname = current_user").Scan(&superuser).Error; err != nil {
			t.Fatal(err)
		}
		if !superuser {
			t.Skip("requires permission to create and assume a test role")
		}
		for _, sql := range []string{
			"CREATE ROLE " + schema,
			"GRANT USAGE ON SCHEMA " + schema + " TO " + schema,
			"GRANT SELECT ON web_metrics TO " + schema,
			"SET LOCAL ROLE " + schema,
		} {
			if err := tx.Exec(sql).Error; err != nil {
				t.Fatal(err)
			}
		}
		checkHourly(t, tx)
	})

	// A temporary table must never read the permanent table's aggregate.
	if err := db.Exec("CREATE TEMP TABLE web_metrics (timestamp timestamptz, site text)").Error; err != nil {
		t.Fatal(err)
	}
	h := time.Date(2026, 3, 29, 0, 0, 0, 0, time.UTC)
	got, err := HourlyRequests(context.Background(), db, Window{"", h, h.Add(5 * time.Hour)})
	if err != nil || len(got) != 0 {
		t.Fatalf("expected no data from shadowed table, got %v: %v", got, err)
	}
}
