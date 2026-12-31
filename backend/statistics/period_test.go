package statistics

import (
	"testing"
	"time"
)

func TestParseAndComparePeriods(t *testing.T) {
	for _, tc := range []struct {
		from, to, previous, start, end string
	}{
		{"2026-03-29", "2026-03-29", "2026-03-27T23:00:00Z", "2026-03-28T23:00:00Z", "2026-03-29T22:00:00Z"},
		{"2026-10-25", "2026-10-25", "2026-10-23T22:00:00Z", "2026-10-24T22:00:00Z", "2026-10-25T23:00:00Z"},
		{"2026-03-30", "2026-03-31", "2026-03-27T23:00:00Z", "2026-03-29T22:00:00Z", "2026-03-31T22:00:00Z"},
		{"", "2026-10-25", "2026-10-23T22:00:00Z", "2026-10-24T22:00:00Z", "2026-10-25T23:00:00Z"},
		{"2026-03-29T01:30:00+01:00", "2026-03-29T03:30:00+02:00", "2026-03-28T23:30:00Z", "2026-03-29T00:30:00Z", "2026-03-29T01:30:00Z"},
	} {
		start, end, err := ParsePeriod(tc.from, tc.to, 1)
		if err != nil {
			t.Fatal(err)
		}
		prev, until := PreviousPeriod(start, end)
		if !until.Equal(start) || prev.UTC().Format(time.RFC3339) != tc.previous ||
			start.UTC().Format(time.RFC3339) != tc.start || end.UTC().Format(time.RFC3339) != tc.end {
			t.Errorf("%s to %s: previous [%v, %v), current [%v, %v)", tc.from, tc.to, prev, until, start, end)
		}
	}
}

func TestParsePeriodRejectsInvalidRanges(t *testing.T) {
	for _, tc := range []struct{ from, to string }{
		{"2026-02-29", "2026-03-01"},
		{"", "2026-01-01T10:00:00"},
		{"2026-10-26", "2026-10-25"},
		{"2026-01-01T01:00:00+01:00", "2026-01-01T00:00:00Z"},
		{"2026-01-01T01:00:00Z", "2026-01-01T00:00:00Z"},
	} {
		if _, _, err := ParsePeriod(tc.from, tc.to, 7); err == nil {
			t.Errorf("accepted %q to %q", tc.from, tc.to)
		}
	}
}

func TestCountWeekdaysExcludesMidnight(t *testing.T) {
	start := time.Date(2026, 3, 22, 23, 0, 0, 0, time.UTC)
	end := time.Date(2026, 3, 29, 22, 0, 0, 0, time.UTC)
	counts := countWeekdays(start, end)
	for day := time.Sunday; day <= time.Saturday; day++ {
		if counts[day] != 1 {
			t.Errorf("%s counted %d times", day, counts[day])
		}
	}
}
