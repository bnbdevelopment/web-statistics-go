package server

import (
	"encoding/json"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"

	"statistics/database"
	"statistics/statistics"
	"statistics/structs"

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

func TestGraphActiveUsersPeak(t *testing.T) {
	useMetricsFixture(t)
	if err := database.Session.Exec(`INSERT INTO pg_temp.web_metrics (site,session_id,page,timestamp) VALUES
 ('peak-a.hu','lookback','/p','2022-05-01 11:58:00Z'),
 ('peak-a.hu','b0-a','/p','2022-05-01 12:01:00Z'),
 ('peak-a.hu','b0-chain','/p','2022-05-01 12:10:00Z'),
 ('peak-a.hu','b0-chain','/p','2022-05-01 12:13:00Z'),
 ('peak-a.hu','b0-chain','/p','2022-05-01 12:16:00Z'),
 ('peak-a.hu','b0-b','/p','2022-05-01 12:17:00Z'),
 ('peak-a.hu','b0-c','/p','2022-05-01 12:18:00Z'),
 ('peak-a.hu','b0-c','/p','2022-05-01 12:18:00Z'),
 ('peak-a.hu','b1-first','/p','2022-05-01 13:00:00Z'),
 ('peak-a.hu','b1-second','/p','2022-05-01 13:05:00Z'),
 ('peak-a.hu','b1-carry','/p','2022-05-01 13:58:00Z'),
 ('peak-a.hu','shared-peak','/p','2022-05-01 16:10:00Z'),
 ('peak-b.hu','shared-peak','/p','2022-05-01 16:11:00Z')`).Error; err != nil {
		t.Fatal(err)
	}
	r := gin.New()
	r.GET("/graph", statistics.GetTrafficStats)

	w := httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/graph?site=peak-a.hu&from=2022-05-01T12:00:00Z&to=2022-05-01T17:00:00Z&intervals=5", nil))
	if w.Code != http.StatusOK {
		t.Fatalf("status %d: %s", w.Code, w.Body)
	}
	var rows []statistics.TrafficStat
	if err := json.Unmarshal(w.Body.Bytes(), &rows); err != nil {
		t.Fatal(err)
	}
	if len(rows) != 5 {
		t.Fatalf("got %d buckets, want 5: %s", len(rows), w.Body)
	}
	want := []struct {
		interval, uniqueSessions, totalRequests, activeUsers int
		peakActiveAt                                         string
	}{
		{0, 4, 7, 3, "2022-05-01T12:18:00Z"},
		{1, 3, 3, 1, "2022-05-01T13:00:00Z"},
		{2, 0, 0, 1, "2022-05-01T14:00:00Z"},
		{3, 0, 0, 0, ""},
		{4, 1, 1, 1, "2022-05-01T16:10:00Z"},
	}
	for i, exp := range want {
		got := rows[i]
		if got.Interval != exp.interval || got.UniqueSessions != exp.uniqueSessions ||
			got.TotalRequests != exp.totalRequests || got.ActiveUsers != exp.activeUsers ||
			got.PeakActiveAt != exp.peakActiveAt {
			t.Errorf("bucket %d: got %+v, want %+v", i, got, exp)
		}
	}
	var rawRows []map[string]any
	if err := json.Unmarshal(w.Body.Bytes(), &rawRows); err != nil {
		t.Fatal(err)
	}
	if _, exists := rawRows[3]["peakActiveAt"]; exists {
		t.Errorf("empty bucket 3 should omit peakActiveAt: %v", rawRows[3])
	}

	// Lookback session from 11:58Z overlaps b0-a at 12:01Z.
	w = httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/graph?site=peak-a.hu&from=2022-05-01T12:00:00Z&to=2022-05-01T12:06:00Z&intervals=1", nil))
	if w.Code != http.StatusOK {
		t.Fatalf("lookback status %d: %s", w.Code, w.Body)
	}
	var lookbackRows []statistics.TrafficStat
	if err := json.Unmarshal(w.Body.Bytes(), &lookbackRows); err != nil {
		t.Fatal(err)
	}
	if len(lookbackRows) != 1 || lookbackRows[0].ActiveUsers != 2 || lookbackRows[0].PeakActiveAt != "2022-05-01T12:01:00Z" {
		t.Errorf("lookback bucket: got %+v", lookbackRows)
	}

	// Shared session_id across different sites counts as 2 concurrently active sessions.
	w = httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/graph?from=2022-05-01T12:00:00Z&to=2022-05-01T17:00:00Z&intervals=5", nil))
	if w.Code != http.StatusOK {
		t.Fatalf("all-sites status %d: %s", w.Code, w.Body)
	}
	var allRows []statistics.TrafficStat
	if err := json.Unmarshal(w.Body.Bytes(), &allRows); err != nil {
		t.Fatal(err)
	}
	if len(allRows) != 5 || allRows[4].UniqueSessions != 2 || allRows[4].ActiveUsers != 2 || allRows[4].PeakActiveAt != "2022-05-01T16:11:00Z" {
		t.Errorf("cross-site bucket 4: got %+v", allRows)
	}
}

func TestFaviconValidation(t *testing.T) {
	for _, raw := range []string{"", "localhost", "127.0.0.1", "10.0.0.1", "http://192.168.1.5/test", "foo.local", "foo.internal", "https://user:pass@example.com", "not-a-domain"} {
		if _, ok := normalizePublicHost(raw); ok {
			t.Errorf("expected normalizePublicHost(%q) to reject", raw)
		}
	}
	for _, raw := range []string{"example.hu", "https://Example.HU/page", "sub.domain.hu:8443"} {
		if _, ok := normalizePublicHost(raw); !ok {
			t.Errorf("expected normalizePublicHost(%q) to accept", raw)
		}
	}
	for _, ip := range []string{"127.0.0.1", "10.0.0.1", "172.16.0.1", "192.168.1.1", "100.64.0.1", "169.254.1.1", "::1"} {
		if isPublicIP(net.ParseIP(ip)) {
			t.Errorf("expected isPublicIP(%q) == false", ip)
		}
	}
	if !isPublicIP(net.ParseIP("93.184.216.34")) {
		t.Error("expected public IPv4 to be allowed")
	}

	r := gin.New()
	registerRoutes(r, "/api")
	for _, site := range []string{"", "127.0.0.1", "localhost", "unknown.example.hu"} {
		w := httptest.NewRecorder()
		r.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/api/favicon?site="+site, nil))
		if w.Code != http.StatusNotFound {
			t.Errorf("favicon?site=%q returned %d, want 404", site, w.Code)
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

func TestLocationsCountFirstMappedPositionPerSiteSession(t *testing.T) {
	useMetricsFixture(t)
	if err := database.Session.Exec(`ALTER TABLE pg_temp.web_metrics
		ADD city text, ADD latitude float, ADD longitude float`).Error; err != nil {
		t.Fatal(err)
	}
	if err := database.Session.Exec(`INSERT INTO pg_temp.web_metrics (site,session_id,timestamp,city,latitude,longitude) VALUES
		('a.hu','s','2026-01-01 11:00Z','Szeged',46,20),
		('a.hu','s','2026-01-02 10:00Z','Szeged',NULL,20),
		('a.hu','s','2026-01-02 11:00Z','Budapest',47,19),
		('a.hu','s','2026-01-02 11:00Z','Szeged',46,20),
		('a.hu','s','2026-01-02 12:00Z','Budapest',47,19),
		('a.hu','invalid','2026-01-02 12:00Z','Szeged',99,20),
		('b.hu','s','2026-01-02 13:00Z','Budapest',47,19)`).Error; err != nil {
		t.Fatal(err)
	}
	r := gin.New()
	r.GET("/get-locations", getLocations)
	for site, count := range map[string]int{"": 2, "a.hu": 1} {
		w := httptest.NewRecorder()
		r.ServeHTTP(w, httptest.NewRequest("GET", "/get-locations?from=2026-01-02&to=2026-01-02&site="+site, nil))
		var body struct{ Locations []structs.LocationQueryResult }
		if err := json.Unmarshal(w.Body.Bytes(), &body); err != nil || len(body.Locations) != 1 ||
			body.Locations[0].City != "Budapest" || body.Locations[0].UserCount != count {
			t.Errorf("site %q: expected %d sessions in Budapest, got %s", site, count, w.Body)
		}
	}
}

func TestDashboardPeriodBoundaries(t *testing.T) {
	useMetricsFixture(t)
	if err := database.Session.Exec(`ALTER TABLE pg_temp.web_metrics
		ADD city text DEFAULT 'Budapest', ADD latitude float DEFAULT 47, ADD longitude float DEFAULT 19`).Error; err != nil {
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
			{"/get-locations", `{"locations":[{"City":"Budapest","Latitude":47,"Longitude":19,"UserCount":2}]}`},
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
