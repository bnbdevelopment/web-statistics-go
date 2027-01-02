package statistics

import (
	"context"
	"fmt"
	"math"
	"net/http"
	"statistics/analysis"
	"statistics/config"
	"statistics/database"
	"statistics/structs"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
)

func GetUsers(start, end time.Time, site string) int {
	window := Window{Site: site, From: start, To: end}
	count, _ := window.Sessions(context.Background(), database.Session)
	return int(count)
}

func GetLocations(start, end time.Time, site string) ([]structs.LocationQueryResult, error) {
	var results []structs.LocationQueryResult
	window := Window{Site: site, From: start, To: end}
	// A session may change networks. Attribute it to its first usable location in the window.
	positions := window.metrics(context.Background(), database.Session).
		Select("DISTINCT ON (site, session_id) city, latitude, longitude").
		Where("city != '' AND latitude BETWEEN -90 AND 90 AND longitude BETWEEN -180 AND 180").
		Order("site, session_id, timestamp, id")
	err := database.Session.Table("(?) AS positions", positions).
		Select("city, latitude, longitude, COUNT(*) AS user_count").
		Group("city, latitude, longitude").
		Order("user_count DESC, city, latitude, longitude").Scan(&results).Error
	return results, err
}

func ActiveUsers(page string) int64 {
	now := time.Now()
	window := Window{Site: page, From: now.Add(-activeSessionWindow), To: now}
	count, _ := window.Sessions(context.Background(), database.Session)
	return count
}

func TimeOnSite(site string, start, end time.Time) float64 {
	minutes, _ := (Window{site, start, end}).minutes(context.Background())
	return minutes
}

func (w Window) minutes(ctx context.Context) (float64, error) {
	var result float64
	events := w.metrics(ctx, database.Session).Select(`
 site,session_id, EXTRACT(EPOCH FROM (timestamp - lag(timestamp) OVER (
   PARTITION BY site, session_id ORDER BY timestamp))) / 60.0 AS minutes_diff`)
	err := database.Session.WithContext(ctx).Raw(`
  WITH session_times AS (
   SELECT SUM(CASE WHEN minutes_diff <= 5 THEN minutes_diff ELSE 0 END) AS minutes
   FROM (?) AS diffs GROUP BY site, session_id
  )
  SELECT COALESCE(AVG(minutes), 0) FROM session_times`, events).Scan(&result).Error
	return result, err
}

type SiteTraffic struct {
	Page  string `json:"page"`
	Count int    `json:"count"`
}

func siteParam(c *gin.Context) string {
	if site := c.Query("site"); site != "" {
		return site
	}
	return c.Query("page")
}

func dashboardWindow(c *gin.Context) (Window, bool) {
	start, end, err := ParsePeriod(c.Query("from"), c.Query("to"), 1)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid date range"})
		return Window{}, false
	}
	return Window{Site: siteParam(c), From: start, To: end}, true
}

func GetUsersByPages(c *gin.Context) {
	window, ok := dashboardWindow(c)
	if !ok {
		return
	}
	results, err := pageCounts(window.metrics(c.Request.Context(), database.Session))
	if err != nil {
		c.AbortWithStatus(http.StatusInternalServerError)
		return
	}
	c.JSON(http.StatusOK, results)
}

type TrafficStat struct {
	Interval       int    `json:"interval" gorm:"column:bucket"`
	Label          string `json:"label"`
	Timestamp      string `json:"timestamp"`
	UniqueSessions int    `json:"uniqueSessions"`
	TotalRequests  int    `json:"totalRequests"`
	ActiveUsers    int    `json:"activeUsers"`
	PeakActiveAt   string `json:"peakActiveAt,omitempty"`
}

// DB model for your traffic table
type Traffic struct {
	ID        uint      `gorm:"primaryKey"`
	SessionID string    `gorm:"column:session_id"`
	Time      time.Time `gorm:"column:time"`
}

func GetTrafficStats(c *gin.Context) {
	window, ok := dashboardWindow(c)
	if !ok {
		return
	}
	intervals, err := strconv.Atoi(c.DefaultQuery("intervals", "10"))
	if err != nil || intervals <= 0 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Intervals must be greater than 0"})
		return
	}

	if intervals > 10000 || window.To.Sub(window.From).Microseconds() < int64(intervals) {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid time range or interval count"})
		return
	}
	stats, err := window.Series(c.Request.Context(), database.Session, intervals)
	if err != nil {
		c.AbortWithStatus(http.StatusInternalServerError)
		return
	}
	c.JSON(http.StatusOK, stats)
}

type ActiveUsersResponse struct {
	Count int `json:"count"`
}

func GetActiveUsers(c *gin.Context) {
	window, ok := dashboardWindow(c)
	if !ok {
		return
	}
	if c.Query("from") == "" {
		window.From = window.To.Add(-activeSessionWindow)
	}
	count, err := window.Sessions(c.Request.Context(), database.Session)
	if err != nil {
		c.AbortWithStatus(http.StatusInternalServerError)
		return
	}
	c.JSON(http.StatusOK, ActiveUsersResponse{Count: int(count)})
}

type AvgTimeResponse struct {
	AvgTimeSpent float64 `json:"avgTimeSpent"`
}

// GetFunnelStats aggregates how many unique sessions touch each funnel step in order.
func GetFunnelStats(site string, from, to time.Time, customSteps ...string) (structs.FunnelResponse, error) {
	var stepDefinitions []config.FunnelStep
	for _, s := range customSteps {
		s = strings.TrimSpace(s)
		if s != "" {
			stepDefinitions = append(stepDefinitions, config.FunnelStep{
				Label:    s,
				Keywords: []string{strings.ToLower(s)},
			})
		}
	}
	if len(stepDefinitions) == 0 {
		stepDefinitions = config.GetFunnelSteps(site)
	}
	if len(stepDefinitions) == 0 {
		return structs.FunnelResponse{Steps: []structs.FunnelStepStat{}}, nil
	}

	sessionFeatures, err := analysis.GetSessionFeatures(site, from, to)
	if err != nil {
		return structs.FunnelResponse{}, err
	}
	if len(sessionFeatures) == 0 {
		return structs.FunnelResponse{Steps: []structs.FunnelStepStat{}}, nil
	}

	counts := make([]int, len(stepDefinitions))
	firstStepSessions := 0
	for _, feature := range sessionFeatures {
		reached := make([]bool, len(stepDefinitions))
		cursor := 0
		for stepIndex := 0; stepIndex < len(stepDefinitions); stepIndex++ {
			keywords := stepDefinitions[stepIndex].Keywords
			matched := false
			for cursor < len(feature.Pages) {
				page := strings.ToLower(feature.Pages[cursor])
				cursor++
				for _, keyword := range keywords {
					if keyword == "" {
						continue
					}
					if strings.Contains(page, keyword) {
						reached[stepIndex] = true
						matched = true
						break
					}
				}
				if matched {
					break
				}
			}
			if !matched {
				break
			}
		}

		if len(reached) == 0 || !reached[0] {
			continue
		}
		firstStepSessions++
		for idx, ok := range reached {
			if ok {
				counts[idx]++
			} else {
				break
			}
		}
	}

	if firstStepSessions == 0 {
		return structs.FunnelResponse{Steps: []structs.FunnelStepStat{}}, nil
	}

	var stepsStats []structs.FunnelStepStat
	prev := firstStepSessions
	for idx, step := range stepDefinitions {
		reached := counts[idx]
		conv := 0.0
		if prev > 0 {
			conv = math.Round((float64(reached)/float64(prev))*1000) / 10
		}
		drop := math.Max(0, 100-conv)
		stepsStats = append(stepsStats, structs.FunnelStepStat{
			Step:       step.Label,
			Users:      reached,
			Conversion: conv,
			Dropoff:    drop,
		})
		prev = reached
	}

	overall := 0.0
	if firstStepSessions > 0 {
		overall = math.Round((float64(prev)/float64(firstStepSessions))*1000) / 10
	}

	return structs.FunnelResponse{
		Steps:         stepsStats,
		FirstStepSize: firstStepSessions,
		Overall:       overall,
	}, nil
}

func GetTimeOnTheSite(c *gin.Context) {
	window, ok := dashboardWindow(c)
	if !ok {
		return
	}
	result, err := window.minutes(c.Request.Context())
	if err != nil {
		c.AbortWithStatus(http.StatusInternalServerError)
		return
	}
	c.JSON(http.StatusOK, AvgTimeResponse{AvgTimeSpent: result})
}

func GetBounceRate(start, end time.Time, site string) float64 {
	rate, _ := (Window{site, start, end}).BounceRate(context.Background())
	return rate
}

func (w Window) BounceRate(ctx context.Context) (float64, error) {
	summary, err := w.summary(ctx, database.Session, 1)
	if err != nil || summary.BounceRate == nil {
		return 0, err
	}
	return *summary.BounceRate, nil
}

func GetCohortData(start, end time.Time, site string, numberOfWeeks int) ([]structs.CohortData, error) {
	var results []structs.CohortRow

	query := `
        WITH user_first_visit AS (
            SELECT
                site, session_id,
                DATE_TRUNC('week', MIN(timestamp) AT TIME ZONE 'Europe/Budapest') AS cohort_week
            FROM
                web_metrics
            WHERE
                (? = '' OR site = ?) AND timestamp >= ? AND timestamp < ?
            GROUP BY
                site, session_id
        ),
        weekly_activity AS (
            SELECT DISTINCT
                site, session_id,
                DATE_TRUNC('week', timestamp AT TIME ZONE 'Europe/Budapest') AS activity_week
            FROM
                web_metrics
            WHERE
                (? = '' OR site = ?) AND timestamp >= ? AND timestamp < ?
        ),
        cohort_activity AS (
            SELECT
                ufv.cohort_week,
                TRUNC(EXTRACT(EPOCH FROM (wa.activity_week - ufv.cohort_week)) / (7 * 24 * 60 * 60)) AS week_number,
                COUNT(DISTINCT (ufv.site,ufv.session_id)) as user_count
            FROM
                user_first_visit ufv
            JOIN
                weekly_activity wa ON ufv.site=wa.site AND ufv.session_id = wa.session_id
            GROUP BY
                ufv.cohort_week,
                week_number
        )
        SELECT
            cohort_week,
            week_number,
            user_count
        FROM
            cohort_activity
        ORDER BY
            cohort_week DESC, week_number ASC
    `

	if err := database.Session.Raw(query, site, site, start, end, site, site, start, end).Scan(&results).Error; err != nil {
		return nil, err
	}

	// Process the raw results into the final format
	cohortMap := make(map[time.Time]map[int]int)
	for _, row := range results {
		if _, ok := cohortMap[row.CohortWeek]; !ok {
			cohortMap[row.CohortWeek] = make(map[int]int)
		}
		cohortMap[row.CohortWeek][row.WeekNumber] = row.UserCount
	}

	var cohortData []structs.CohortData
	for cohortWeek, weekData := range cohortMap {
		totalUsers := weekData[0]
		if totalUsers == 0 {
			continue
		}

		retentionData := make([]float64, numberOfWeeks)
		for i := 0; i < numberOfWeeks; i++ {
			if users, ok := weekData[i]; ok {
				retentionData[i] = (float64(users) / float64(totalUsers)) * 100.0
			} else {
				retentionData[i] = 0.0
			}
		}

		cohortData = append(cohortData, structs.CohortData{
			CohortDate:    cohortWeek.Format("2006-01-02"),
			TotalUsers:    totalUsers,
			RetentionData: retentionData,
		})
	}

	return cohortData, nil
}

func GetAverageJourney(start, end time.Time, site, startPageFilter, endPageFilter string) (structs.SankeyData, error) {
	var flows []structs.FlowResult

	query := `
        WITH page_flows AS (
            SELECT
                page AS source_page,
                LEAD(page, 1) OVER (PARTITION BY site, session_id ORDER BY timestamp, id) AS target_page
            FROM
                web_metrics
            WHERE
                timestamp >= ? AND timestamp < ?
                AND (? = '' OR site = ?)
        )
        SELECT
            source_page,
            target_page,
            COUNT(*) AS flow_count
        FROM
            page_flows
        WHERE
            target_page IS NOT NULL AND source_page != target_page
    `
	queryParams := []interface{}{start, end, site, site}

	if startPageFilter != "" && startPageFilter != "%" {
		query += ` AND source_page = ?`
		queryParams = append(queryParams, startPageFilter)
	}
	if endPageFilter != "" && endPageFilter != "%" {
		query += ` AND target_page = ?`
		queryParams = append(queryParams, endPageFilter)
	}

	query += `
        GROUP BY
            source_page,
            target_page
        ORDER BY
            flow_count DESC
    `

	if err := database.Session.Raw(query, queryParams...).Scan(&flows).Error; err != nil {
		return structs.SankeyData{}, err
	}

	// Process flows into Sankey data
	nodeMap := make(map[string]int)
	var nodes []structs.SankeyNode
	var links []structs.SankeyLink

	// Helper to add a node if it doesn't exist
	addNode := func(pageName string) {
		if _, exists := nodeMap[pageName]; !exists {
			nodeMap[pageName] = len(nodes)
			nodes = append(nodes, structs.SankeyNode{Name: pageName})
		}
	}

	for _, flow := range flows {
		addNode(flow.SourcePage)
		addNode(flow.TargetPage)

		links = append(links, structs.SankeyLink{
			Source: nodeMap[flow.SourcePage],
			Target: nodeMap[flow.TargetPage],
			Value:  flow.FlowCount,
		})
	}

	return structs.SankeyData{
		Nodes: nodes,
		Links: links,
	}, nil
}

// GetAllUniquePages retrieves all unique page URLs within a given time range and site filter.
func GetAllUniquePages(site string, from, to time.Time) ([]string, error) {
	var pages []string

	window := Window{Site: site, From: from, To: to}
	query := window.metrics(context.Background(), database.Session).Select("DISTINCT page")
	err := query.Order("page ASC").Pluck("page", &pages).Error
	if err != nil {
		return nil, fmt.Errorf("failed to get unique pages: %w", err)
	}

	return pages, nil
}

// GetLandingPages returns the most common initial landing pages and their bounce rates.
func GetLandingPages(site string, from, to time.Time, limit int) ([]structs.LandingPageStat, error) {
	if limit <= 0 {
		limit = 10
	}
	var results []structs.LandingPageStat

	var query string
	var err error
	if site == "" {
		query = `
			WITH session_landing AS (
				SELECT 
					session_id,
					(ARRAY_AGG(page ORDER BY timestamp ASC,id ASC))[1] AS landing_page,
					COUNT(*) AS total_views
				FROM web_metrics
				WHERE timestamp >= ? AND timestamp < ?
				GROUP BY site, session_id
			)
			SELECT 
				landing_page AS page,
				COUNT(*) AS sessions,
				COUNT(CASE WHEN total_views = 1 THEN 1 END) AS bounces,
				ROUND((COUNT(CASE WHEN total_views = 1 THEN 1 END)::numeric / NULLIF(COUNT(*), 0)::numeric) * 100, 1)::float8 AS bounce_rate
			FROM session_landing
			WHERE landing_page IS NOT NULL AND landing_page != ''
			GROUP BY landing_page
			ORDER BY sessions DESC
			LIMIT ?;
		`
		err = database.Session.Raw(query, from, to, limit).Scan(&results).Error
	} else {
		query = `
			WITH session_landing AS (
				SELECT 
					session_id,
					(ARRAY_AGG(page ORDER BY timestamp ASC,id ASC))[1] AS landing_page,
					COUNT(*) AS total_views
				FROM web_metrics
				WHERE timestamp >= ? AND timestamp < ? AND site = ?
				GROUP BY site, session_id
			)
			SELECT 
				landing_page AS page,
				COUNT(*) AS sessions,
				COUNT(CASE WHEN total_views = 1 THEN 1 END) AS bounces,
				ROUND((COUNT(CASE WHEN total_views = 1 THEN 1 END)::numeric / NULLIF(COUNT(*), 0)::numeric) * 100, 1)::float8 AS bounce_rate
			FROM session_landing
			WHERE landing_page IS NOT NULL AND landing_page != ''
			GROUP BY landing_page
			ORDER BY sessions DESC
			LIMIT ?;
		`
		err = database.Session.Raw(query, from, to, site, limit).Scan(&results).Error
	}

	if err != nil {
		return nil, fmt.Errorf("failed to get landing pages: %w", err)
	}
	return results, nil
}

// GetExitPages returns the most common departure pages where sessions ended.
func GetExitPages(site string, from, to time.Time, limit int) ([]structs.ExitPageStat, error) {
	if limit <= 0 {
		limit = 10
	}
	var results []structs.ExitPageStat

	var query string
	var err error
	if site == "" {
		query = `
			WITH session_exit AS (
				SELECT 
					session_id,
					(ARRAY_AGG(page ORDER BY timestamp DESC,id DESC))[1] AS exit_page
				FROM web_metrics
				WHERE timestamp >= ? AND timestamp < ?
				GROUP BY site, session_id
			),
			total_count AS (
				SELECT COUNT(*) AS total_sessions FROM session_exit
			)
			SELECT 
				exit_page AS page,
				COUNT(*) AS exits,
				ROUND((COUNT(*)::numeric / NULLIF((SELECT total_sessions FROM total_count), 0)::numeric) * 100, 1)::float8 AS exit_rate
			FROM session_exit
			WHERE exit_page IS NOT NULL AND exit_page != ''
			GROUP BY exit_page
			ORDER BY exits DESC
			LIMIT ?;
		`
		err = database.Session.Raw(query, from, to, limit).Scan(&results).Error
	} else {
		query = `
			WITH session_exit AS (
				SELECT 
					session_id,
					(ARRAY_AGG(page ORDER BY timestamp DESC,id DESC))[1] AS exit_page
				FROM web_metrics
				WHERE timestamp >= ? AND timestamp < ? AND site = ?
				GROUP BY site, session_id
			),
			total_count AS (
				SELECT COUNT(*) AS total_sessions FROM session_exit
			)
			SELECT 
				exit_page AS page,
				COUNT(*) AS exits,
				ROUND((COUNT(*)::numeric / NULLIF((SELECT total_sessions FROM total_count), 0)::numeric) * 100, 1)::float8 AS exit_rate
			FROM session_exit
			WHERE exit_page IS NOT NULL AND exit_page != ''
			GROUP BY exit_page
			ORDER BY exits DESC
			LIMIT ?;
		`
		err = database.Session.Raw(query, from, to, site, limit).Scan(&results).Error
	}

	if err != nil {
		return nil, fmt.Errorf("failed to get exit pages: %w", err)
	}
	return results, nil
}
