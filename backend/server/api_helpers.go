package server

import (
	"statistics/statistics"
	"time"

	"github.com/gin-gonic/gin"
)

func parseDateRange(from, to string, fallbackDays int) (time.Time, time.Time, error) {
	return statistics.ParsePeriod(from, to, fallbackDays)
}

// getSiteParam extracts the site query parameter with backward-compatibility fallback to 'page'.
func getSiteParam(c *gin.Context) string {
	site := c.Query("site")
	if site == "" {
		site = c.Query("page")
	}
	return site
}
