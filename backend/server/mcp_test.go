package server

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"statistics/database"
	"statistics/statistics"

	"github.com/gin-gonic/gin"
	"github.com/modelcontextprotocol/go-sdk/mcp"
)

const testToken = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"

func testRouter(t *testing.T, enabled, token, sites string) http.Handler {
	t.Helper()
	t.Setenv("MCP_ENABLED", enabled)
	t.Setenv("MCP_TOKEN", token)
	t.Setenv("MCP_ALLOWED_SITES", sites)
	r := gin.New()
	registerRoutes(r, "/api/v1")
	return r
}

func TestMCPRoute(t *testing.T) {
	for _, tc := range []struct{ enabled, token, sites string }{
		{"", testToken, "a.hu"},
		{"false", testToken, "a.hu"},
		{"invalid", testToken, "a.hu"},
		{"true", "", "a.hu"},
		{"true", "short", "a.hu"},
		{"true", testToken, " "},
		{"true", testToken, "*"},
	} {
		r := testRouter(t, tc.enabled, tc.token, tc.sites)
		for path, want := range map[string]int{"/mcp": 404, "/api/v1/health": 200} {
			w := httptest.NewRecorder()
			method := "POST"
			if want == 200 {
				method = "GET"
			}
			r.ServeHTTP(w, httptest.NewRequest(method, path, nil))
			if w.Code != want {
				t.Errorf("%s with enabled=%q: %d", path, tc.enabled, w.Code)
			}
		}
	}
	r := testRouter(t, "true", testToken, "a.hu")
	for _, tc := range []struct {
		method, path, token, origin string
		size, want                  int
	}{
		{"POST", "/mcp", "", "", 0, 401},
		{"POST", "/mcp", "bad", "", 0, 401},
		{"POST", "/mcp", testToken, "https://outside.example", 0, 403},
		{"GET", "/mcp", testToken, "", 0, 405},
		{"DELETE", "/mcp", testToken, "", 0, 405},
		{"POST", "/mcp", testToken, "", 65537, 413},
		{"POST", "/api/v1/mcp", testToken, "", 0, 404},
	} {
		w := httptest.NewRecorder()
		req := httptest.NewRequest(tc.method, tc.path, strings.NewReader(strings.Repeat("x", tc.size)))
		req.Header.Set("Accept", "application/json, text/event-stream")
		req.Header.Set("Content-Type", "application/json")
		if tc.token != "" {
			req.Header.Set("Authorization", "Bearer "+tc.token)
		}
		if tc.origin != "" {
			req.Header.Set("Origin", tc.origin)
		}
		r.ServeHTTP(w, req)
		if w.Code != tc.want || (tc.path == "/mcp" && w.Header().Get("Access-Control-Allow-Origin") != "") {
			t.Errorf("%s %s: got %d %v, want %d", tc.method, tc.path, w.Code, w.Header(), tc.want)
		}
	}
}

type tokenTransport struct{}

func (tokenTransport) RoundTrip(req *http.Request) (*http.Response, error) {
	r := req.Clone(req.Context())
	r.Header.Set("Authorization", "Bearer "+testToken)
	return http.DefaultTransport.RoundTrip(r)
}

func connectMCP(t *testing.T) *mcp.ClientSession {
	t.Helper()
	routers := []http.Handler{
		testRouter(t, "true", testToken, "a.hu, shop.hu"),
		testRouter(t, "true", testToken, "a.hu, shop.hu"),
	}
	var n atomic.Uint32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		routers[n.Add(1)%2].ServeHTTP(w, r)
	}))
	t.Cleanup(srv.Close)
	client := mcp.NewClient(&mcp.Implementation{Name: "stats-test", Version: "1"}, nil)
	session, err := client.Connect(t.Context(), &mcp.StreamableClientTransport{
		Endpoint:   srv.URL + "/mcp",
		HTTPClient: &http.Client{Transport: tokenTransport{}, Timeout: 5 * time.Second},
		MaxRetries: -1,
	}, nil)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { session.Close() })
	return session
}

func callTool(t *testing.T, s *mcp.ClientSession, name string, args map[string]any) map[string]any {
	t.Helper()
	res, err := s.CallTool(t.Context(), &mcp.CallToolParams{Name: name, Arguments: args})
	if err != nil {
		t.Fatal(err)
	}
	if res.IsError {
		t.Fatalf("%s: %v", name, res.Content[0])
	}
	data, err := json.Marshal(res.StructuredContent)
	if err != nil {
		t.Fatal(err)
	}
	var out map[string]any
	if err := json.Unmarshal(data, &out); err != nil {
		t.Fatal(err)
	}
	return out
}

func TestMCPDiscoveryAndGuards(t *testing.T) {
	s := connectMCP(t)
	list, err := s.ListTools(t.Context(), nil)
	if err != nil {
		t.Fatal(err)
	}
	var names []string
	for _, tool := range list.Tools {
		if tool.Annotations == nil || !tool.Annotations.ReadOnlyHint {
			t.Errorf("%s missing read-only hint", tool.Name)
		}
		names = append(names, tool.Name)
	}
	slices.Sort(names)
	if strings.Join(names, ",") != "active_sessions,compare_periods,list_sites,top_pages,traffic_insights,traffic_series,traffic_summary,weekly_summary" {
		t.Fatal(names)
	}
	if got := fmt.Sprint(callTool(t, s, "list_sites", map[string]any{})["sites"]); got != "[a.hu shop.hu]" {
		t.Fatal(got)
	}
	for _, tc := range []struct {
		name string
		args map[string]any
	}{
		{"active_sessions", map[string]any{"site": ""}},
		{"traffic_insights", map[string]any{"site": "b.hu"}},
		{"weekly_summary", map[string]any{"site": "b.hu"}},
		{"top_pages", map[string]any{"site": "b.hu"}},
		{"traffic_series", map[string]any{"site": "b.hu"}},
		{"compare_periods", map[string]any{"site": "b.hu"}},
		{"traffic_summary", map[string]any{"site": "b.hu"}},
		{"traffic_summary", map[string]any{"site": "a.hu", "from": "2020-01-01T00:00:00Z"}},
		{"compare_periods", map[string]any{"site": "a.hu", "from": "2020-01-01", "to": "2020-01-02"}},
		{"compare_periods", map[string]any{"site": "a.hu", "from": "2020-01-01T00:00:00Z", "to": "2020-07-02T00:00:00Z"}},
		{"traffic_summary", map[string]any{"site": "a.hu", "from": "2020-01-02T00:00:00Z", "to": "2020-01-02T00:00:00Z"}},
		{"traffic_series", map[string]any{"site": "a.hu", "intervals": 101}},
		{"traffic_series", map[string]any{"site": "a.hu", "intervals": 0}},
		{"top_pages", map[string]any{"site": "a.hu", "limit": 51}},
		{"top_pages", map[string]any{"site": "a.hu", "limit": 0}},
	} {
		res, err := s.CallTool(t.Context(), &mcp.CallToolParams{Name: tc.name, Arguments: tc.args})
		if err != nil {
			t.Fatalf("%s: %v", tc.name, err)
		}
		if !res.IsError {
			t.Errorf("%s accepted %v", tc.name, tc.args)
		}
	}
}

func TestMCPAnalytics(t *testing.T) {
	useMetricsFixture(t)
	s := connectMCP(t)
	args := map[string]any{"site": "a.hu", "from": "2020-01-02T01:00:00+01:00", "to": "2020-01-03T00:00:00Z"}
	summary := callTool(t, s, "traffic_summary", args)
	if summary["sessions"] != 2.0 || summary["requests"] != 3.0 || summary["bounceRate"] != 50.0 || summary["from"] != "2020-01-02T00:00:00Z" {
		t.Error(summary)
	}
	comp := callTool(t, s, "compare_periods", args)
	delta := comp["change"].(map[string]any)
	if delta["sessions"] != 1.0 || delta["sessionsPercent"] != 100.0 || delta["requestsPercent"] != 200.0 || delta["bounceRatePoints"] != -50.0 {
		t.Error(comp)
	}
	empty := callTool(t, s, "compare_periods", map[string]any{"site": "shop.hu"})
	if empty["change"].(map[string]any)["sessionsPercent"] != nil || empty["current"].(map[string]any)["bounceRate"] != nil {
		t.Error(empty)
	}
	pages := callTool(t, s, "top_pages", args)
	data, _ := json.Marshal(pages["pages"])
	if string(data) != `[{"count":2,"page":"/p"}]` {
		t.Error(string(data))
	}
	args["intervals"] = 24
	series := callTool(t, s, "traffic_series", args)["series"].([]any)
	if len(series) != 24 || series[0].(map[string]any)["uniqueSessions"] != 1.0 || series[1].(map[string]any)["totalRequests"] != 0.0 || series[3].(map[string]any)["totalRequests"] != 1.0 {
		t.Error(series)
	}
	active := callTool(t, s, "active_sessions", map[string]any{"site": "a.hu"})
	if active["sessions"] != 1.0 {
		t.Error(active)
	}
	if err := database.Session.Rollback().Error; err != nil {
		t.Fatal(err)
	}
	res, err := s.CallTool(t.Context(), &mcp.CallToolParams{Name: "traffic_summary", Arguments: map[string]any{"site": "a.hu"}})
	if err != nil || !res.IsError || len(res.Content) != 1 || res.Content[0].(*mcp.TextContent).Text != "analytics query failed" {
		t.Fatalf("database error: %v %v", res, err)
	}
}

func TestMCPWeeklyInsights(t *testing.T) {
	useMetricsFixture(t)
	week := statistics.CompletedWeek("shop.hu", time.Now())
	if err := database.Session.Exec(`INSERT INTO pg_temp.web_metrics (site,session_id,page,timestamp) VALUES
 ('shop.hu','private','/prev',?),
 ('shop.hu','private',?,?),
 ('shop.hu','private','/final#secret',?),
 ('shop.hu','private2','/new',?),
 ('b.hu','other','/other',?),
 ('shop.hu','next','/boundary',?)`,
		week.From.Add(-time.Hour), "/new?secret", week.From, week.From.Add(time.Minute), week.To.Add(-time.Second), week.From, week.To).Error; err != nil {
		t.Fatal(err)
	}
	s := connectMCP(t)
	report := callTool(t, s, "weekly_summary", map[string]any{"site": "shop.hu"})
	if report["current"].(map[string]any)["sessions"] != 2.0 || report["change"].(map[string]any)["requests"] != 2.0 ||
		len(report["highlights"].([]any)) == 0 || len(report["possibleExplanations"].([]any)) == 0 ||
		report["gains"].([]any)[0].(map[string]any)["page"] != "/new" || report["losses"].([]any)[0].(map[string]any)["page"] != "/prev" {
		t.Fatal(report)
	}
	details := callTool(t, s, "traffic_insights", map[string]any{"site": "shop.hu", "from": week.From.Format(time.RFC3339), "to": week.To.Format(time.RFC3339)})
	if len(details["journeys"].([]any)) != 3 || len(details["heatmap"].([]any)) != 7 {
		t.Fatal(details)
	}
	data, _ := json.Marshal([]any{report, details})
	for _, s := range []string{"private", "secret", "/other", "/boundary"} {
		if strings.Contains(string(data), s) {
			t.Fatalf("unexpected %q in result", s)
		}
	}
}
