package mcpserver

import (
	"context"
	"fmt"
	"log"
	"slices"
	"time"

	"statistics/statistics"
)

func (a *analytics) insights(ctx context.Context, in periodInput) (statistics.Insights, error) {
	w, err := a.window(in)
	if err != nil {
		return statistics.Insights{}, err
	}
	result, err := w.Insights(ctx, a.db)
	if err != nil {
		return statistics.Insights{}, errQuery
	}
	return result, nil
}

type weeklyReport struct {
	comparison
	GeneratedAt          time.Time                    `json:"generatedAt"`
	Highlights           []string                     `json:"highlights"`
	PossibleExplanations []string                     `json:"possibleExplanations"`
	Gains                []statistics.PagePerformance `json:"gains"`
	Losses               []statistics.PagePerformance `json:"losses"`
	Anomalies            []statistics.Anomaly         `json:"anomalies"`
	Journeys             []statistics.Journey         `json:"journeys"`
}

func reportFor(c comparison, data statistics.Insights) weeklyReport {
	headline := fmt.Sprintf("A lezárt héten %d munkamenetet és %d kérést mértünk, az előző héten %d munkamenetet és %d kérést.", c.Current.Sessions, c.Current.Requests, c.Previous.Sessions, c.Previous.Requests)
	if c.Change.Sessions == 0 && c.Change.Requests == 0 {
		headline = fmt.Sprintf("Mindkét héten %d munkamenetet és %d kérést mértünk.", c.Current.Sessions, c.Current.Requests)
	}
	r := weeklyReport{
		comparison:           c,
		GeneratedAt:          time.Now().UTC(),
		Gains:                []statistics.PagePerformance{},
		Losses:               []statistics.PagePerformance{},
		Anomalies:            slices.Clone(data.Anomalies[:min(5, len(data.Anomalies))]),
		Journeys:             slices.Clone(data.Journeys[:min(5, len(data.Journeys))]),
		PossibleExplanations: []string{},
		Highlights:           []string{headline},
	}
	for _, p := range data.Pages {
		switch {
		case p.Sessions > p.PreviousSessions && len(r.Gains) < 5:
			r.Gains = append(r.Gains, p)
		case p.Sessions < p.PreviousSessions && len(r.Losses) < 5:
			r.Losses = append(r.Losses, p)
		}
	}
	if len(data.Pages) > 0 {
		p := data.Pages[0]
		if diff := p.Sessions - p.PreviousSessions; diff != 0 {
			r.Highlights = append(r.Highlights, fmt.Sprintf("A legtöbbet változó oldal útvonala %q (%+d munkamenet).", p.Page, diff))
		}
	}
	if len(r.Anomalies) > 0 {
		peak := r.Anomalies[0]
		r.Highlights = append(r.Highlights, fmt.Sprintf("A legnagyobb órás eltérés %s-kor jelentkezett. A várt %g helyett %d kérés érkezett.", peak.Hour.Format("01.02. 15:04"), peak.Expected, peak.Requests))
		if peak.Requests == 0 {
			r.PossibleExplanations = append(r.PossibleExplanations, "A forgalom teljes kiesését mérési vagy elérhetőségi hiba is okozhatta.")
		}
	}
	if delta := c.Change.BounceRatePoints; delta != nil && *delta != 0 {
		r.Highlights = append(r.Highlights, fmt.Sprintf("Az egyetlen kérésből álló munkamenetek aránya %+.2f százalékponttal változott.", *delta))
	}
	switch {
	case c.Previous.Sessions == 0 && c.Current.Sessions == 0:
		r.Highlights = []string{"Egyik héten sem érkezett kérés."}
	case c.Previous.Sessions == 0:
		r.PossibleExplanations = append(r.PossibleExplanations, "Az előző hétre nincs forgalmi adat. A változás a mérés kezdetéből is adódhat.")
	case c.Current.Sessions == 0:
		r.PossibleExplanations = append(r.PossibleExplanations, "Az üres hét mérési szünetet vagy a webhely kiesését is jelezheti.")
	default:
		before := float64(c.Previous.Requests) / float64(c.Previous.Sessions)
		after := float64(c.Current.Requests) / float64(c.Current.Sessions)
		if before != after {
			r.PossibleExplanations = append(r.PossibleExplanations, fmt.Sprintf("A kérések számának alakulását a böngészés mélysége vagy az újratöltések is befolyásolhatták. Egy munkamenetre %.2f helyett %.2f kérés jutott.", before, after))
		} else if c.Change.Sessions != 0 {
			r.PossibleExplanations = append(r.PossibleExplanations, "Az egy munkamenetre jutó kérésszám változatlan. Az összforgalom eltérését a munkamenetek számának változása magyarázhatja.")
		}
	}
	return r
}

func (a *analytics) generate(ctx context.Context, w statistics.Window) (weeklyReport, error) {
	data, err := w.Insights(ctx, a.db)
	if err != nil {
		return weeklyReport{}, errQuery
	}
	current, err := w.Summary(ctx, a.db)
	if err != nil {
		return weeklyReport{}, errQuery
	}
	previous, err := data.Previous.Summary(ctx, a.db)
	if err != nil {
		return weeklyReport{}, errQuery
	}
	report := reportFor(compareSummaries(current, previous), data)
	a.mu.Lock()
	a.reports[w.Site] = report
	a.mu.Unlock()
	return report, nil
}

func (a *analytics) weekly(ctx context.Context, in siteInput) (weeklyReport, error) {
	if !slices.Contains(a.sites, in.Site) {
		return weeklyReport{}, errSite
	}
	w := statistics.CompletedWeek(in.Site, time.Now())
	a.mu.RLock()
	r, ok := a.reports[w.Site]
	a.mu.RUnlock()
	if ok && r.Current.To.Equal(w.To) {
		return r, nil
	}
	return a.generate(ctx, w)
}

func nextRefresh(now time.Time) time.Time {
	next := statistics.CompletedWeek("", now).To.Add(5 * time.Minute)
	if !next.After(now) {
		next = next.AddDate(0, 0, 7)
	}
	return next
}

// RunWeekly warms each replica's local cache at startup and after Monday's ingestion grace period.
func (h *Handler) RunWeekly(ctx context.Context) {
	a := h.analytics
	for {
		now := time.Now()
		for _, site := range a.sites {
			select {
			case <-ctx.Done():
				return
			case a.slots <- struct{}{}:
			}
			job, cancel := context.WithTimeout(ctx, 30*time.Second)
			_, err := a.generate(job, statistics.CompletedWeek(site, now))
			cancel()
			<-a.slots
			if err != nil && ctx.Err() == nil {
				log.Printf("MCP weekly summary for %q failed: %v", site, err)
			}
		}
		timer := time.NewTimer(time.Until(nextRefresh(now)))
		select {
		case <-ctx.Done():
			timer.Stop()
			return
		case <-timer.C:
		}
	}
}
