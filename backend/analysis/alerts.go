package analysis

import (
	"math"
	"statistics/structs"
	"time"
)

type alertThresholds struct {
	FrustratedShare float64
	BounceRate      float64
	EngagementDrop  float64
}

var defaultAlertThresholds = alertThresholds{
	FrustratedShare: 35,
	BounceRate:      60,
	EngagementDrop:  15,
}

// SessionAlerts derives all current metrics from the same set of visits.
func SessionAlerts(current, previous []SessionFeature) []structs.ArchetypeAlert {
	bounces := 0
	for _, session := range current {
		if session.PageCount == 1 {
			bounces++
		}
	}
	bounceRate := math.Round(percentage(bounces, len(current))*10) / 10
	return GenerateAlerts(archetypesFromSessions(current), GetEngagementInsights(current).Average,
		GetEngagementInsights(previous).Average, bounceRate)
}

// GenerateAlerts combines archetype mix, engagement scores, and funnel data to produce alert hints.
func GenerateAlerts(archetypes []structs.Archetype, currentEngagement float64, previousEngagement float64, bounceRate float64) []structs.ArchetypeAlert {
	threshold := defaultAlertThresholds
	var alerts []structs.ArchetypeAlert

	frustrated := findArchetype(archetypes, "Frusztrált vagy Céltalan")
	if frustrated != nil && frustrated.Percentage >= threshold.FrustratedShare {
		alerts = append(alerts, structs.ArchetypeAlert{
			Level:     "warning",
			Message:   "A munkamenetek legalább 35%-ában elakadásra utaló mintát találtunk. Érdemes megnézni az ismétléseket és a visszalépéseket.",
			Metric:    "Frusztrált archetípus aránya",
			Value:     frustrated.Percentage,
			Threshold: threshold.FrustratedShare,
		})
	}

	if bounceRate >= threshold.BounceRate {
		alerts = append(alerts, structs.ArchetypeAlert{
			Level:     "critical",
			Message:   "A munkamenetek legalább 60%-a egyetlen kérésből állt. Ellenőrizd a belépési oldalakat.",
			Metric:    "Bounce rate",
			Value:     bounceRate,
			Threshold: threshold.BounceRate,
		})
	}

	if previousEngagement > 0 {
		drop := percentageDrop(previousEngagement, currentEngagement)
		if drop >= threshold.EngagementDrop {
			alerts = append(alerts, structs.ArchetypeAlert{
				Level:     "warning",
				Message:   "Az elköteleződési pontszám meredeken csökkent – vizsgáld meg az új tartalmakat vagy hibákat.",
				Metric:    "Engagement score",
				Value:     drop,
				Threshold: threshold.EngagementDrop,
			})
		}
	}

	return alerts
}

func findArchetype(archetypes []structs.Archetype, name string) *structs.Archetype {
	for _, a := range archetypes {
		if a.Name == name {
			return &a
		}
	}
	return nil
}

func percentageDrop(previous, current float64) float64 {
	if previous == 0 {
		return 0
	}
	return math.Max(0, (previous-current)/previous*100)
}

// GetAlertWindow determines default time ranges used by analytics panels.
func GetAlertWindow(from, to time.Time) (time.Time, time.Time) {
	if from.IsZero() || to.IsZero() {
		to = time.Now()
		from = to.AddDate(0, 0, -7)
	}
	return from, to
}
