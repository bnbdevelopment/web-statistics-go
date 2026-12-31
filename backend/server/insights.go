package server

import (
	"context"
	"net/http"
	"time"

	"statistics/database"
	"statistics/statistics"

	"github.com/gin-gonic/gin"
)

func getInsights(c *gin.Context) {
	start, end, err := statistics.ParsePeriod(c.Query("from"), c.Query("to"), 1)
	if err != nil || end.Sub(start) > 366*24*time.Hour+time.Hour {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Choose a valid period of up to 366 days"})
		return
	}
	ctx, cancel := context.WithTimeout(c.Request.Context(), 15*time.Second)
	defer cancel()
	w := statistics.Window{Site: getSiteParam(c), From: start, To: end}
	result, err := w.Insights(ctx, database.Session)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to load traffic insights"})
		return
	}
	c.JSON(http.StatusOK, result)
}
