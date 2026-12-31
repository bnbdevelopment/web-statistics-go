package server

import (
	"encoding/json"
	"net/http/httptest"
	"strings"
	"testing"

	"statistics/database"
	"statistics/statistics"

	"github.com/gin-gonic/gin"
)

func TestInsights(t *testing.T) {
	useMetricsFixture(t)
	if err := database.Session.Exec(`INSERT INTO pg_temp.web_metrics (site,session_id,page,timestamp) VALUES
 ('test.hu','token','/lost','2020-02-02 12:00Z'),
 ('test.hu','token','/a?secret','2020-02-02 23:00Z'),
 ('test.hu','token','//example.org/b#secret','2020-02-02 23:00Z'),
 ('test.hu','token','https://test.hu/a#secret','2020-02-02 23:01Z'),
 ('test.hu','token','/a','2020-02-02 23:02Z'),
 ('test.hu','second','/a','2020-02-03 22:59Z'),
 ('test.hu','token','/next','2020-02-03 23:00Z'),
 ('b.hu','token','/private','2020-02-02 23:01Z')`).Error; err != nil {
		t.Fatal(err)
	}
	r := gin.New()
	registerRoutes(r, "/api/v1")
	fetch := func(site string) statistics.Insights {
		w := httptest.NewRecorder()
		r.ServeHTTP(w, httptest.NewRequest("GET", "/api/v1/statistics/insights?from=2020-02-03&to=2020-02-03&site="+site, nil))
		body := w.Body.String()
		var got statistics.Insights
		if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &got) != nil || strings.Contains(body, "secret") || strings.Contains(body, "token") || strings.Contains(body, "/next") {
			t.Fatalf("%d: %s", w.Code, body)
		}
		return got
	}
	got := fetch("test.hu")
	if len(got.Pages) != 3 || len(got.Journeys) != 4 || got.Heatmap[0][0] != 4 || got.Heatmap[0][23] != 1 || got.Previous.From.Day() != 2 {
		t.Fatalf("insights: %+v", got)
	}
	p := got.Pages[0]
	if p.Page != "/a" || p.Requests != 4 || p.Sessions != 2 || p.Exits != 2 || p.ExitRate == nil || *p.ExitRate != 100 {
		t.Errorf("repeated page: %+v", p)
	}
	for _, p := range got.Pages {
		if p.Page == "/lost" && (p.PreviousSessions != 1 || p.Sessions != 0 || p.ExitRate != nil) {
			t.Errorf("lost: %+v", p)
		}
	}
	for _, j := range got.Journeys {
		if j.From == "/b" && (j.To == nil || *j.To != "/a" || j.Returns != 1 || j.Share != 100) {
			t.Errorf("backtrack: %+v", j)
		}
		if j.From == "/a" && j.To == nil && (j.Transitions != 2 || j.Share != 50) {
			t.Errorf("exits: %+v", j)
		}
	}
	all := fetch("")
	if len(all.Journeys) != 5 {
		t.Errorf("cross-site transitions: %+v", all.Journeys)
	}
	empty := fetch("empty.hu")
	if empty.Pages == nil || empty.Journeys == nil || empty.Anomalies == nil {
		t.Error("empty arrays should be present")
	}
	w := httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest("GET", "/api/v1/statistics/insights?from=no", nil))
	if w.Code != 400 {
		t.Errorf("invalid date: %d", w.Code)
	}
}
