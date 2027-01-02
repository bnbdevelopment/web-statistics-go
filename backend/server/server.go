package server

import (
	"context"
	"log"
	"net/http"
	"os"
	"statistics/analysis"
	"statistics/database"
	"statistics/geolocation"
	"statistics/mcpserver"
	"statistics/prometheus"
	"statistics/statistics"
	"statistics/structs"
	"strconv"
	"time"

	gpmiddleware "github.com/carousell/gin-prometheus-middleware"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

func userTraffic(c *gin.Context) {
	sessionId := c.Query("sessionId")
	if sessionId == "" {
		sessionId = uuid.New().String()
	}

	ip := c.Request.Header.Get("cf-connecting-ip")
	if ip == "" {
		ip = c.Request.Header.Get("X-Forwarded-For")
	}
	if ip == "" {
		ip = c.ClientIP()
	}

	// Perform geolocation lookup
	geoData, _ := geolocation.Lookup(ip)

	record := structs.WebMetric{
		SessionId: sessionId,
		Timestamp: time.Now(),
		Page:      c.Query("page"),
		Site:      c.Query("site"),
		Ip:        ip,
	}

	// Populate geo fields if lookup succeeded
	if geoData != nil {
		record.CountryCode = &geoData.CountryCode
		record.CountryName = &geoData.CountryName
		record.City = &geoData.City
		record.Region = &geoData.Region
		record.Latitude = &geoData.Latitude
		record.Longitude = &geoData.Longitude
	}

	// Queue for batch insertion with fallback
	if database.GlobalIngestionQueue != nil {
		database.GlobalIngestionQueue.Enqueue(record)
	} else {
		err := database.Session.Create(&record).Error
		if err != nil {
			log.Println("Error inserting traffic data:", err)
			c.AbortWithStatus(http.StatusInternalServerError)
			return
		}
	}

	c.String(http.StatusOK, sessionId)
}

func getLocations(c *gin.Context) {
	start, end, err := parseDateRange(c.Query("from"), c.Query("to"), 1)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid date range"})
		return
	}
	site := getSiteParam(c)
	locations, err := statistics.GetLocations(start, end, site)
	if err != nil {
		c.AbortWithStatus(http.StatusInternalServerError)
		return
	}
	c.JSON(http.StatusOK, gin.H{"locations": locations})
}

func traffic(c *gin.Context) {
	start, end, err := parseDateRange(c.Query("from"), c.Query("to"), 1)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid date range"})
		return
	}
	site := getSiteParam(c)
	numberOfUsers, err := (statistics.Window{Site: site, From: start, To: end}).Sessions(c.Request.Context(), database.Session)
	if err != nil {
		c.AbortWithStatus(http.StatusInternalServerError)
		return
	}
	c.JSON(http.StatusOK, gin.H{"traffic": numberOfUsers})
}

func getSites(c *gin.Context) {
	var sites []string
	err := database.Session.Model(&structs.WebMetric{}).Distinct("site").Pluck("site", &sites).Error
	if err != nil {
		log.Println("Error fetching distinct sites:", err)
		c.AbortWithStatus(http.StatusInternalServerError)
		return
	}
	c.JSON(http.StatusOK, gin.H{"sites": sites})
}

func CORSMiddleware() gin.HandlerFunc {
	return func(c *gin.Context) {
		c.Writer.Header().Set("Access-Control-Allow-Origin", "*")
		c.Writer.Header().Set("Access-Control-Allow-Credentials", "true")
		c.Writer.Header().Set("Access-Control-Allow-Headers", "Content-Type, Content-Length, Accept-Encoding, X-CSRF-Token, Authorization, accept, origin, Cache-Control, X-Requested-With, visitorkey")
		c.Writer.Header().Set("Access-Control-Allow-Methods", "POST, OPTIONS, GET, PUT")

		if c.Request.Method == "OPTIONS" {
			c.AbortWithStatus(204)
			return
		}

		c.Next()
	}
}

func GetTimeOnTheSite(c *gin.Context) {
	statistics.GetTimeOnTheSite(c)
}

func getCohortData(c *gin.Context) {
	weeks, err := strconv.Atoi(c.DefaultQuery("weeks", "12"))
	if err != nil || weeks <= 0 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid weeks format"})
		return
	}
	start, end, err := parseDateRange(c.Query("from"), c.Query("to"), 7*weeks)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid date range"})
		return
	}
	site := getSiteParam(c)
	cohortData, err := statistics.GetCohortData(start, end, site, weeks)
	if err != nil {
		c.AbortWithStatus(http.StatusInternalServerError)
		return
	}

	c.JSON(http.StatusOK, cohortData)
}

func getAverageJourney(c *gin.Context) {
	start, end, err := parseDateRange(c.Query("from"), c.Query("to"), 1)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid date range"})
		return
	}
	site := getSiteParam(c)
	startPage := c.Query("start_page")
	endPage := c.Query("end_page")
	sankeyData, err := statistics.GetAverageJourney(start, end, site, startPage, endPage)
	if err != nil {
		c.AbortWithStatus(http.StatusInternalServerError)
		return
	}
	c.JSON(http.StatusOK, sankeyData)
}

func getUniquePages(c *gin.Context) {
	start, end, err := parseDateRange(c.Query("from"), c.Query("to"), 1)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid date range"})
		return
	}
	site := getSiteParam(c)
	pages, err := statistics.GetAllUniquePages(site, start, end)
	if err != nil {
		log.Println("Error getting unique pages:", err)
		c.AbortWithStatus(http.StatusInternalServerError)
		return
	}
	c.JSON(http.StatusOK, gin.H{"pages": pages})
}

func getBounceRate(c *gin.Context) {
	start, end, err := parseDateRange(c.Query("from"), c.Query("to"), 1)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid date range"})
		return
	}
	site := getSiteParam(c)
	bounceRate, err := (statistics.Window{Site: site, From: start, To: end}).BounceRate(c.Request.Context())
	if err != nil {
		c.AbortWithStatus(http.StatusInternalServerError)
		return
	}

	response := structs.BounceRateResponse{BounceRate: bounceRate}

	c.JSON(http.StatusOK, response)
}

func getTrafficByDayOfWeek(c *gin.Context) {
	start, end, err := parseDateRange(c.Query("from"), c.Query("to"), 7)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid date range"})
		return
	}
	site := getSiteParam(c)
	traffic, err := statistics.GetTrafficByDayOfWeek(site, start, end)
	if err != nil {
		log.Println("Error getting traffic by day of week:", err)
		c.AbortWithStatus(http.StatusInternalServerError)
		return
	}
	c.JSON(http.StatusOK, traffic)
}

func getTrafficByHourOfDay(c *gin.Context) {
	start, end, err := parseDateRange(c.Query("from"), c.Query("to"), 1)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid date range"})
		return
	}
	site := getSiteParam(c)
	traffic, err := statistics.GetTrafficByHourOfDay(site, start, end)
	if err != nil {
		log.Println("Error getting traffic by hour of day:", err)
		c.AbortWithStatus(http.StatusInternalServerError)
		return
	}
	c.JSON(http.StatusOK, traffic)
}

func getArchetypes(c *gin.Context) {
	start, end, err := parseDateRange(c.Query("from"), c.Query("to"), 1)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid date range"})
		return
	}
	site := getSiteParam(c)
	if c.Query("from") == "" {
		start = end.AddDate(0, -1, 0)
	}
	archetypes, err := analysis.GetArchetypes(site, start, end)
	if err != nil {
		log.Println("Error getting archetypes:", err)
		c.AbortWithStatus(http.StatusInternalServerError)
		return
	}
	c.JSON(http.StatusOK, archetypes)
}

func Server() {
	router := gin.Default()
	port := os.Getenv("BACKEND_PORT")
	prefix := os.Getenv("PREFIX")
	prometheus.RecordMetrics()
	p := gpmiddleware.NewPrometheus("gin")
	p.Use(router)

	if port == "" {
		port = "3001"
	}

	if handler := registerRoutes(router, prefix); handler != nil {
		ctx, cancel := context.WithCancel(context.Background())
		defer cancel()
		go handler.RunWeekly(ctx)
	}

	log.Println("prefix", prefix)
	log.Print("Starting server on port " + port)
	err := router.Run("0.0.0.0:" + port)
	if err != nil {
		log.Println("Failed to start server", "error", err)
		panic(err)
	}
}

func registerRoutes(router *gin.Engine, prefix string) *mcpserver.Handler {
	handler, err := mcpserver.FromEnv(database.Session)
	if err != nil {
		log.Printf("MCP disabled: %v", err)
	} else if handler != nil {
		router.Any("/mcp", gin.WrapH(handler))
	}

	router.Use(CORSMiddleware())

	// Ingestion
	router.GET(prefix+"/put-traffic", userTraffic)
	router.POST(prefix+"/put-traffic", userTraffic)
	router.GET(prefix+"/favicon", getSiteFavicon)

	// Core traffic & site queries (support both GET and POST)
	router.GET(prefix+"/traffic", traffic)
	router.POST(prefix+"/traffic", traffic)

	router.GET(prefix+"/sites", statistics.GetUsersByPages)
	router.POST(prefix+"/sites", statistics.GetUsersByPages)

	router.GET(prefix+"/graph", statistics.GetTrafficStats)
	router.POST(prefix+"/graph", statistics.GetTrafficStats)

	router.GET(prefix+"/active", statistics.GetActiveUsers)
	router.POST(prefix+"/active", statistics.GetActiveUsers)

	router.GET(prefix+"/time", statistics.GetTimeOnTheSite)
	router.POST(prefix+"/time", statistics.GetTimeOnTheSite)

	router.GET(prefix+"/get-sites", getSites)
	router.POST(prefix+"/get-sites", getSites)

	router.GET(prefix+"/get-locations", getLocations)
	router.POST(prefix+"/get-locations", getLocations)

	router.GET(prefix+"/bounce-rate", getBounceRate)
	router.POST(prefix+"/bounce-rate", getBounceRate)

	router.GET(prefix+"/cohort", getCohortData)
	router.POST(prefix+"/cohort", getCohortData)

	router.GET(prefix+"/average-journey", getAverageJourney)
	router.POST(prefix+"/average-journey", getAverageJourney)

	router.GET(prefix+"/statistics/traffic-by-day-of-week", getTrafficByDayOfWeek)
	router.POST(prefix+"/statistics/traffic-by-day-of-week", getTrafficByDayOfWeek)

	router.GET(prefix+"/statistics/traffic-by-hour-of-day", getTrafficByHourOfDay)
	router.POST(prefix+"/statistics/traffic-by-hour-of-day", getTrafficByHourOfDay)

	router.GET(prefix+"/statistics/unique-pages", getUniquePages)
	router.POST(prefix+"/statistics/unique-pages", getUniquePages)

	router.GET(prefix+"/statistics/archetypes", getArchetypes)
	router.POST(prefix+"/statistics/archetypes", getArchetypes)

	// Analytics & Insights
	router.GET(prefix+"/statistics/insights", getInsights)
	router.GET(prefix+"/statistics/funnel", getFunnelStats)
	router.POST(prefix+"/statistics/funnel", getFunnelStats)

	router.GET(prefix+"/statistics/engagement", getEngagement)
	router.POST(prefix+"/statistics/engagement", getEngagement)

	router.GET(prefix+"/statistics/alerts", getAlerts)
	router.POST(prefix+"/statistics/alerts", getAlerts)

	router.GET(prefix+"/statistics/geotemporal", getGeoTemporal)
	router.POST(prefix+"/statistics/geotemporal", getGeoTemporal)

	// Landing and Exit Pages analytics
	router.GET(prefix+"/statistics/landing-pages", getLandingPages)
	router.POST(prefix+"/statistics/landing-pages", getLandingPages)

	router.GET(prefix+"/statistics/exit-pages", getExitPages)
	router.POST(prefix+"/statistics/exit-pages", getExitPages)

	// Health check endpoint
	router.GET(prefix+"/health", func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{"status": "healthy"})
	})

	return handler
}
