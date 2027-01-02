"use client";

import type { ReactNode } from "react";
import { Typography } from "antd";
import { useThemeMode } from "./ThemeProvider";

export const CHART_COLORS = {
  primary: "#22207F",
  secondary: "#0E7047",
  active: "#7004FA",
  error: "#B4232C",
  warning: "#9A5500",
  grid: "#E4E4E7",
  tick: "#52525B",
  border: "#E4E4E7",
  surface: "#FFFFFF",
  text: "#18181B",
};

const DARK_CHART_COLORS = {
  primary: "#8E9BFF",
  secondary: "#4ADEA0",
  active: "#B88CFF",
  error: "#F87171",
  warning: "#F5B841",
  grid: "#313136",
  tick: "#ACACB7",
  border: "#313136",
  surface: "#1A1A1E",
  text: "#F5F5F5",
};

export const CHART_TICK = { fontSize: 12, fill: CHART_COLORS.tick };
export const CHART_AXIS_LINE = { stroke: CHART_COLORS.border };

export function useChartColors() {
  const { resolved } = useThemeMode();
  return resolved === "dark" ? DARK_CHART_COLORS : CHART_COLORS;
}

export function useChartTheme() {
  const colors = useChartColors();
  return {
    colors,
    tick: { fontSize: 12, fill: colors.tick },
    axisLine: { stroke: colors.border },
  };
}

export interface ChartLegendItem {
  color: string;
  label: string;
  kind?: "line" | "dashed" | "bar";
}

export function ChartLegend({ items }: { items: ChartLegendItem[] }) {
  const colors = useChartColors();
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: "4px 16px", fontSize: 12, marginBottom: 12 }}>
      {items.map(({ color, label, kind = "line" }) => (
        <span key={label} style={{ display: "inline-flex", alignItems: "center", gap: 6, color: colors.text }}>
          {kind === "bar" ? (
            <span aria-hidden="true" style={{ background: color, width: 12, height: 8, borderRadius: 2 }} />
          ) : (
            <span aria-hidden="true" style={{ borderTop: `2.5px ${kind === "dashed" ? "dashed" : "solid"} ${color}`, width: 20 }} />
          )}
          {label}
        </span>
      ))}
    </div>
  );
}

export function ChartTooltipCard({
  title,
  rows,
}: {
  title: string;
  rows: { label: string; value: string; color?: string }[];
}) {
  const colors = useChartColors();
  return (
    <div
      style={{
        background: "var(--glass-popover)",
        backdropFilter: "blur(var(--glass-blur)) saturate(var(--glass-saturation))",
        WebkitBackdropFilter: "blur(var(--glass-blur)) saturate(var(--glass-saturation))",
        border: `1px solid ${colors.border}`,
        borderRadius: 10,
        padding: "10px 12px",
        fontSize: 12,
        color: colors.text,
        boxShadow: "inset 0 1px 0 var(--specular), 0 8px 24px -12px rgba(0, 0, 0, 0.45)",
        display: "grid",
        gap: 4,
      }}
    >
      <strong style={{ overflowWrap: "anywhere" }}>{title}</strong>
      {rows.map(({ label, value, color }) => (
        <div key={label} style={{ color: color ?? colors.text }}>
          {label} · {value}
        </div>
      ))}
    </div>
  );
}

export function ChartFootnote({ children }: { children: ReactNode }) {
  return (
    <Typography.Text type="secondary" style={{ display: "block", fontSize: 12, marginTop: 10 }}>
      {children}
    </Typography.Text>
  );
}
