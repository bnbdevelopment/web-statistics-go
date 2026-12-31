package statistics

import (
	"cmp"
	"context"
	"math"
	"slices"
	"time"

	"gorm.io/gorm"
)

type Insights struct {
	Current       Window            `json:"current"`
	Previous      Window            `json:"previous"`
	Heatmap       [][]int64         `json:"heatmap"`
	ComparedHours int               `json:"comparedHours"`
	Anomalies     []Anomaly         `json:"anomalies"`
	Pages         []PagePerformance `json:"pages"`
	Journeys      []Journey         `json:"journeys"`
}
type PagePerformance struct {
	Page             string   `json:"page"`
	Sessions         int64    `json:"sessions"`
	PreviousSessions int64    `json:"previousSessions"`
	Requests         int64    `json:"requests"`
	Exits            int64    `json:"exits"`
	ExitRate         *float64 `json:"exitRate"`
}
type Journey struct {
	From        string  `json:"from"`
	To          *string `json:"to"`
	Transitions int64   `json:"transitions"`
	Share       float64 `json:"share"`
	Returns     int64   `json:"returns"`
}
type Anomaly struct {
	Hour     time.Time `json:"hour"`
	Requests int64     `json:"requests"`
	Expected float64   `json:"expected"`
}

func (w Window) Insights(ctx context.Context, db *gorm.DB) (Insights, error) {
	from, to := PreviousPeriod(w.From, w.To)
	result := Insights{Current: w, Previous: Window{w.Site, from, to}, Pages: []PagePerformance{}, Journeys: []Journey{}}
	rows, err := HourlyRequests(ctx, db, w)
	if err != nil {
		return Insights{}, err
	}
	first := w.From.Truncate(time.Hour)
	history, err := HourlyRequests(ctx, db, Window{w.Site, first.In(budapest).AddDate(0, 0, -29), first})
	if err != nil {
		return Insights{}, err
	}
	result.Heatmap = heatmap(rows)
	result.Anomalies, result.ComparedHours = detectAnomalies(w, rows, history, time.Now())

	both := Window{w.Site, from, w.To}
	err = db.WithContext(ctx).Raw(`
 WITH visits AS (
    SELECT site, session_id, page, timestamp >= ? AS recent,
      row_number() OVER (PARTITION BY site, session_id, timestamp >= ? ORDER BY timestamp DESC, id DESC) AS position
    FROM (?) AS paths
 ), totals AS (
    SELECT page,
      count(DISTINCT (site,session_id)) FILTER (WHERE recent) AS sessions,
      count(DISTINCT (site,session_id)) FILTER (WHERE NOT recent) AS previous_sessions,
      count(*) FILTER (WHERE recent) AS requests,
      count(*) FILTER (WHERE recent AND position = 1) AS exits
    FROM visits GROUP BY page
 )
 SELECT *, round(100.0 * exits / nullif(sessions, 0), 2) AS exit_rate
 FROM totals ORDER BY abs(sessions - previous_sessions) DESC, sessions DESC, requests DESC, page LIMIT 100`,
		w.From, w.From, both.paths(ctx, db)).Scan(&result.Pages).Error
	if err != nil {
		return Insights{}, err
	}

	// Compute shares before the limit, counting the last step as an exit.
	err = db.WithContext(ctx).Raw(`
 WITH steps AS (
    SELECT page, lag(page) OVER path AS prior, lead(page) OVER path AS following
    FROM (?) AS paths
    WINDOW path AS (PARTITION BY site, session_id ORDER BY timestamp, id)
 )
 SELECT page AS "from", following AS "to", count(*) AS transitions,
   round(100.0 * count(*) / sum(count(*)) OVER (PARTITION BY page), 2) AS share,
   count(*) FILTER (WHERE following = prior AND following <> page) AS returns
 FROM steps GROUP BY page, following
 ORDER BY transitions DESC, page, following LIMIT 100`, w.paths(ctx, db)).Scan(&result.Journeys).Error
	return result, err
}

func heatmap(rows []HourCount) [][]int64 {
	cells := make([][]int64, 7)
	for i := range cells {
		cells[i] = make([]int64, 24)
	}
	for _, r := range rows {
		h := r.Hour.In(budapest)
		cells[(int(h.Weekday())+6)%7][h.Hour()] += r.Requests
	}
	return cells
}

func median(values []float64) float64 {
	slices.Sort(values)
	return (values[(len(values)-1)/2] + values[len(values)/2]) / 2
}

func detectAnomalies(w Window, rows, history []HourCount, now time.Time) ([]Anomaly, int) {
	counts := make(map[int64]int64, len(rows)+len(history))
	for _, r := range history {
		counts[r.Hour.Unix()] = r.Requests
	}
	for _, r := range rows {
		if !r.Hour.Before(w.From) {
			counts[r.Hour.Unix()] = r.Requests
		}
	}
	first := w.From.Truncate(time.Hour)
	if first.Before(w.From) {
		first = first.Add(time.Hour)
	}
	end := w.To
	if now.Before(end) {
		end = now
	}
	out := []Anomaly{}
	compared := 0
	for h := first.In(budapest); !h.Add(time.Hour).After(end); h = h.Add(time.Hour) {
		var baseline []float64
		for i := 1; i <= 4; i++ {
			past := h.AddDate(0, 0, -7*i)
			if n, ok := counts[past.Unix()]; ok && past.Hour() == h.Hour() {
				baseline = append(baseline, float64(n))
			}
		}
		if len(baseline) < 3 {
			continue
		}
		compared++
		expected := median(baseline)
		for i, v := range baseline {
			baseline[i] = math.Abs(v - expected)
		}
		// Use median absolute deviation with a Poisson noise floor for flat weeks.
		threshold := max(5, 3*math.Sqrt(expected), 3*1.4826*median(baseline))
		n := counts[h.Unix()]
		if math.Abs(float64(n)-expected) >= threshold {
			out = append(out, Anomaly{h, n, expected})
		}
	}
	deviation := func(a Anomaly) float64 { return math.Abs(float64(a.Requests) - a.Expected) }
	slices.SortStableFunc(out, func(a, b Anomaly) int { return cmp.Compare(deviation(b), deviation(a)) })
	return out[:min(len(out), 24)], compared
}
