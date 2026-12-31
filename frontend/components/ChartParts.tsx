"use client";

import type { ReactNode } from "react";
import { Typography } from "antd";

export const CHART_COLORS = {
  primary: "#0f4c81",
  secondary: "#146343",
  grid: "#e2e0d8",
  tick: "#4d5a6b",
  border: "#e2e0d8",
  surface: "#ffffff",
  text: "#18202c",
};

export const CHART_TICK = { fontSize: 12, fill: CHART_COLORS.tick };
export const CHART_AXIS_LINE = { stroke: CHART_COLORS.border };

export interface ChartLegendItem {
  color: string;
  label: string;
  kind?: "line" | "dashed" | "bar";
}

export function ChartLegend({ items }: { items: ChartLegendItem[] }) {
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: "4px 18px", fontSize: 13, marginBottom: 12 }}>
      {items.map(({ color, label, kind = "line" }) => (
        <span key={label} style={{ display: "inline-flex", alignItems: "center", gap: 6, color: CHART_COLORS.text }}>
          {kind === "bar" ? (
            <span aria-hidden="true" style={{ background: color, width: 14, height: 10, borderRadius: 2 }} />
          ) : (
            <span aria-hidden="true" style={{ borderTop: `3px ${kind === "dashed" ? "dashed" : "solid"} ${color}`, width: 28 }} />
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
  return (
    <div
      style={{
        background: CHART_COLORS.surface,
        border: `1px solid ${CHART_COLORS.border}`,
        borderRadius: 6,
        padding: 10,
        fontSize: 12,
        color: CHART_COLORS.text,
        display: "grid",
        gap: 4,
      }}
    >
      <strong style={{ overflowWrap: "anywhere" }}>{title}</strong>
      {rows.map(({ label, value, color }) => (
        <div key={label} style={{ color: color ?? CHART_COLORS.text }}>
          {label} · {value}
        </div>
      ))}
    </div>
  );
}

export function ChartFootnote({ children }: { children: ReactNode }) {
  return (
    <Typography.Text type="secondary" style={{ display: "block", fontSize: 12, marginTop: 8 }}>
      {children}
    </Typography.Text>
  );
}
