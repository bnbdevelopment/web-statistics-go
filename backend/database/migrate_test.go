package database

import (
	"os"
	"testing"
	"time"

	"statistics/structs"

	"gorm.io/driver/postgres"
	"gorm.io/gorm"
)

func TestFreshMigrationAndRestart(t *testing.T) {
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
	defer pool.Close()

	tx := db.Begin()
	defer tx.Rollback()
	if err := tx.Exec("CREATE SCHEMA webstats_migration_test").Error; err != nil {
		t.Fatal(err)
	}
	if err := tx.Exec("SET LOCAL search_path TO webstats_migration_test, public").Error; err != nil {
		t.Fatal(err)
	}
	old := Session
	Session = tx
	defer func() { Session = old }()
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
}
