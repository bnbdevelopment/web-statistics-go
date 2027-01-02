"use client";

import { Card, Col, Empty, Row } from "antd";
import { LoadState, useList } from "../useApi";
import { ChartFootnote, ChartLegend, ChartTooltipCard, useChartTheme } from "../ChartParts";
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
  const { colors, tick, axisLine } = useChartTheme();
  const days = useList<DayData>(`statistics/traffic-by-day-of-week?${query}`);
  const hours = useList<HourData>(`statistics/traffic-by-hour-of-day?${query}`);
  const formattedHourData = (hours.data ?? []).map(item => ({
    ...item,
    hourLabel: `${String(item.hour).padStart(2, "0")}:00`,
  }));

  return (
    <Row gutter={[16, 16]}>
      <Col xs={24} lg={12}>
        <Card title="Forgalom a hét napjain">
          {days.status !== "ready" ? <LoadState status={days.status} /> :
            !days.data.some(row => row.count > 0) ? <Empty description="Nincs forgalmi adat." /> : (
              <>
                <ChartLegend items={[{ color: colors.primary, label: "Átlagos egyedi munkamenetek", kind: "bar" }]} />
                <div style={{ width: "100%", height: 340 }}>
                  <ResponsiveContainer>
                    <BarChart data={days.data} margin={{ top: 8, right: 8 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={colors.grid} />
                      <XAxis dataKey="day" axisLine={axisLine} tickLine={false} tick={tick} />
                      <YAxis axisLine={axisLine} tickLine={false} tick={tick} />
                      <Tooltip
                        content={({ active, payload }) => {
                          const point: DayData | undefined = payload?.[0]?.payload;
                          if (!active || !point) return null;
                          return (
                            <ChartTooltipCard
                              title={point.day}
                              rows={[{ label: "Átlagos egyedi munkamenetek", value: formatDecimal(point.count, 2), color: colors.primary }]}
                            />
                          );
                        }}
                      />
                      <Bar
                        dataKey="count"
                        fill={colors.primary}
                        name="Átlagos egyedi munkamenetek"
                        radius={[6, 6, 0, 0]}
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
        <Card title="Forgalom óránként">
          {hours.status !== "ready" ? <LoadState status={hours.status} /> :
            !hours.data.some(row => row.count > 0) ? <Empty description="Nincs forgalmi adat." /> : (
              <>
                <ChartLegend items={[{ color: colors.secondary, label: "Átlagos egyedi munkamenetek", kind: "line" }]} />
                <div style={{ width: "100%", height: 340 }}>
                  <ResponsiveContainer>
                    <AreaChart data={formattedHourData} margin={{ top: 8, right: 8 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={colors.grid} />
                      <XAxis dataKey="hourLabel" axisLine={axisLine} tickLine={false} tick={tick} />
                      <YAxis axisLine={axisLine} tickLine={false} tick={tick} />
                      <Tooltip
                        content={({ active, payload }) => {
                          const point: (HourData & { hourLabel: string }) | undefined = payload?.[0]?.payload;
                          if (!active || !point) return null;
                          return (
                            <ChartTooltipCard
                              title={point.hourLabel}
                              rows={[{ label: "Átlagos egyedi munkamenetek", value: formatDecimal(point.count, 2), color: colors.secondary }]}
                            />
                          );
                        }}
                      />
                      <Area
                        type="monotone"
                        dataKey="count"
                        stroke={colors.secondary}
                        strokeWidth={2.5}
                        fill={colors.secondary}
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
