package statistics

import (
	"testing"
	"time"
)

func TestHourlyAnomalies(t *testing.T) {
	loc, err := time.LoadLocation("Europe/Budapest")
	if err != nil {
		t.Fatal(err)
	}
	// The baseline crosses the spring clock change.
	start := time.Date(2026, 3, 30, 9, 0, 0, 0, loc)
	w := Window{"shop", start.Add(5 * time.Minute), start.Add(5*time.Hour + 30*time.Minute)}
	var history []HourCount
	for week, n := range []int64{40, 42, 38, 800} {
		for i := range 7 {
			if i == 3 && week >= 2 {
				continue
			}
			history = append(history, HourCount{start.AddDate(0, 0, -7*(week+1)).Add(time.Duration(i) * time.Hour).UTC(), n})
		}
	}
	rows := []HourCount{{start.UTC(), 100}, {start.Add(time.Hour).UTC(), 140}, {start.Add(4 * time.Hour).UTC(), 46}}
	got, compared := detectAnomalies(w, rows, history, start.Add(7*time.Hour))
	if compared != 3 || len(got) != 2 || got[0].Requests != 140 || got[0].Expected != 41 || got[1].Requests != 0 || got[1].Hour.Hour() != 11 {
		t.Fatalf("anomalies: %+v", got)
	}
	if a, n := detectAnomalies(w, rows, history, start.Add(90*time.Minute)); n != 0 || len(a) != 0 {
		t.Errorf("incomplete hours: %+v", a)
	}
	if a, n := detectAnomalies(w, rows, nil, w.To); n != 0 || len(a) != 0 {
		t.Errorf("no baseline: %+v", a)
	}
}

func TestHeatmapRepeatedHour(t *testing.T) {
	h := time.Date(2026, 10, 25, 0, 0, 0, 0, time.UTC)
	got := heatmap([]HourCount{{h, 2}, {h.Add(time.Hour), 3}, {h.Add(23 * time.Hour), 1}})
	if len(got) != 7 || len(got[0]) != 24 || got[6][2] != 5 || got[0][0] != 1 {
		t.Errorf("heatmap: %+v", got)
	}
}
