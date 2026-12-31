"use client";

import { Alert, Card, Empty, Grid, Typography } from "antd";
import {
  Area, CartesianGrid, ComposedChart, Line, ResponsiveContainer,
  Tooltip, XAxis, YAxis,
} from "recharts";
import { LoadState, useList } from "../useApi";
import { CHART_AXIS_LINE, CHART_COLORS, CHART_TICK, ChartFootnote, ChartLegend } from "../ChartParts";
import { alignTraffic, chartTime, type TrafficPoint } from "@/utils/traffic";
import { formatInt } from "@/utils/format";
import type { Period } from "@/utils/date";

function periodLabel(period: Period) {
  const format = (value: string) => value.includes("T") ? chartTime(value) : value;
  return period.from === period.to
    ? format(period.from)
    : `${format(period.from)} – ${format(period.to)}`;
}

function PeriodLegend({ label, period, dashed = false }: { label: string; period: Period; dashed?: boolean }) {
  const kind = dashed ? "dashed" : "line";
  return (
    <div>
      <strong>{label}</strong> · {periodLabel(period)}
      <div style={{ marginTop: 4 }}>
        <ChartLegend
          items={[
            { color: CHART_COLORS.primary, label: "Egyedi munkamenetek", kind },
            { color: CHART_COLORS.secondary, label: "Összes kérés", kind },
          ]}
        />
      </div>
    </div>
  );
}

function Reading({ label, timestamp, count, hits }: { label: string; timestamp: string; count?: number; hits?: number }) {
  return (
    <div>
      <strong>{label} · {chartTime(timestamp)}</strong>
      <div style={{ color: CHART_COLORS.primary }}>
        Egyedi munkamenetek · {count === undefined ? "–" : formatInt(count)}
      </div>
      <div style={{ color: CHART_COLORS.secondary }}>
        Összes kérés · {hits === undefined ? "–" : formatInt(hits)}
      </div>
    </div>
  );
}

interface Props {
  current: Period;
  previous: Period;
  intervals: number;
  site: string;
}

export default function TrafficChart({ current, previous, intervals, site }: Props) {
  const url = (range: Period) => `graph?${new URLSearchParams({ site, ...range, intervals: String(intervals) })}`;
  const graph = useList<TrafficPoint>(url(current));
  const baseline = useList<TrafficPoint>(url(previous));
  const small = !Grid.useBreakpoint().sm;
  const rows = alignTraffic(graph.data ?? [], baseline.data ?? []);
  const hasPrevious = Boolean(baseline.data?.length);
  const empty = !rows.length || (baseline.status === "ready" &&
    !rows.some(row => row.totalRequests || row.previousRequests));

  return (
    <Card title="Munkamenetek és kérések" style={{ marginTop: 20 }}>
      {graph.status !== "ready" ? <LoadState status={graph.status} /> : (
        <>
          <div style={{ display: "flex", gap: "12px 40px", flexWrap: "wrap", marginBottom: 4 }}>
            <PeriodLegend label={current.from.includes("T") ? "Utolsó 24 óra" : "Kiválasztott időszak"} period={current} />
            {hasPrevious && <PeriodLegend label="Előző időszak" period={previous} dashed />}
          </div>
          {baseline.status === "loading" && <Typography.Text type="secondary">Az előző időszak betöltése…</Typography.Text>}
          {baseline.status === "error" && <Alert type="warning" showIcon message="Az előző időszak grafikonja nem tölthető be." />}
          {baseline.status === "ready" && !hasPrevious && <Typography.Text>Nincs adat az előző időszakhoz.</Typography.Text>}
          {empty ? <Empty description="Nincs megjeleníthető forgalmi adat." /> : (
            <ResponsiveContainer width="100%" height={small ? 260 : 320}>
              <ComposedChart data={rows} margin={{ top: 16, right: 8 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={CHART_COLORS.grid} />
                <XAxis
                  dataKey="timestamp"
                  tickFormatter={value => chartTime(value, true)}
                  minTickGap={20}
                  axisLine={CHART_AXIS_LINE}
                  tickLine={false}
                  tick={CHART_TICK}
                />
                <YAxis
                  allowDecimals={false}
                  width="auto"
                  axisLine={CHART_AXIS_LINE}
                  tickLine={false}
                  tick={CHART_TICK}
                />
                <Tooltip position={small ? { x: 0 } : undefined} content={({ active, payload }) => {
                  const point: typeof rows[number] | undefined = payload[0]?.payload;
                  if (!active || !point) return null;
                  return (
                    <div
                      style={{
                        background: CHART_COLORS.surface,
                        border: `1px solid ${CHART_COLORS.border}`,
                        borderRadius: 6,
                        padding: 10,
                        fontSize: 12,
                        display: "grid",
                        gap: 8,
                      }}
                    >
                      <Reading label="Aktuális" timestamp={point.timestamp} count={point.uniqueSessions} hits={point.totalRequests} />
                      {point.previousTimestamp && <Reading label="Előző" timestamp={point.previousTimestamp} count={point.previousSessions} hits={point.previousRequests} />}
                    </div>
                  );
                }} />
                <Area
                  dataKey="totalRequests"
                  name="Összes kérés"
                  stroke={CHART_COLORS.secondary}
                  strokeWidth={2.5}
                  fill={CHART_COLORS.secondary}
                  fillOpacity={0.08}
                  isAnimationActive={false}
                />
                <Area
                  dataKey="uniqueSessions"
                  name="Egyedi munkamenetek"
                  stroke={CHART_COLORS.primary}
                  strokeWidth={2.5}
                  fill={CHART_COLORS.primary}
                  fillOpacity={0.1}
                  isAnimationActive={false}
                />
                {hasPrevious && (
                  <Line
                    dataKey="previousRequests"
                    name="Előző időszak kérései"
                    stroke={CHART_COLORS.secondary}
                    strokeWidth={2}
                    strokeDasharray="6 5"
                    dot={false}
                    isAnimationActive={false}
                  />
                )}
                {hasPrevious && (
                  <Line
                    dataKey="previousSessions"
                    name="Előző időszak egyedi munkamenetei"
                    stroke={CHART_COLORS.primary}
                    strokeWidth={2}
                    strokeDasharray="6 5"
                    dot={false}
                    isAnimationActive={false}
                  />
                )}
              </ComposedChart>
            </ResponsiveContainer>
          )}
          <ChartFootnote>
            Budapesti idő szerint. Az összehasonlítás az időszakok azonos sorszámú szakaszait mutatja.
          </ChartFootnote>
        </>
      )}
    </Card>
  );
}
