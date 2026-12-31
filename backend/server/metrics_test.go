package server

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"testing"

	"statistics/database"
	"statistics/statistics"

	"github.com/gin-gonic/gin"
	"gorm.io/driver/postgres"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
)

func metricsFixture(t *testing.T) *gorm.DB {
	t.Helper()
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("set TEST_DATABASE_URL to run PostgreSQL integration tests")
	}
	db, err := gorm.Open(postgres.Open(dsn), &gorm.Config{Logger: logger.Default.LogMode(logger.Silent)})
	if err != nil {
		t.Fatal(err)
	}
	pool, err := db.DB()
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { pool.Close() })
	tx := db.Begin()
	if tx.Error != nil {
		t.Fatal(tx.Error)
	}
	t.Cleanup(func() { tx.Rollback() })
	if err := tx.Exec("CREATE TEMP TABLE web_metrics (site text, session_id text, page text, timestamp timestamptz) ON COMMIT DROP").Error; err != nil {
		t.Fatal(err)
	}
	if err := tx.Exec(`INSERT INTO pg_temp.web_metrics VALUES
 ('a.hu','one','/home',now()-interval '3 minutes'),
 ('a.hu','one','/home',now()-interval '1 minute'),
 ('b.hu','two','/other',now()-interval '1 minute'),
 ('a.hu','old','/old','2020-01-01 02:00:00+00'),
 ('a.hu','private1','/p?utm=secret','2020-01-02 00:00:00+00'),
 ('a.hu','private1','https://a.hu/p#secret','2020-01-02 03:00:00+00'),
 ('a.hu','private2','/p','2020-01-02 02:00:00+00'),
 ('b.hu','private3','/private','2020-01-02 01:00:00+00'),
 ('a.hu','boundary','/end','2020-01-03 00:00:00+00')`).Error; err != nil {
		t.Fatal(err)
	}
	return tx
}

func TestDashboardFilters(t *testing.T) {
	old := database.Session
	database.Session = metricsFixture(t)
	t.Cleanup(func() { database.Session = old })
	r := gin.New()
	r.GET("/active", statistics.GetActiveUsers)
	r.GET("/time", statistics.GetTimeOnTheSite)
	r.GET("/sites", statistics.GetUsersByPages)
	r.GET("/graph", statistics.GetTrafficStats)
	for _, tc := range []struct {
		path, key string
		want      float64
	}{
		{"/active?site=a.hu", "count", 1},
		{"/active?site=b.hu&page=a.hu", "count", 1},
		{"/active?page=a.hu", "count", 1},
		{"/active", "count", 2},
		{"/time?site=a.hu", "avgTimeSpent", 2},
		{"/time?site=b.hu&page=a.hu", "avgTimeSpent", 0},
		{"/time?page=a.hu", "avgTimeSpent", 2},
	} {
		w := httptest.NewRecorder()
		r.ServeHTTP(w, httptest.NewRequest(http.MethodGet, tc.path, nil))
		var body map[string]float64
		if err := json.Unmarshal(w.Body.Bytes(), &body); err != nil {
			t.Fatal(err)
		}
		if got, ok := body[tc.key]; !ok || got != tc.want {
			t.Errorf("%s: %s, want %v", tc.path, w.Body, tc.want)
		}
	}
	for _, tc := range []struct {
		path   string
		length int
		key    string
		first  float64
	}{
		{"/sites", 4, "count", 1},
		{"/graph", 2, "totalRequests", 3},
	} {
		w := httptest.NewRecorder()
		r.ServeHTTP(w, httptest.NewRequest("GET", tc.path+"?site=a.hu&from=2020-01-02&to=2020-01-03&intervals=2", nil))
		var rows []map[string]any
		if err := json.Unmarshal(w.Body.Bytes(), &rows); err != nil || len(rows) != tc.length || rows[0][tc.key] != tc.first {
			t.Errorf("%s: %s", tc.path, w.Body)
		}
	}
}

func TestGraphRejectsInvalidBuckets(t *testing.T) {
	r := gin.New()
	r.GET("/graph", statistics.GetTrafficStats)
	for _, q := range []string{"intervals=10001", "from=2020-01-02&to=2020-01-02", "from=2020-02-01&to=2020-01-01"} {
		w := httptest.NewRecorder()
		r.ServeHTTP(w, httptest.NewRequest("GET", "/graph?"+q, nil))
		if w.Code != 400 {
			t.Errorf("%s returned %d", q, w.Code)
		}
	}
}
