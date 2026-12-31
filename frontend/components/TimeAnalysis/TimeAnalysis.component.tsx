"use client";

import { Card, Col, Empty, Row } from "antd";
import { LoadState, useList } from "../useApi";
import { CHART_AXIS_LINE, CHART_COLORS, CHART_TICK, ChartFootnote, ChartLegend, ChartTooltipCard } from "../ChartParts";
import { formatDecimal } from "@/utils/format";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  AreaChart,
  Area,
} from "recharts";

interface DayData {
  day: string;
  count: number;
}

interface HourData {
  hour: number;
  count: number;
}

const TimeAnalysis = ({ query }: { query: string }) => {
  const days = useList<DayData>(`statistics/traffic-by-day-of-week?${query}`);
  const hours = useList<HourData>(`statistics/traffic-by-hour-of-day?${query}`);
  const formattedHourData = (hours.data ?? []).map(item => ({
    ...item,
    hourLabel: `${String(item.hour).padStart(2, "0")}:00`,
  }));

  return (
    <Row gutter={[{ xs: 12, sm: 16, lg: 20 }, { xs: 12, sm: 16, lg: 20 }]}>
      <Col xs={24} lg={12}>
        <Card title="Átlagos egyedi munkamenetek a hét napjai szerint">
          {days.status !== "ready" ? <LoadState status={days.status} /> :
            !days.data.some(row => row.count > 0) ? <Empty description="Nincs forgalmi adat." /> : (
              <>
                <ChartLegend items={[{ color: CHART_COLORS.primary, label: "Átlagos egyedi munkamenetek", kind: "bar" }]} />
                <div style={{ width: "100%", height: 340 }}>
                  <ResponsiveContainer>
                    <BarChart data={days.data} margin={{ top: 8, right: 8 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={CHART_COLORS.grid} />
                      <XAxis dataKey="day" axisLine={CHART_AXIS_LINE} tickLine={false} tick={CHART_TICK} />
                      <YAxis axisLine={CHART_AXIS_LINE} tickLine={false} tick={CHART_TICK} />
                      <Tooltip
                        content={({ active, payload }) => {
                          const point: DayData | undefined = payload?.[0]?.payload;
                          if (!active || !point) return null;
                          return (
                            <ChartTooltipCard
                              title={point.day}
                              rows={[{ label: "Átlagos egyedi munkamenetek", value: formatDecimal(point.count, 2), color: CHART_COLORS.primary }]}
                            />
                          );
                        }}
                      />
                      <Bar
                        dataKey="count"
                        fill={CHART_COLORS.primary}
                        name="Átlagos egyedi munkamenetek"
                        radius={[4, 4, 0, 0]}
                        maxBarSize={36}
                        isAnimationActive={false}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
                <ChartFootnote>Budapesti idő szerint.</ChartFootnote>
              </>
            )}
        </Card>
      </Col>
      <Col xs={24} lg={12}>
        <Card title="Átlagos egyedi munkamenetek a nap órái szerint">
          {hours.status !== "ready" ? <LoadState status={hours.status} /> :
            !hours.data.some(row => row.count > 0) ? <Empty description="Nincs forgalmi adat." /> : (
              <>
                <ChartLegend items={[{ color: CHART_COLORS.secondary, label: "Átlagos egyedi munkamenetek", kind: "line" }]} />
                <div style={{ width: "100%", height: 340 }}>
                  <ResponsiveContainer>
                    <AreaChart data={formattedHourData} margin={{ top: 8, right: 8 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={CHART_COLORS.grid} />
                      <XAxis dataKey="hourLabel" axisLine={CHART_AXIS_LINE} tickLine={false} tick={CHART_TICK} />
                      <YAxis axisLine={CHART_AXIS_LINE} tickLine={false} tick={CHART_TICK} />
                      <Tooltip
                        content={({ active, payload }) => {
                          const point: (HourData & { hourLabel: string }) | undefined = payload?.[0]?.payload;
                          if (!active || !point) return null;
                          return (
                            <ChartTooltipCard
                              title={point.hourLabel}
                              rows={[{ label: "Átlagos egyedi munkamenetek", value: formatDecimal(point.count, 2), color: CHART_COLORS.secondary }]}
                            />
                          );
                        }}
                      />
                      <Area
                        type="monotone"
                        dataKey="count"
                        stroke={CHART_COLORS.secondary}
                        strokeWidth={2.5}
                        fill={CHART_COLORS.secondary}
                        fillOpacity={0.08}
                        name="Átlagos egyedi munkamenetek"
                        isAnimationActive={false}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
                <ChartFootnote>Budapesti idő szerint.</ChartFootnote>
              </>
            )}
        </Card>
      </Col>
    </Row>
  );
};

export default TimeAnalysis;
