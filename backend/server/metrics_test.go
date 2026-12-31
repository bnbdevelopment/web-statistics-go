package server

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"

	"statistics/database"
	"statistics/statistics"

	"github.com/gin-gonic/gin"
	"gorm.io/driver/postgres"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
)

func useMetricsFixture(t *testing.T) {
	t.Helper()
	old := database.Session
	database.Session = metricsFixture(t)
	t.Cleanup(func() { database.Session = old })
}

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
	if err := tx.Exec("CREATE TEMP TABLE web_metrics (site text, session_id text, page text, timestamp timestamptz, id bigserial) ON COMMIT DROP").Error; err != nil {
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
	useMetricsFixture(t)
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
	for _, q := range []string{"intervals=10001", "from=2020-01-02T00:00:00Z&to=2020-01-02T00:00:00Z", "from=2020-02-01&to=2020-01-01"} {
		w := httptest.NewRecorder()
		r.ServeHTTP(w, httptest.NewRequest("GET", "/graph?"+q, nil))
		if w.Code != 400 {
			t.Errorf("%s returned %d", q, w.Code)
		}
	}
}

func TestDashboardPeriodBoundaries(t *testing.T) {
	useMetricsFixture(t)
	if err := database.Session.Exec(`ALTER TABLE pg_temp.web_metrics
		ADD city text DEFAULT 'Budapest', ADD latitude float, ADD longitude float`).Error; err != nil {
		t.Fatal(err)
	}
	if err := database.Session.Exec(`INSERT INTO pg_temp.web_metrics (site,session_id,page,timestamp) VALUES
		('dst.hu','before','/before','2026-10-24 21:59:59.999999Z'),
		('dst.hu','one','/home','2026-10-24 22:00:00Z'),
		('dst.hu','one','/detail','2026-10-24 22:02:00Z'),
		('dst.hu','two','/last','2026-10-25 22:59:59.999999Z'),
		('dst.hu','next','/next','2026-10-25 23:00:00Z'),
		('other.hu','three','/other','2026-10-24 22:00:00Z')`).Error; err != nil {
		t.Fatal(err)
	}
	r := gin.New()
	registerRoutes(r, "/api")
	for _, period := range []string{
		"from=2026-10-25&to=2026-10-25",
		"from=2026-10-25T00:00:00%2B02:00&to=2026-10-25T23:00:00Z",
	} {
		for _, tc := range []struct {
			path, want string
		}{
			{"/traffic", `{"traffic":2}`},
			{"/get-locations", `{"locations":[{"City":"Budapest","Latitude":0,"Longitude":0,"UserCount":2}]}`},
			{"/active", `{"count":2}`},
			{"/time", `{"avgTimeSpent":1}`},
			{"/bounce-rate", `{"bounceRate":50}`},
			{"/sites", `[{"page":"/detail","count":1},{"page":"/home","count":1},{"page":"/last","count":1}]`},
			{"/statistics/unique-pages", `{"pages":["/detail","/home","/last"]}`},
		} {
			w := httptest.NewRecorder()
			r.ServeHTTP(w, httptest.NewRequest("GET", "/api"+tc.path+"?page=dst.hu&"+period, nil))
			if w.Code != 200 || w.Body.String() != tc.want {
				t.Errorf("%s %s: %d %s, want %s", tc.path, period, w.Code, w.Body, tc.want)
			}
		}
	}
	for _, tc := range []struct {
		path, key     string
		length, index int
		want          float64
	}{
		{"/graph", "totalRequests", 1, 0, 3},
		{"/statistics/traffic-by-day-of-week", "count", 7, 6, 2},
		{"/statistics/traffic-by-hour-of-day", "count", 24, 0, 1},
		{"/statistics/geotemporal", "hour", 2, 0, 0},
		{"/statistics/landing-pages", "sessions", 2, 0, 1},
		{"/statistics/exit-pages", "exits", 2, 0, 1},
		{"/cohort", "total_users", 1, 0, 2},
	} {
		w := httptest.NewRecorder()
		r.ServeHTTP(w, httptest.NewRequest("GET", "/api"+tc.path+"?site=dst.hu&from=2026-10-25&to=2026-10-25&intervals=1", nil))
		var rows []map[string]any
		if err := json.Unmarshal(w.Body.Bytes(), &rows); err != nil || len(rows) != tc.length || rows[tc.index][tc.key] != tc.want {
			t.Errorf("%s: %d %s", tc.path, w.Code, w.Body)
		}
	}
}

func TestAlertsCompareOnlyAdjacentPeriod(t *testing.T) {
	useMetricsFixture(t)
	r := gin.New()
	r.GET("/alerts", getAlerts)
	// Jan 2 has a multi-page visit. Jan 3 and 4 each have one hit,
	// sharing a session ID across the local midnight boundary.
	if err := database.Session.Exec(`INSERT INTO pg_temp.web_metrics VALUES
		('a.hu','boundary','/last','2020-01-03 23:00:00Z')`).Error; err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		date     string
		wantDrop bool
	}{
		{"2020-01-03", true},
		{"2020-01-04", false},
	} {
		w := httptest.NewRecorder()
		r.ServeHTTP(w, httptest.NewRequest("GET", "/alerts?site=a.hu&from="+tc.date+"&to="+tc.date, nil))
		var alerts []struct{ Metric string }
		if err := json.Unmarshal(w.Body.Bytes(), &alerts); err != nil || len(alerts) == 0 {
			t.Fatalf("%s: %s", tc.date, w.Body)
		}
		drop := false
		for _, alert := range alerts {
			if alert.Metric == "Engagement score" {
				drop = true
			}
		}
		if drop != tc.wantDrop {
			t.Errorf("%s: %s", tc.date, w.Body)
		}
	}
}

func TestDashboardRejectsInvalidPeriods(t *testing.T) {
	r := gin.New()
	registerRoutes(r, "/api")
	for _, path := range []string{
		"/traffic", "/active", "/time", "/sites", "/graph", "/get-locations", "/bounce-rate",
		"/cohort", "/average-journey", "/statistics/unique-pages", "/statistics/traffic-by-day-of-week",
		"/statistics/traffic-by-hour-of-day", "/statistics/archetypes", "/statistics/funnel",
		"/statistics/engagement", "/statistics/alerts", "/statistics/geotemporal",
		"/statistics/landing-pages", "/statistics/exit-pages",
	} {
		for _, query := range []string{"from=bad", "to=bad", "from=2026-03-30&to=2026-03-29"} {
			w := httptest.NewRecorder()
			r.ServeHTTP(w, httptest.NewRequest("GET", "/api"+path+"?"+query, nil))
			if w.Code != http.StatusBadRequest {
				t.Errorf("%s?%s returned %d", path, query, w.Code)
			}
		}
	}
}

func TestSharedSessionIDAcrossSites(t *testing.T) {
	useMetricsFixture(t)
	if err := database.Session.Exec(`INSERT INTO pg_temp.web_metrics (site,session_id,page,timestamp) VALUES
 ('first.hu','shared','/first','2021-06-01 12:00Z'),
 ('second.hu','shared','/second','2021-06-01 12:02Z')`).Error; err != nil {
		t.Fatal(err)
	}
	r := gin.New()
	registerRoutes(r, "/api")
	for path, want := range map[string]string{
		"/traffic": `"traffic":2`, "/bounce-rate": `"bounceRate":100`, "/time": `"avgTimeSpent":0`,
		"/graph": `"uniqueSessions":2`, "/cohort": `"total_users":2`, "/average-journey": `"links":null`,
	} {
		w := httptest.NewRecorder()
		r.ServeHTTP(w, httptest.NewRequest("GET", "/api"+path+"?from=2021-06-01&to=2021-06-01&intervals=1", nil))
		if w.Code != 200 || !strings.Contains(w.Body.String(), want) {
			t.Errorf("%s: %d %s", path, w.Code, w.Body)
		}
	}
}

func TestDashboardDatabaseFailure(t *testing.T) {
	useMetricsFixture(t)
	if err := database.Session.Rollback().Error; err != nil {
		t.Fatal(err)
	}
	r := gin.New()
	registerRoutes(r, "/api")
	for _, path := range []string{"traffic", "time", "get-locations", "bounce-rate", "graph", "sites", "cohort", "average-journey", "statistics/insights", "statistics/alerts", "statistics/funnel"} {
		w := httptest.NewRecorder()
		r.ServeHTTP(w, httptest.NewRequest("GET", "/api/"+path, nil))
		if w.Code != 500 {
			t.Errorf("%s returned %d", path, w.Code)
		}
	}
}
