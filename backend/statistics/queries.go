package statistics

import (
	"context"
	"fmt"
	"time"

	"gorm.io/gorm"
)

// Window uses [From, To).
type Window struct {
	Site string    `json:"site"`
	From time.Time `json:"from"`
	To   time.Time `json:"to"`
}

func (w Window) metrics(ctx context.Context, db *gorm.DB) *gorm.DB {
	q := db.WithContext(ctx).Table("web_metrics").Where("timestamp >= ?", w.From)
	if w.Site != "" {
		q = q.Where("site = ?", w.Site)
	}
	return q.Where("timestamp < ?", w.To)
}

type Summary struct {
	Window
	Sessions   int64    `json:"sessions"`
	Requests   int64    `json:"requests"`
	BounceRate *float64 `json:"bounceRate"`
}

func (w Window) Summary(ctx context.Context, db *gorm.DB) (Summary, error) {
	return w.summary(ctx, db, 2)
}

func (w Window) summary(ctx context.Context, db *gorm.DB, decimals int) (Summary, error) {
	perSession := w.metrics(ctx, db).Select("count(*) AS hits").Group("site, session_id")
	var result Summary
	err := db.WithContext(ctx).Table("(?) AS sessions", perSession).
		Select(`count(*) AS sessions, coalesce(sum(hits),0) AS requests,
  round(100.0 * count(*) FILTER (WHERE hits = 1) / nullif(count(*),0), ?::int) AS bounce_rate`, decimals).
		Scan(&result).Error
	result.Window = w
	return result, err
}

func (w Window) Sessions(ctx context.Context, db *gorm.DB) (int64, error) {
	var count int64
	q := w.metrics(ctx, db)
	if w.Site != "" {
		err := q.Distinct("session_id").Count(&count).Error
		return count, err
	}
	err := q.Select("count(DISTINCT (site,session_id))").Scan(&count).Error
	return count, err
}

func (w Window) paths(ctx context.Context, db *gorm.DB) *gorm.DB {
	return w.metrics(ctx, db).Select(
		`site, session_id, timestamp, id, coalesce(nullif(regexp_replace(split_part(split_part(page, ?, 1), '#', 1), ?, '', 'i'), ''), '/') AS page`,
		"?", `^([a-z][a-z0-9+.-]*:)?//[^/]*`)
}

// Page variants must be merged before counting sessions, not after ranking.
func (w Window) TopPages(ctx context.Context, db *gorm.DB, limit int) ([]SiteTraffic, error) {
	raw := w.paths(ctx, db)
	return pageCounts(db.WithContext(ctx).Table("(?) AS paths", raw).Limit(limit))
}

func pageCounts(q *gorm.DB) ([]SiteTraffic, error) {
	pages := []SiteTraffic{}
	err := q.Select("page, count(DISTINCT (site,session_id)) AS count").Group("page").Order("count DESC, page").Scan(&pages).Error
	return pages, err
}

const activeSessionWindow = 5 * time.Minute

type activeBucketStat struct {
	Interval    int       `gorm:"column:bucket"`
	ActiveUsers int       `gorm:"column:active_users"`
	PeakAt      time.Time `gorm:"column:peak_at"`
}

func (w Window) activeSeries(ctx context.Context, db *gorm.DB, intervals int) ([]activeBucketStat, error) {
	span := w.To.Sub(w.From)
	lookback := Window{Site: w.Site, From: w.From.Add(-activeSessionWindow), To: w.To}
	events := lookback.metrics(ctx, db).Select("site, session_id, timestamp")
	var rows []activeBucketStat
	err := db.WithContext(ctx).Raw(`
WITH params AS (
  SELECT ?::timestamptz AS win_from, ?::timestamptz AS win_to, ?::bigint AS span_us, ?::int AS n
),
ordered AS (
  SELECT timestamp, lead(timestamp) OVER (PARTITION BY site, session_id ORDER BY timestamp) AS next_ts
  FROM (?) AS events
),
spans AS (
  SELECT greatest(timestamp, win_from) AS span_start,
    least(timestamp + (? * INTERVAL '1 second'), next_ts, win_to) AS span_end
  FROM ordered CROSS JOIN params
  WHERE next_ts IS NULL OR next_ts > win_from
),
bucket_offsets AS (
  SELECT
    div(g.i::numeric * p.span_us::numeric + p.n - 1, p.n::numeric)::bigint AS off_us,
    p.win_from
  FROM params p
  CROSS JOIN LATERAL generate_series(0, p.n - 1) AS g(i)
),
bucket_starts AS (
  SELECT
    win_from
      + (off_us / 1000000) * INTERVAL '1 second'
      + (off_us % 1000000) * INTERVAL '1 microsecond' AS ts
  FROM bucket_offsets
),
deltas AS (
  SELECT span_start AS ts, 1 AS delta FROM spans
  UNION ALL
  SELECT s.span_end AS ts, -1 AS delta FROM spans s CROSS JOIN params p WHERE s.span_end < p.win_to
  UNION ALL
  SELECT ts, 0 AS delta FROM bucket_starts
),
net AS (
  SELECT ts, sum(delta) AS delta
  FROM deltas
  GROUP BY ts
),
sweep AS (
  SELECT
    n.ts,
    sum(n.delta) OVER (ORDER BY n.ts ROWS UNBOUNDED PRECEDING)::int AS concurrent,
    least(
      greatest(
        floor(
          (round(extract(epoch FROM (n.ts - p.win_from))::numeric * 1000000) * p.n::numeric) / p.span_us::numeric
        )::int,
        0
      ),
      p.n - 1
    ) AS bucket
  FROM net n
  CROSS JOIN params p
),
ranked AS (
  SELECT
    bucket,
    concurrent,
    ts,
    row_number() OVER (PARTITION BY bucket ORDER BY concurrent DESC, ts ASC) AS rn
  FROM sweep
)
SELECT bucket, concurrent AS active_users, ts AS peak_at
FROM ranked
WHERE rn = 1
ORDER BY bucket`, w.From, w.To, span.Microseconds(), intervals, events, int(activeSessionWindow.Seconds())).Scan(&rows).Error
	return rows, err
}

func (w Window) Series(ctx context.Context, db *gorm.DB, intervals int) ([]TrafficStat, error) {
	span := w.To.Sub(w.From)
	if intervals < 1 || span.Microseconds() < int64(intervals) {
		return nil, fmt.Errorf("invalid time range or interval count")
	}
	var rows []TrafficStat
	err := w.metrics(ctx, db).Select(`
 floor(extract(epoch from (timestamp - ?::timestamptz)) * 1000000 * ? / ?)::int AS bucket,
 count(DISTINCT (site,session_id)) AS unique_sessions, count(*) AS total_requests`, w.From, intervals, span.Microseconds()).
		Group("bucket").Scan(&rows).Error
	if err != nil {
		return nil, err
	}
	activeRows, err := w.activeSeries(ctx, db, intervals)
	if err != nil {
		return nil, err
	}
	stats := make([]TrafficStat, intervals)
	layout := "01-02 15:04"
	if span <= 36*time.Hour {
		layout = "15:04"
	}
	for i := range stats {
		start := w.From.Add(time.Duration(i) * (span / time.Duration(intervals)))
		stats[i] = TrafficStat{Interval: i, Label: start.Format(layout), Timestamp: start.Format(time.RFC3339Nano)}
	}
	for _, row := range rows {
		if row.Interval >= 0 && row.Interval < intervals {
			stats[row.Interval].UniqueSessions = row.UniqueSessions
			stats[row.Interval].TotalRequests = row.TotalRequests
		}
	}
	for _, row := range activeRows {
		if row.Interval >= 0 && row.Interval < intervals {
			stats[row.Interval].ActiveUsers = row.ActiveUsers
			if row.ActiveUsers > 0 && !row.PeakAt.IsZero() {
				stats[row.Interval].PeakActiveAt = row.PeakAt.UTC().Format(time.RFC3339Nano)
			}
		}
	}
	return stats, nil
}
