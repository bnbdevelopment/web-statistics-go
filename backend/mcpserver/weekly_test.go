package mcpserver

import (
	"strings"
	"testing"
	"time"

	"statistics/statistics"
)

func TestWeeklyCalendar(t *testing.T) {
	for _, tc := range []struct{ at, start, end, next string }{
		{"2026-03-30T00:02:00+02:00", "2026-03-23T00:00:00+01:00", "2026-03-30T00:00:00+02:00", "2026-03-30T00:05:00+02:00"},
		{"2026-10-25T23:59:59+01:00", "2026-10-12T00:00:00+02:00", "2026-10-19T00:00:00+02:00", "2026-10-26T00:05:00+01:00"},
		{"2026-10-26T00:05:00+01:00", "2026-10-19T00:00:00+02:00", "2026-10-26T00:00:00+01:00", "2026-11-02T00:05:00+01:00"},
	} {
		now, err := time.Parse(time.RFC3339, tc.at)
		if err != nil {
			t.Fatal(err)
		}
		w := statistics.CompletedWeek("a.hu", now.UTC())
		if w.Site != "a.hu" || w.From.Format(time.RFC3339) != tc.start || w.To.Format(time.RFC3339) != tc.end || nextRefresh(now).Format(time.RFC3339) != tc.next {
			t.Errorf("%v: %+v, next %v", now, w, nextRefresh(now))
		}
	}
}

func TestWeeklyReportWhenTrafficIsUnchanged(t *testing.T) {
	same := statistics.Summary{Sessions: 12, Requests: 34}
	r := reportFor(compareSummaries(same, same), statistics.Insights{})
	if !strings.Contains(r.Highlights[0], "12 munkamenet") || !strings.Contains(r.Highlights[0], "34 kérés") || len(r.PossibleExplanations) != 0 {
		t.Fatalf("unexpected report: %+v", r)
	}
	empty := reportFor(comparison{}, statistics.Insights{})
	if len(empty.PossibleExplanations) > 0 {
		t.Errorf("no observations for either week: %+v", empty)
	}
}
