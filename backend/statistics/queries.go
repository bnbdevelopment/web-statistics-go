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
	return stats, nil
}
