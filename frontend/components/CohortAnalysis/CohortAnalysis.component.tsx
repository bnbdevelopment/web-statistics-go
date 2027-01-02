"use client";
import { useState } from "react";
import { LoadState, useList } from "../useApi";
import { ChartFootnote, ChartLegend, ChartTooltipCard, useChartTheme } from "../ChartParts";
import { useThemeMode } from "../ThemeProvider";
import { formatDate, formatInt, formatPercent } from "@/utils/format";
import {
  Table,
  Alert,
  Tooltip,
  Segmented,
  Empty,
} from "antd";
import type { TableProps } from "antd";
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip as ChartTooltip,
} from "recharts";

interface CohortData {
  cohort_date: string;
  total_users: number;
  retention_data: number[];
}

const CohortSummary = ({ data }: { data: CohortData[] }) => {
  if (!data || data.length < 2) {
    return null;
  }

  const keyWeek = 2;
  let totalRetention = 0;
  let validCohorts = 0;
  let bestCohort = { date: "", retention: -1 };

  data.forEach(cohort => {
    if (cohort.retention_data.length > keyWeek) {
      const retention = cohort.retention_data[keyWeek];
      totalRetention += retention;
      validCohorts++;
      if (retention > bestCohort.retention) {
        bestCohort = { date: cohort.cohort_date, retention };
      }
    }
  });

  if (validCohorts === 0) return null;

  const averageRetention = totalRetention / validCohorts;
  const mostRecentCohort = data[0];
  const recentRetention = mostRecentCohort.retention_data.length > keyWeek ? mostRecentCohort.retention_data[keyWeek] : -1;

  const trend = recentRetention > averageRetention ? "jobb" : "alacsonyabb";
  const trendColor = recentRetention > averageRetention ? "var(--semantic-success)" : "var(--semantic-warning)";

  const insights = [];

  if (recentRetention >= 0) {
    insights.push(
      <li key="1">
        A legfrissebb ({formatDate(new Date(mostRecentCohort.cohort_date))}) csoport megtartása a {keyWeek}. héten{" "}
        <strong style={{ color: trendColor }}>{formatPercent(recentRetention, 1)}</strong>, ami {trend} az átlagos {formatPercent(averageRetention, 1)}-nál.
      </li>
    );
  }

  if (bestCohort.retention >= 0) {
    insights.push(
      <li key="2">
        A legjobban teljesítő csoport a <strong style={{ color: "var(--semantic-success)" }}>{formatDate(new Date(bestCohort.date))}-i</strong> volt, {formatPercent(bestCohort.retention, 1)}-os megtartással a {keyWeek}. héten.
      </li>
    );
  }

  return (
    <Alert
      message="Gyors elemzés"
      description={<ul>{insights}</ul>}
      type="success"
      showIcon
      style={{ marginBottom: 20 }}
    />
  );
};

function retentionCellStyle(percentage: number, isDark: boolean): { background: string; color: string } {
  if (isDark) {
    if (percentage <= 0) return { background: "#161618", color: "#F5F5F5" };
    if (percentage <= 10) return { background: "#262547", color: "#F5F5F5" };
    if (percentage <= 25) return { background: "#342B6E", color: "#F5F5F5" };
    if (percentage <= 50) return { background: "#4B2B9E", color: "#F5F5F5" };
    return { background: "#B88CFF", color: "#0A0A0A" };
  }
  if (percentage <= 0) return { background: "#F4F4F5", color: "#18181B" };
  if (percentage <= 10) return { background: "#E2D9FB", color: "#18181B" };
  if (percentage <= 25) return { background: "#C5B2F7", color: "#18181B" };
  if (percentage <= 50) return { background: "#4B1FB8", color: "#FFFFFF" };
  return { background: "#22207F", color: "#FFFFFF" };
}

const CohortAnalysis = ({ query }: { query: string }) => {
  const { resolved } = useThemeMode();
  const isDark = resolved === "dark";
  const { colors, tick, axisLine } = useChartTheme();
  const [view, setView] = useState<string | number>("Táblázat");
  const numberOfWeeks = 12;
  const result = useList<CohortData>(`cohort?${query}&weeks=${numberOfWeeks}`, "POST");
  if (result.status !== "ready") return <LoadState status={result.status} />;
  const data = result.data;

  const calculateAverageRetention = () => {
    if (!data || data.length === 0) return [];

    const weeklyAverages = Array(numberOfWeeks).fill(0);
    const cohortCountsPerWeek = Array(numberOfWeeks).fill(0);

    data.forEach(cohort => {
      cohort.retention_data.forEach((percentage, weekIndex) => {
        if (percentage >= 0) {
          weeklyAverages[weekIndex] += percentage;
          cohortCountsPerWeek[weekIndex]++;
        }
      });
    });

    return weeklyAverages.map((total, index) => ({
      name: `${index}. hét`,
      value: cohortCountsPerWeek[index] > 0 ? total / cohortCountsPerWeek[index] : 0,
    }));
  };

  const renderTableView = () => {
    const columns: TableProps<CohortData>["columns"] = [
      {
        title: "Hét",
        dataIndex: "cohort_date",
        key: "cohort_date",
        render: (text: string) => formatDate(new Date(text)),
        fixed: "left",
      },
      {
        title: "Egyedi munkamenetek",
        dataIndex: "total_users",
        key: "total_users",
        align: "right",
        render: (val: number) => formatInt(val),
        fixed: "left",
      },
      {
        title: "Megtartás hetek szerint",
        children: Array.from({ length: numberOfWeeks }, (_, i) => ({
          title: `${i}. hét`,
          dataIndex: "retention_data",
          key: `week_${i}`,
          render: (retention_data: number[], record: CohortData) => {
            const percentage = retention_data[i];
            const returningSessions = Math.round(
              (record.total_users * percentage) / 100,
            );
            const cohortDate = formatDate(new Date(record.cohort_date));
            const tooltipText = `A ${cohortDate} héten érkezett ${formatInt(record.total_users)} munkamenetből ${formatInt(returningSessions)} tért vissza a(z) ${i}. héten.`;
            const cellStyle = retentionCellStyle(percentage, isDark);

            return (
              <Tooltip title={tooltipText} trigger={["hover", "focus", "click"]}>
                <button
                  type="button"
                  aria-label={tooltipText}
                  style={{
                    backgroundColor: cellStyle.background,
                    color: cellStyle.color,
                    width: "100%",
                    border: 0,
                    padding: "10px 6px",
                    textAlign: "center",
                    borderRadius: 4,
                    font: "inherit",
                  }}
                >
                  {formatPercent(percentage, 1)}
                </button>
              </Tooltip>
            );
          },
        })),
      },
    ];

    return (
      <Table
        dataSource={data}
        columns={columns}
        pagination={false}
        rowKey="cohort_date"
        bordered
        scroll={{ x: "max-content" }}
      />
    );
  };

  const renderChartView = () => {
    const chartData = calculateAverageRetention();

    return (
      <>
        <ChartLegend items={[{ color: colors.primary, label: "Átlagos megtartás (%)", kind: "line" }]} />
        <ResponsiveContainer width="100%" height={340}>
          <AreaChart data={chartData} margin={{ top: 8, right: 8 }}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={colors.grid} />
            <XAxis dataKey="name" axisLine={axisLine} tickLine={false} tick={tick} />
            <YAxis
              domain={[0, 100]}
              axisLine={axisLine}
              tickLine={false}
              tick={tick}
              tickFormatter={(value: number) => `${value}%`}
            />
            <ChartTooltip
              content={({ active, payload }) => {
                const point: { name: string; value: number } | undefined = payload?.[0]?.payload;
                if (!active || !point) return null;
                return (
                  <ChartTooltipCard
                    title={point.name}
                    rows={[{ label: "Átlagos megtartás", value: formatPercent(point.value, 1), color: colors.primary }]}
                  />
                );
              }}
            />
            <Area
              type="monotone"
              dataKey="value"
              name="Átlagos megtartás (%)"
              stroke={colors.primary}
              strokeWidth={2.5}
              fill={colors.primary}
              fillOpacity={0.1}
              isAnimationActive={false}
            />
          </AreaChart>
        </ResponsiveContainer>
        <ChartFootnote>Budapesti idő szerint.</ChartFootnote>
      </>
    );
  };

  return (
    <div style={{ minWidth: 0, maxWidth: "100%" }}>
      <CohortSummary data={data} />
      <Alert
        message="Hogyan kell értelmezni ezt az elemzést?"
        description={
          <div>
            <p>
              A csoportokat a munkamenet-azonosító első előfordulásának hete
              alapján képezzük a kiválasztott időszakon belül.
            </p>
            <p>
              A táblázat megmutatja, hogy az adott csoport azonosítóinak hány
              százaléka jelent meg újra az egyes heteken. A 0. hét az első előfordulás hete.
              A grafikon a csoportok átlagos megtartását mutatja.
            </p>
          </div>
        }
        type="info"
        showIcon
        style={{ marginBottom: 20 }}
      />
      <Segmented
        options={["Táblázat", "Grafikon"]}
        value={view}
        onChange={setView}
        style={{ marginBottom: 20 }}
      />
      {data && data.length > 0 ? (
        view === "Táblázat" ? renderTableView() : renderChartView()
      ) : (
        <Empty description="Nincs elég adat a heti megtartás elemzéséhez." />
      )}
    </div>
  );
};

export default CohortAnalysis;
