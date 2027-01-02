"use client";

import { useEffect, useState, type ReactNode } from "react";
import dynamic from "next/dynamic";
import { Alert, Button, Card, Col, Empty, Grid, Row, Skeleton } from "antd";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip as RechartsTooltip, XAxis, YAxis } from "recharts";
import { useSearchParams } from "next/navigation";
import WorkspaceShell, { type DashboardView } from "../Shell/WorkspaceShell";
import StatisticsTable from "../StatisticsTable/StatisticsTable.component";
import TrafficChart from "./TrafficChart";
import Anomalies from "../Insights/Anomalies";
import Heatmap from "../Insights/Heatmap";
import { Journeys, Pages } from "../Insights/Breakdowns";
import type { InsightsData } from "../Insights/insights";
import { ChartLegend, ChartTooltipCard, useChartTheme } from "../ChartParts";
import {
  comparisonPeriods,
  formatLocalDate,
  parseIsoDateLocal,
  presetDates,
  type DatePreset,
  type Period,
} from "@/utils/date";
import { formatDecimal, formatInt, formatSignedPercent } from "@/utils/format";
import {
  DEFAULT_TRAFFIC_SERIES,
  loadSavedSeries,
  saveSeries,
  type TrafficPoint,
  type TrafficSeriesVisibility,
} from "@/utils/traffic";
import type { Result } from "@/utils/request";
import { LoadState, useApi, useList } from "../useApi";
import type { LocationData } from "../Map/Map.component";
import type { ArchetypeAlert } from "../Alerts/Alerts.component";
import styles from "./Home.module.css";

const MapComponent = dynamic(() => import("../Map/Map.component"), {
  ssr: false,
  loading: () => <Skeleton active style={{ minHeight: 320, padding: 24 }} />,
});

const AverageJourney = dynamic(() => import("../AverageJourney/AverageJourney.component"), {
  ssr: false,
  loading: () => <Skeleton active style={{ minHeight: 360, padding: 24 }} />,
});

const CohortAnalysis = dynamic(() => import("../CohortAnalysis/CohortAnalysis.component"), {
  loading: () => <Skeleton active paragraph={{ rows: 4 }} />,
});

const TimeAnalysis = dynamic(() => import("../TimeAnalysis/TimeAnalysis.component"), {
  loading: () => <Skeleton active paragraph={{ rows: 4 }} />,
});

const Archetypes = dynamic(() => import("../Archetypes/Archetypes.component"), {
  loading: () => <Skeleton active paragraph={{ rows: 4 }} />,
});

const Funnel = dynamic(() => import("../Funnel/Funnel.component"), {
  loading: () => <Skeleton active paragraph={{ rows: 4 }} />,
});

const Engagement = dynamic(() => import("../Engagement/Engagement.component"), {
  loading: () => <Skeleton active paragraph={{ rows: 4 }} />,
});

const Alerts = dynamic(() => import("../Alerts/Alerts.component"), {
  loading: () => <Skeleton active paragraph={{ rows: 3 }} />,
});

const LandingPages = dynamic(() => import("../LandingPages/LandingPages.component"), {
  loading: () => <Skeleton active paragraph={{ rows: 5 }} />,
});

const VALID_VIEWS = new Set<DashboardView>(["overview", "timing", "pages", "audience"]);
const VALID_PRESETS = new Set<Exclude<DatePreset, "custom">>([
  "24h", "today", "yesterday", "7d", "30d", "90d",
]);

function formatClock(date: Date): string {
  return new Intl.DateTimeFormat("hu-HU", {
    timeZone: "Europe/Budapest",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).format(date);
}

function initialDateState(searchParams: URLSearchParams): {
  preset: DatePreset;
  dates: [Date | null, Date | null];
} {
  const fromParam = parseIsoDateLocal(searchParams.get("from"));
  const toParam = parseIsoDateLocal(searchParams.get("to"));
  if (fromParam && toParam && fromParam.getTime() <= toParam.getTime()) {
    return { preset: "custom", dates: [fromParam, toParam] };
  }
  const presetParam = searchParams.get("preset") as Exclude<DatePreset, "custom"> | null;
  if (presetParam && VALID_PRESETS.has(presetParam)) {
    return { preset: presetParam, dates: presetDates(presetParam) };
  }
  return { preset: "24h", dates: [null, null] };
}

function initialView(searchParams: URLSearchParams): DashboardView {
  const raw = searchParams.get("view") as DashboardView | null;
  return raw && VALID_VIEWS.has(raw) ? raw : "overview";
}

function syncUrlState(
  site: string,
  view: DashboardView,
  preset: DatePreset,
  dates: [Date | null, Date | null],
) {
  const params = new URLSearchParams();
  if (site) params.set("site", site);
  if (view !== "overview") params.set("view", view);
  if (preset === "custom" && dates[0] && dates[1]) {
    params.set("from", formatLocalDate(dates[0]));
    params.set("to", formatLocalDate(dates[1]));
  } else if (preset !== "24h") {
    params.set("preset", preset);
  }
  const qs = params.toString();
  window.history.replaceState(null, "", qs ? `?${qs}` : window.location.pathname);
}

export default function Home() {
  const searchParams = useSearchParams();
  const sites = useApi<{ sites: string[] | null }>("get-sites");

  const [selectedSite, setSelectedSite] = useState<string>(() => searchParams.get("site") || "");
  const [activeView, setActiveView] = useState<DashboardView>(() => initialView(searchParams));
  const [dateState, setDateState] = useState<{
    preset: DatePreset;
    dates: [Date | null, Date | null];
  }>(() => initialDateState(searchParams));
  const [visibleSeries, setVisibleSeries] = useState<TrafficSeriesVisibility>(DEFAULT_TRAFFIC_SERIES);
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [lastUpdatedLabel, setLastUpdatedLabel] = useState("");

  useEffect(() => {
    setVisibleSeries(loadSavedSeries());
    setLastUpdatedLabel(formatClock(new Date()));
  }, []);

  const handleSiteChange = (site: string) => {
    setSelectedSite(site);
    syncUrlState(site, activeView, dateState.preset, dateState.dates);
    setLastUpdatedLabel(formatClock(new Date()));
  };

  const handleViewChange = (view: DashboardView) => {
    window.scrollTo({ top: 0, behavior: "instant" });
    setActiveView(view);
    syncUrlState(selectedSite, view, dateState.preset, dateState.dates);
  };

  const handlePresetChange = (preset: Exclude<DatePreset, "custom">) => {
    const dates = presetDates(preset);
    setDateState({ preset, dates });
    syncUrlState(selectedSite, activeView, preset, dates);
    setLastUpdatedLabel(formatClock(new Date()));
  };

  const handleDateChange = (dates: [Date | null, Date | null]) => {
    if (!dates[0] || !dates[1]) {
      handlePresetChange("24h");
      return;
    }
    setDateState({ preset: "custom", dates });
    syncUrlState(selectedSite, activeView, "custom", dates);
    setLastUpdatedLabel(formatClock(new Date()));
  };

  const toggleSeries = (key: keyof TrafficSeriesVisibility) => {
    setVisibleSeries(prev => {
      const next = { ...prev, [key]: !prev[key] };
      saveSeries(next);
      return next;
    });
  };

  const resetSeries = () => {
    setVisibleSeries(DEFAULT_TRAFFIC_SERIES);
    saveSeries(DEFAULT_TRAFFIC_SERIES);
  };

  const handleRefresh = () => {
    setRefreshNonce(n => n + 1);
    setLastUpdatedLabel(formatClock(new Date()));
  };

  const focusChart = (ensureActive = false) => {
    if (ensureActive) {
      setVisibleSeries(prev => {
        if (prev.activeUsers) return prev;
        const next = { ...prev, activeUsers: true };
        saveSeries(next);
        return next;
      });
    }
    if (activeView !== "overview") {
      handleViewChange("overview");
    }
    window.setTimeout(() => {
      const el = document.getElementById("traffic-chart-card");
      if (el) {
        const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        el.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
        el.focus({ preventScroll: true });
      }
    }, 60);
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target instanceof HTMLElement ? event.target : null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable ||
          target.closest(".ant-select-focused, .ant-picker-focused"))
      ) {
        return;
      }
      if (event.key === "1") handleViewChange("overview");
      else if (event.key === "2") handleViewChange("timing");
      else if (event.key === "3") handleViewChange("pages");
      else if (event.key === "4") handleViewChange("audience");
      else if (event.key === "r" || event.key === "R") handleRefresh();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  const [fromDate, toDate] = dateState.dates;
  const scope = JSON.stringify([
    selectedSite,
    formatLocalDate(fromDate),
    formatLocalDate(toDate),
    refreshNonce,
  ]);

  return (
    <Dashboard
      key={scope}
      sites={sites.data?.sites ?? []}
      sitesError={sites.status === "error"}
      selectedSite={selectedSite}
      onSiteChange={handleSiteChange}
      activePreset={dateState.preset}
      onPresetChange={handlePresetChange}
      fromDate={fromDate}
      toDate={toDate}
      onDateChange={handleDateChange}
      activeView={activeView}
      onViewChange={handleViewChange}
      visibleSeries={visibleSeries}
      toggleSeries={toggleSeries}
      resetSeries={resetSeries}
      lastUpdatedLabel={lastUpdatedLabel}
      onRefresh={handleRefresh}
      focusChart={focusChart}
    />
  );
}

interface DashboardProps {
  sites: string[];
  sitesError: boolean;
  selectedSite: string;
  onSiteChange: (site: string) => void;
  activePreset: DatePreset;
  onPresetChange: (preset: Exclude<DatePreset, "custom">) => void;
  fromDate: Date | null;
  toDate: Date | null;
  onDateChange: (dates: [Date | null, Date | null]) => void;
  activeView: DashboardView;
  onViewChange: (view: DashboardView) => void;
  visibleSeries: TrafficSeriesVisibility;
  toggleSeries: (key: keyof TrafficSeriesVisibility) => void;
  resetSeries: () => void;
  lastUpdatedLabel: string;
  onRefresh: () => void;
  focusChart: (ensureActive?: boolean) => void;
}

function Dashboard({
  sites,
  sitesError,
  selectedSite,
  onSiteChange,
  activePreset,
  onPresetChange,
  fromDate,
  toDate,
  onDateChange,
  activeView,
  onViewChange,
  visibleSeries,
  toggleSeries,
  resetSeries,
  lastUpdatedLabel,
  onRefresh,
  focusChart,
}: DashboardProps) {
  const [periods] = useState(() => comparisonPeriods(fromDate, toDate));
  const query = new URLSearchParams({ site: selectedSite, ...periods.current }).toString();
  const previous = new URLSearchParams({ site: selectedSite, ...periods.previous }).toString();
  const graphUrl = (range: Period) =>
    `graph?${new URLSearchParams({ site: selectedSite, ...range, intervals: String(periods.intervals) })}`;

  const graph = useList<TrafficPoint>(graphUrl(periods.current));
  const baseline = useList<TrafficPoint>(graphUrl(periods.previous));
  const active = useApi<{ count: number }>(`active?${new URLSearchParams({ site: selectedSite })}`, "GET", 30_000);
  const insights = useApi<InsightsData>(`statistics/insights?${query}`);
  const alerts = useList<ArchetypeAlert>(`statistics/alerts?${query}`);
  const pages = useList<PageCount>(`sites?${query}`);
  const locations = useApi<{ locations: LocationData[] | null }>(`get-locations?${query}`);

  const activeAvailable = active.status === "ready" && Number.isFinite(active.data?.count);
  const activeCount = activeAvailable ? active.data.count : null;
  const anomalyCount = insights.status === "ready" && Array.isArray(insights.data?.anomalies)
    ? insights.data.anomalies.length
    : 0;
  const alertCount = alerts.status === "ready" ? alerts.data.length : 0;

  const sessionsSpark = graph.status === "ready" ? graph.data.map(p => p.uniqueSessions) : [];
  const activeSpark = graph.status === "ready"
    ? graph.data.map(p => p.activeUsers).filter((v): v is number => typeof v === "number" && Number.isFinite(v))
    : [];

  return (
    <WorkspaceShell
      sites={sites}
      selectedSite={selectedSite}
      onSiteChange={onSiteChange}
      activeView={activeView}
      onViewChange={onViewChange}
      activePreset={activePreset}
      onPresetChange={onPresetChange}
      fromDate={fromDate}
      toDate={toDate}
      onDateChange={onDateChange}
      activeCount={activeCount}
      activeStatus={active.status}
      onFocusActive={() => focusChart(true)}
      anomalyCount={anomalyCount}
      alertCount={alertCount}
      lastUpdatedLabel={lastUpdatedLabel}
      onRefresh={onRefresh}
    >
      {sitesError && (
        <Alert
          type="error"
          message="Hiba: A webhelyek listája nem tölthető be."
          showIcon
          style={{ marginBottom: 16 }}
        />
      )}

      <section
        id={`panel-${activeView}`}
        role="tabpanel"
        aria-labelledby={`tab-${activeView}`}
      >
        {activeView === "overview" && (
          <>
            <div className={styles.kpiGrid}>
              <KpiMetricCard
                title="Egyedi munkamenetek"
                endpoint="traffic"
                field="traffic"
                query={query}
                previous={previous}
                sparkline={sessionsSpark}
                sparkColorVar="--chart-sessions"
                ariaLabel="Egyedi munkamenetek, ugrás a forgalmi grafikonhoz"
                onClick={() => focusChart(false)}
              />
              <KpiMetricCard
                title="Átlagos idő"
                endpoint="time"
                field="avgTimeSpent"
                query={query}
                previous={previous}
                ariaLabel="Átlagos oldalidő, ugrás a Közönség és földrajz nézetre"
                onClick={() => onViewChange("audience")}
              />
              <KpiMetricCard
                title="Visszafordulás"
                endpoint="bounce-rate"
                field="bounceRate"
                query={query}
                previous={previous}
                ariaLabel="Visszafordulási arány, ugrás az Oldalak és útvonalak nézetre"
                onClick={() => onViewChange("pages")}
              />
              <ActiveKpiCard
                status={active.status}
                count={activeCount}
                sparkline={activeSpark}
                onClick={() => focusChart(true)}
              />
            </div>

            <TrafficChart
              current={periods.current}
              previous={periods.previous}
              site={selectedSite}
              graph={graph}
              baseline={baseline}
              visibleSeries={visibleSeries}
              onToggleSeries={toggleSeries}
              onResetSeries={resetSeries}
            />

            {(anomalyCount > 0 || alertCount > 0) && (
              <div className={styles.signalBar}>
                <span className={styles.signalText}>
                  {anomalyCount > 0 && `${formatInt(anomalyCount)} óránkénti eltérés`}
                  {anomalyCount > 0 && alertCount > 0 && " · "}
                  {alertCount > 0 && `${formatInt(alertCount)} elköteleződési riasztás`}
                </span>
                <div className={styles.signalActions}>
                  {anomalyCount > 0 && (
                    <Button size="small" onClick={() => onViewChange("timing")}>
                      Forgalom és idő
                    </Button>
                  )}
                  {alertCount > 0 && (
                    <Button size="small" onClick={() => onViewChange("audience")}>
                      Riasztások
                    </Button>
                  )}
                </div>
              </div>
            )}

            <Row gutter={[16, 16]} style={{ marginTop: 16 }}>
              <Col xs={24} lg={12}>
                <Card
                  title="Legnépszerűbb oldalak"
                  style={{ height: "100%" }}
                  extra={
                    <Button type="text" size="small" onClick={() => onViewChange("pages")}>
                      Összes
                    </Button>
                  }
                >
                  <PageChart pages={pages} topFive />
                </Card>
              </Col>
              <Col xs={24} lg={12}>
                <Card
                  title="Munkamenetek térképe"
                  style={{ height: "100%" }}
                  extra={
                    <Button type="text" size="small" onClick={() => onViewChange("audience")}>
                      Részletek
                    </Button>
                  }
                >
                  <Locations result={locations}>{rows => <MapComponent locations={rows} />}</Locations>
                </Card>
              </Col>
            </Row>
          </>
        )}

        {activeView === "timing" && (
          <div className={styles.viewStack}>
            <Card title="Óránkénti eltérések és hőtérkép">
              {insights.status === "loading" ? (
                <LoadState status="loading" />
              ) : insights.status === "error" || !Array.isArray(insights.data?.heatmap) ? (
                <Alert
                  type="error"
                  showIcon
                  message="Nem sikerült betölteni a forgalmi elemzést."
                  action={<Button onClick={onRefresh}>Újrapróbálkozás</Button>}
                />
              ) : (
                <div className={styles.viewStack}>
                  <Anomalies
                    items={insights.data.anomalies}
                    comparedHours={insights.data.comparedHours}
                    hasTraffic={insights.data.heatmap.some(row => row.some(c => c > 0))}
                  />
                  <Heatmap rows={insights.data.heatmap} />
                </div>
              )}
            </Card>
            <TimeAnalysis query={query} />
          </div>
        )}

        {activeView === "pages" && (
          <div className={styles.viewStack}>
            <Card title="Oldalak teljesítménye">
              {insights.status !== "ready" || !Array.isArray(insights.data?.pages) ? (
                <LoadState status={insights.status === "error" ? "error" : "loading"} />
              ) : (
                <Pages pages={insights.data.pages} previous={insights.data.previous} />
              )}
            </Card>
            <LandingPages query={query} />
            <Card title="Konverziós tölcsér">
              <Funnel query={query} />
            </Card>
            <Card title="Oldalak közötti átlépések">
              <AverageJourney query={query} />
            </Card>
            <Card title="Oldalváltások és kilépések">
              {insights.status !== "ready" || !Array.isArray(insights.data?.journeys) ? (
                <LoadState status={insights.status === "error" ? "error" : "loading"} />
              ) : (
                <Journeys journeys={insights.data.journeys} />
              )}
            </Card>
          </div>
        )}

        {activeView === "audience" && (
          <div className={styles.viewStack}>
            {alerts.status !== "ready" ? <LoadState status={alerts.status} /> :
              alertCount > 0 && <Alerts alerts={alerts.data} />}
            <Row gutter={[16, 16]}>
              <Col xs={24} xl={15}>
                <Card title="Munkamenetek térképe" style={{ height: "100%" }}>
                  <Locations result={locations}>{rows => <MapComponent locations={rows} />}</Locations>
                </Card>
              </Col>
              <Col xs={24} xl={9}>
                <Card title="Városok szerint" style={{ height: "100%" }}>
                  <Locations result={locations}>
                    {rows => <StatisticsTable site={selectedSite} locations={rows} />}
                  </Locations>
                </Card>
              </Col>
            </Row>
            <Engagement query={query} />
            <Archetypes query={query} />
            <Card title="Heti megtartás">
              <CohortAnalysis query={query} />
            </Card>
          </div>
        )}
      </section>
    </WorkspaceShell>
  );
}

function MiniSparkline({ values, colorVar }: { values: number[]; colorVar: string }) {
  if (values.length < 2) return null;
  const max = Math.max(...values, 1);
  const w = 80;
  const h = 26;
  const pad = 2;
  const points = values
    .map((val, idx) => {
      const x = pad + (idx / (values.length - 1)) * (w - pad * 2);
      const y = h - pad - (val / max) * (h - pad * 2);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
  return (
    <svg
      className={styles.sparkline}
      viewBox={`0 0 ${w} ${h}`}
      width={w}
      height={h}
      aria-hidden="true"
    >
      <polyline
        fill="none"
        stroke={`var(${colorVar})`}
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={points}
      />
    </svg>
  );
}

function KpiMetricCard({
  title,
  endpoint,
  field,
  query,
  previous,
  sparkline,
  sparkColorVar,
  ariaLabel,
  onClick,
}: {
  title: string;
  endpoint: string;
  field: string;
  query: string;
  previous: string;
  sparkline?: number[];
  sparkColorVar?: string;
  ariaLabel: string;
  onClick: () => void;
}) {
  const current = useApi<Record<string, number>>(`${endpoint}?${query}`);
  const baseline = useApi<Record<string, number>>(`${endpoint}?${previous}`);
  const value = current.status === "ready" ? current.data?.[field] : undefined;
  const prior = baseline.status === "ready" ? baseline.data?.[field] : undefined;
  const delta = value !== undefined && prior !== undefined && prior > 0 ? ((value - prior) / prior) * 100 : null;
  const isPositive = delta !== null && delta !== 0 && (delta > 0) !== (field === "bounceRate");
  const isNegative = delta !== null && delta !== 0 && (delta > 0) === (field === "bounceRate");

  const valueText =
    current.status === "loading"
      ? "…"
      : Number.isFinite(value)
        ? field === "traffic"
          ? formatInt(value as number)
          : formatDecimal(value as number, 1)
        : "–";

  return (
    <button type="button" onClick={onClick} className={styles.kpiCard} aria-label={ariaLabel}>
      <div className={styles.kpiHeader}>
        <span className={styles.kpiTitle}>{title}</span>
        <span className={styles.kpiChevron} aria-hidden="true">›</span>
      </div>
      <div className={styles.kpiMain}>
        <div className={styles.kpiValue}>
          {valueText}
          {Number.isFinite(value) && (field === "avgTimeSpent" ? <small> perc</small> : field === "bounceRate" ? "%" : null)}
        </div>
        {sparkline && sparkColorVar && <MiniSparkline values={sparkline} colorVar={sparkColorVar} />}
      </div>
      <div
        className={styles.kpiDelta}
        style={{
          color:
            current.status !== "loading" && !Number.isFinite(value)
              ? "var(--semantic-error)"
              : isPositive
                ? "var(--semantic-success)"
                : isNegative
                  ? "var(--semantic-error)"
                  : "var(--text-secondary)",
        }}
      >
        {current.status === "loading"
          ? "Betöltés…"
          : !Number.isFinite(value)
            ? "Adathiba"
            : baseline.status === "loading"
              ? "Összehasonlítás…"
              : !Number.isFinite(prior)
                ? "Előző időszak hiba"
                : delta === null
                  ? "Előző: 0"
                  : (
                    <span title="Változás az előző időszakhoz képest">
                      {formatSignedPercent(delta, 1)}
                      <span className={styles.comparison}> az előzőhöz képest</span>
                    </span>
                  )}
      </div>
    </button>
  );
}

function ActiveKpiCard({
  status,
  count,
  sparkline,
  onClick,
}: {
  status: "loading" | "ready" | "error";
  count: number | null;
  sparkline: number[];
  onClick: () => void;
}) {
  const failed = status === "error" || (status === "ready" && count === null);
  return (
    <button
      type="button"
      onClick={onClick}
      className={styles.kpiCard}
      aria-label="Aktív munkamenetek, ugrás a forgalmi grafikon aktív görbéjéhez"
    >
      <div className={styles.kpiHeader}>
        <span className={styles.kpiTitle}>Aktív most</span>
        <span className={styles.kpiChevron} aria-hidden="true">›</span>
      </div>
      <div className={styles.kpiMain}>
        <div className={`${styles.kpiValue} ${failed ? styles.kpiValueNegative : styles.kpiValueBrand}`}>
          {status === "loading" ? "…" : count !== null ? formatInt(count) : "–"}
        </div>
        <MiniSparkline values={sparkline} colorVar="--chart-active" />
      </div>
      <div
        className={styles.kpiDelta}
        style={{ color: failed ? "var(--semantic-error)" : "var(--text-secondary)" }}
      >
        {failed ? "Frissítési hiba" : "30 mp-enként frissül"}
      </div>
    </button>
  );
}

type PageCount = { page: string; count: number };

function PageChart({ pages, topFive }: { pages: Result<PageCount[]>; topFive?: boolean }) {
  const { colors, tick, axisLine } = useChartTheme();
  const small = !Grid.useBreakpoint().sm;
  if (pages.status !== "ready") return <LoadState status={pages.status} />;
  if (!pages.data.length) return <Empty description="Nincs megjeleníthető oldal." />;
  const rows = topFive ? [...pages.data].sort((a, b) => b.count - a.count).slice(0, 5) : pages.data;
  return (
    <>
      <ChartLegend items={[{ color: colors.primary, label: "Egyedi munkamenetek", kind: "bar" }]} />
      <ResponsiveContainer width="100%" height={320}>
        <BarChart layout="vertical" data={rows} margin={{ top: 4, right: 12 }}>
          <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke={colors.grid} />
          <XAxis type="number" allowDecimals={false} axisLine={axisLine} tickLine={false} tick={tick} />
          <YAxis
            dataKey="page"
            type="category"
            width={small ? 88 : 130}
            axisLine={axisLine}
            tickLine={false}
            tick={tick}
          />
          <RechartsTooltip
            content={({ active, payload }) => {
              const point: PageCount | undefined = payload?.[0]?.payload;
              if (!active || !point) return null;
              return (
                <ChartTooltipCard
                  title={point.page || "/"}
                  rows={[{ label: "Egyedi munkamenetek", value: formatInt(point.count), color: colors.primary }]}
                />
              );
            }}
          />
          <Bar
            dataKey="count"
            fill={colors.primary}
            name="Egyedi munkamenetek"
            radius={[0, 6, 6, 0]}
            maxBarSize={28}
            isAnimationActive={false}
          />
        </BarChart>
      </ResponsiveContainer>
    </>
  );
}

function Locations({ result, children }: {
  result: Result<{ locations: LocationData[] | null }>;
  children: (rows: LocationData[]) => ReactNode;
}) {
  if (result.status !== "ready") return <LoadState status={result.status} />;
  if (!result.data?.locations?.length) return <Empty description="Nincs megjeleníthető földrajzi adat." />;
  return children(result.data.locations);
}
