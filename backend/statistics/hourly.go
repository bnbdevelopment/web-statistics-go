package statistics

import (
	"context"
	"time"

	"gorm.io/gorm"
)

type HourCount struct {
	Hour     time.Time
	Requests int64
}

// HourlyRequests returns nonempty UTC hours in [From, To), ordered by time.
func HourlyRequests(ctx context.Context, db *gorm.DB, w Window) ([]HourCount, error) {
	db = db.WithContext(ctx)
	raw := func(from, to time.Time) *gorm.DB {
		return (Window{w.Site, from, to}).metrics(ctx, db).
			Select("date_trunc('hour', timestamp, 'UTC') AS hour, count(*) AS requests").Group("hour")
	}

	start, end := w.From.UTC().Truncate(time.Hour), w.To.UTC().Truncate(time.Hour)
	if start.Before(w.From) {
		start = start.Add(time.Hour)
	}

	q := raw(w.From, w.To)
	if start.Before(end) && hourlyAvailable(db) {
		// The real-time view covers whole hours up to and beyond the latest
		// refresh. Keep both partial edges in the same statement snapshot.
		q = db.Table("web_metrics_hourly").Where("hour >= ? AND hour < ?", start, end).
			Select("hour, sum(requests)::bigint AS requests").Group("hour")
		if w.Site != "" {
			q = q.Where("site = ?", w.Site)
		}
		if w.From.Before(start) {
			q = db.Raw("? UNION ALL ?", raw(w.From, start), q)
		}
		if end.Before(w.To) {
			q = db.Raw("? UNION ALL ?", q, raw(end, w.To))
		}
	}

	var rows []HourCount
	err := db.Raw("? ORDER BY hour", q).Scan(&rows).Error
	for i := range rows {
		rows[i].Hour = rows[i].Hour.UTC()
	}
	return rows, err
}

// Resolve both relations using the caller's search path. A temporary or
// legacy web_metrics table must never inherit another schema's counts.
func hourlyAvailable(db *gorm.DB) bool {
	// Probe the catalog first so a missing TimescaleDB extension or revoked
	// access to its metadata cannot abort the caller's transaction.
	var ok bool
	err := db.Raw(`SELECT EXISTS (
 SELECT FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
 WHERE n.nspname = 'timescaledb_information' AND c.relname = 'continuous_aggregates'
 AND has_schema_privilege(n.oid, 'USAGE') AND has_table_privilege(c.oid, 'SELECT')
 AND has_table_privilege(to_regclass('web_metrics_hourly'), 'SELECT')
 AND NOT row_security_active(to_regclass('web_metrics'))
 )`).Scan(&ok).Error
	if err != nil || !ok {
		return false
	}
	err = db.Raw(`SELECT EXISTS (
 SELECT FROM timescaledb_information.continuous_aggregates a
 JOIN pg_namespace n ON n.nspname = a.hypertable_schema
 JOIN pg_class src ON src.relnamespace = n.oid AND src.relname = a.hypertable_name
 JOIN pg_class agg ON agg.relnamespace = n.oid AND agg.relname = a.view_name
 WHERE a.view_schema = a.hypertable_schema AND NOT a.materialized_only
 AND src.oid = to_regclass('web_metrics') AND agg.oid = to_regclass('web_metrics_hourly')
 )`).Scan(&ok).Error
	return err == nil && ok
}
