package statistics

import (
	"fmt"
	"time"
	_ "time/tzdata"
)

var budapest = func() *time.Location {
	loc, err := time.LoadLocation("Europe/Budapest")
	if err != nil {
		panic(err)
	}
	return loc
}()

func periodBound(value string, upper bool) (time.Time, error) {
	if len(value) == len(time.DateOnly) {
		t, err := time.ParseInLocation(time.DateOnly, value, budapest)
		if upper && err == nil {
			t = t.AddDate(0, 0, 1)
		}
		return t, err
	}
	t, err := time.Parse(time.RFC3339, value)
	return t.In(budapest), err
}

// ParsePeriod returns [start, end). Dates include the whole Budapest day,
// while an RFC3339 upper bound is already the first excluded instant.
func ParsePeriod(from, to string, fallbackDays int) (time.Time, time.Time, error) {
	end := time.Now()
	var err error
	if to != "" {
		end, err = periodBound(to, true)
		if err != nil {
			return time.Time{}, time.Time{}, fmt.Errorf("invalid to: %w", err)
		}
	}
	start := end.AddDate(0, 0, -fallbackDays)
	if from != "" {
		start, err = periodBound(from, false)
		if err != nil {
			return time.Time{}, time.Time{}, fmt.Errorf("invalid from: %w", err)
		}
	} else if fallbackDays == 1 && len(to) != len(time.DateOnly) {
		start = end.Add(-24 * time.Hour)
	}
	if !start.Before(end) {
		return time.Time{}, time.Time{}, fmt.Errorf("from must precede the end of the period")
	}
	return start, end, nil
}

func localMidnight(t time.Time) time.Time {
	y, m, d := t.In(budapest).Date()
	return time.Date(y, m, d, 0, 0, 0, 0, budapest)
}

// Count civil dates independently of the UTC offsets on the two boundaries.
func wholeLocalDays(start, end time.Time) (int, bool) {
	if !start.Equal(localMidnight(start)) || !end.Equal(localMidnight(end)) {
		return 0, false
	}
	day := func(t time.Time) int64 {
		y, m, d := t.In(budapest).Date()
		return time.Date(y, m, d, 0, 0, 0, 0, time.UTC).Unix() / 86400
	}
	return int(day(end) - day(start)), true
}

// PreviousPeriod ends exactly at start. Whole Budapest days stay whole
// across clock changes. Other ranges retain their elapsed duration.
func PreviousPeriod(start, end time.Time) (time.Time, time.Time) {
	if days, ok := wholeLocalDays(start, end); ok {
		return start.In(budapest).AddDate(0, 0, -days), start
	}
	return start.Add(-end.Sub(start)), start
}

// CompletedWeek returns the last Monday-to-Monday interval in Budapest.
func CompletedWeek(site string, now time.Time) Window {
	today := localMidnight(now)
	monday := today.AddDate(0, 0, -((int(today.Weekday()) + 6) % 7))
	return Window{Site: site, From: monday.AddDate(0, 0, -7), To: monday}
}
