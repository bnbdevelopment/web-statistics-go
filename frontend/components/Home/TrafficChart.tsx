"use client";

import type { CSSProperties } from "react";
import { Alert, Empty, Grid, Typography } from "antd";
import { DownloadOutlined } from "@ant-design/icons";
import {
  Area, CartesianGrid, ComposedChart, Line, ResponsiveContainer,
  Tooltip, XAxis, YAxis,
} from "recharts";
import { LoadState } from "../useApi";
import { useChartTheme } from "../ChartParts";
import {
  alignTraffic,
  chartTime,
  hasTrafficData,
  hasVisibleMetric,
  peakActiveUsers,
  trafficToCsv,
  type AlignedTrafficPoint,
  type TrafficPoint,
  type TrafficSeriesVisibility,
} from "@/utils/traffic";
import { formatInt } from "@/utils/format";
import type { Period } from "@/utils/date";
import type { Result } from "@/utils/request";
import styles from "./TrafficChart.module.css";

const hourTick = new Intl.DateTimeFormat("hu-HU", {
  timeZone: "Europe/Budapest", hour: "2-digit", minute: "2-digit",
});
const dayTick = new Intl.DateTimeFormat("hu-HU", {
  timeZone: "Europe/Budapest", month: "short", day: "numeric",
});

function periodLabel(period: Period) {
  const format = (value: string) => value.includes("T") ? chartTime(value, true) : value;
  return period.from === period.to
    ? format(period.from)
    : `${format(period.from)} – ${format(period.to)}`;
}

function SeriesToggle({
  label,
  color,
  checked,
  dashed = false,
  onChange,
}: {
  label: string;
  color: string;
  checked: boolean;
  dashed?: boolean;
  onChange: () => void;
}) {
  const cssVars = { "--series-color": color } as CSSProperties;
  return (
    <label
      style={cssVars}
      className={`${styles.toggle} ${checked ? styles.toggleChecked : ""}`}
    >
      <input
        type="checkbox"
        className={styles.checkbox}
        checked={checked}
        onChange={onChange}
      />
      {dashed && <span aria-hidden="true" className={styles.swatch} />}
      <span>{label}</span>
    </label>
  );
}

function Reading({
  label,
  timestamp,
  sessions,
  requests,
  active,
  peakAt,
  visible,
  colors,
}: {
  label: string;
  timestamp: string;
  sessions?: number;
  requests?: number;
  active?: number;
  peakAt?: string;
  visible: TrafficSeriesVisibility;
  colors: { primary: string; secondary: string; active: string };
}) {
  const peakSuffix = active !== undefined && active > 0 && peakAt
    ? ` (csúcs: ${chartTime(peakAt, true)})`
    : "";
  return (
    <div>
      <strong>{label} · {chartTime(timestamp)}</strong>
      {visible.uniqueSessions && (
        <div style={{ color: colors.primary }}>
          Egyedi munkamenetek · {sessions === undefined ? "–" : formatInt(sessions)}
        </div>
      )}
      {visible.totalRequests && (
        <div style={{ color: colors.secondary }}>
          Összes kérés · {requests === undefined ? "–" : formatInt(requests)}
        </div>
      )}
      {visible.activeUsers && (
        <div style={{ color: colors.active }}>
          Aktív felhasználók · {active === undefined ? "–" : formatInt(active)}{peakSuffix}
        </div>
      )}
    </div>
  );
}

interface Props {
  id?: string;
  current: Period;
  previous: Period;
  site: string;
  graph: Result<TrafficPoint[]>;
  baseline: Result<TrafficPoint[]>;
  visibleSeries: TrafficSeriesVisibility;
  onToggleSeries: (key: keyof TrafficSeriesVisibility) => void;
  onResetSeries: () => void;
}

export default function TrafficChart({
  id = "traffic-chart-card",
  current,
  previous,
  site,
  graph,
  baseline,
  visibleSeries: visible,
  onToggleSeries,
  onResetSeries,
}: Props) {
  const { colors, tick, axisLine } = useChartTheme();
  const small = !Grid.useBreakpoint().sm;
  const currentPoints = graph.status === "ready" ? graph.data : [];
  const previousPoints = baseline.status === "ready" ? baseline.data : [];
  const rows = alignTraffic(currentPoints, previousPoints);
  const hasPrevious = previousPoints.length > 0;
  const currentPeak = peakActiveUsers(currentPoints);
  const previousPeak = hasPrevious ? peakActiveUsers(previousPoints) : null;
  const peakInterval = currentPeak && currentPeak.count > 0 ? currentPeak.interval : null;
  const empty = !rows.length || (baseline.status === "ready" && !hasTrafficData(rows));
  const showChart = !empty && hasVisibleMetric(visible);

  const exportCsv = () => {
    if (!rows.length) return;
    const csv = trafficToCsv(rows);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    const safeSite = (site || "all").replace(/[^a-zA-Z0-9._-]/g, "_");
    const dayTag = current.from.slice(0, 10);
    link.setAttribute("download", `traffic_${safeSite}_${dayTag}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const renderPeakDot = (dotProps: {
    cx?: number;
    cy?: number;
    index?: number;
    payload?: AlignedTrafficPoint;
  }) => {
    const { cx, cy, index, payload } = dotProps;
    if (
      peakInterval === null ||
      payload?.interval !== peakInterval ||
      typeof cx !== "number" ||
      typeof cy !== "number"
    ) {
      return <g key={`dot-${index ?? "x"}`} />;
    }
    return (
      <circle
        key={`peak-dot-${index ?? payload.interval}`}
        cx={cx}
        cy={cy}
        r={4.5}
        fill={colors.active}
        stroke={colors.surface}
        strokeWidth={2}
      />
    );
  };

  return (
    <section id={id} tabIndex={-1} className={styles.panel} aria-labelledby={`${id}-title`}>
      <div className={styles.header}>
        <div className={styles.titleGroup}>
          <h2 id={`${id}-title`} className={styles.title}>
            Forgalom
          </h2>
          <span className={styles.periodMeta} title={hasPrevious ? `Előző időszak: ${periodLabel(previous)}` : undefined}>
            {periodLabel(current)}
          </span>
        </div>

        <div className={styles.headerRight}>
          {graph.status === "ready" && (
            <div className={styles.peakSummary}>
              <span className={styles.peakLabel}>Egyidejű csúcs</span>
              <span className={styles.peakValue}>
                {currentPeak === null ? "–" : formatInt(currentPeak.count)}
              </span>
              {currentPeak && currentPeak.count > 0 && currentPeak.at && (
                <span className={`${styles.peakMeta} mono`}>{chartTime(currentPeak.at, true)}</span>
              )}
              {visible.previous && hasPrevious && previousPeak !== null && (
                <>
                  <span className={styles.peakDivider} aria-hidden="true" />
                  <span className={styles.peakPrev}>
                    Előző: <strong>{formatInt(previousPeak.count)}</strong>
                  </span>
                </>
              )}
            </div>
          )}

          <button
            type="button"
            className={styles.csvBtn}
            onClick={exportCsv}
            disabled={!rows.length}
            aria-label="Forgalmi adatok letöltése CSV formátumban"
          >
            <DownloadOutlined aria-hidden="true" />
            <span>CSV</span>
          </button>
        </div>
      </div>

      <div className={styles.body}>
        {graph.status !== "ready" ? (
          <LoadState status={graph.status} />
        ) : (
          <>
            <fieldset className={styles.toggleFieldset}>
              <legend className={styles.srOnly}>Megjelenített értékek</legend>
              <div className={styles.toggleList}>
                <SeriesToggle
                  label="Munkamenetek"
                  color={colors.primary}
                  checked={visible.uniqueSessions}
                  onChange={() => onToggleSeries("uniqueSessions")}
                />
                <SeriesToggle
                  label="Kérések"
                  color={colors.secondary}
                  checked={visible.totalRequests}
                  onChange={() => onToggleSeries("totalRequests")}
                />
                <SeriesToggle
                  label="Aktív felhasználók"
                  color={colors.active}
                  checked={visible.activeUsers}
                  onChange={() => onToggleSeries("activeUsers")}
                />
                {hasPrevious && (
                  <SeriesToggle
                    label="Előző időszak"
                    color={colors.tick}
                    checked={visible.previous}
                    dashed
                    onChange={() => onToggleSeries("previous")}
                  />
                )}
              </div>
            </fieldset>

            {(baseline.status === "loading" || baseline.status === "error" || (baseline.status === "ready" && !hasPrevious)) && (
              <div className={styles.statusStack}>
                {baseline.status === "loading" && (
                  <Typography.Text type="secondary">Előző időszak betöltése…</Typography.Text>
                )}
                {baseline.status === "error" && (
                  <Alert type="warning" showIcon message="Az előző időszak grafikonja nem tölthető be." />
                )}
                {baseline.status === "ready" && !hasPrevious && (
                  <Typography.Text type="secondary">Nincs adat az előző időszakhoz.</Typography.Text>
                )}
              </div>
            )}

            {empty ? (
              <Empty description="Nincs megjeleníthető forgalmi adat." />
            ) : !showChart ? (
              <div className={styles.emptySelection} role="status">
                <span>Nincs kijelölt érték. Válassz legalább egy mutatót a grafikon megjelenítéséhez.</span>
                <button type="button" className={styles.resetBtn} onClick={onResetSeries}>
                  Alapértelmezett nézet
                </button>
              </div>
            ) : (
              <ResponsiveContainer width="100%" height={small ? 220 : 280}>
                <ComposedChart data={rows} margin={{ top: 12, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={colors.grid} />
                  <XAxis
                    dataKey="timestamp"
                    tickFormatter={value => {
                      if (current.from.includes("T") || current.from === current.to) return hourTick.format(new Date(value));
                      if (Date.parse(current.to) - Date.parse(current.from) < 7 * 86400000) return chartTime(value, true);
                      return dayTick.format(new Date(value));
                    }}
                    minTickGap={24}
                    axisLine={axisLine}
                    tickLine={false}
                    tick={tick}
                  />
                  <YAxis
                    allowDecimals={false}
                    width="auto"
                    axisLine={false}
                    tickLine={false}
                    tick={tick}
                  />
                  <Tooltip
                    position={small ? { x: 0 } : undefined}
                    content={({ active, payload }) => {
                      const point: AlignedTrafficPoint | undefined = payload?.[0]?.payload;
                      if (!active || !point) return null;
                      return (
                        <div className={styles.tooltip}>
                          <Reading
                            label="Aktuális"
                            timestamp={point.timestamp}
                            sessions={point.uniqueSessions}
                            requests={point.totalRequests}
                            active={point.activeUsers}
                            peakAt={point.peakActiveAt}
                            visible={visible}
                            colors={colors}
                          />
                          {visible.previous && point.previousTimestamp && (
                            <Reading
                              label="Előző"
                              timestamp={point.previousTimestamp}
                              sessions={point.previousSessions}
                              requests={point.previousRequests}
                              active={point.previousActiveUsers}
                              peakAt={point.previousPeakActiveAt}
                              visible={visible}
                              colors={colors}
                            />
                          )}
                        </div>
                      );
                    }}
                  />
                  {visible.totalRequests && (
                    <Area
                      dataKey="totalRequests"
                      name="Összes kérés"
                      stroke={colors.secondary}
                      strokeWidth={2}
                      fill={colors.secondary}
                      fillOpacity={0.07}
                      isAnimationActive={false}
                    />
                  )}
                  {visible.uniqueSessions && (
                    <Area
                      dataKey="uniqueSessions"
                      name="Egyedi munkamenetek"
                      stroke={colors.primary}
                      strokeWidth={2}
                      fill={colors.primary}
                      fillOpacity={0.08}
                      isAnimationActive={false}
                    />
                  )}
                  {visible.activeUsers && (
                    <Line
                      dataKey="activeUsers"
                      name="Aktív felhasználók"
                      stroke={colors.active}
                      strokeWidth={2}
                      dot={renderPeakDot}
                      activeDot={{
                        r: 4.5,
                        fill: colors.active,
                        stroke: colors.surface,
                        strokeWidth: 2,
                      }}
                      isAnimationActive={false}
                    />
                  )}
                  {hasPrevious && visible.previous && visible.totalRequests && (
                    <Line
                      dataKey="previousRequests"
                      name="Előző időszak kérései"
                      stroke={colors.secondary}
                      strokeOpacity={0.55}
                      strokeWidth={1.25}
                      strokeDasharray="5 5"
                      dot={false}
                      isAnimationActive={false}
                    />
                  )}
                  {hasPrevious && visible.previous && visible.uniqueSessions && (
                    <Line
                      dataKey="previousSessions"
                      name="Előző időszak egyedi munkamenetei"
                      stroke={colors.primary}
                      strokeOpacity={0.55}
                      strokeWidth={1.25}
                      strokeDasharray="5 5"
                      dot={false}
                      isAnimationActive={false}
                    />
                  )}
                  {hasPrevious && visible.previous && visible.activeUsers && (
                    <Line
                      dataKey="previousActiveUsers"
                      name="Előző időszak aktív felhasználói"
                      stroke={colors.active}
                      strokeOpacity={0.55}
                      strokeWidth={1.25}
                      strokeDasharray="5 5"
                      dot={false}
                      isAnimationActive={false}
                    />
                  )}
                </ComposedChart>
              </ResponsiveContainer>
            )}

            <div className={styles.footnote}>
              Budapesti idő. Az aktív görbe az egyes időszakok egyidejű csúcsát mutatja.
            </div>
          </>
        )}
      </div>
    </section>
  );
}
