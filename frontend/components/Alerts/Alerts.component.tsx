"use client";
import { Alert, Empty } from "antd";
import { formatPercent } from "@/utils/format";
import { LoadState, useList } from "../useApi";

interface ArchetypeAlert {
  level: "info" | "warning" | "critical" | string;
  message: string;
  metric: string;
  value: number;
  threshold: number;
}

interface Props {
  query: string;
}

const metricLabels: Record<string, string> = {
  "Bounce rate": "Visszafordulási arány",
  "Engagement score": "Elköteleződési pontszám csökkenése",
  "Frusztrált archetípus aránya": "Elakadt munkamenetek aránya",
};

const Alerts = ({ query }: Props) => {
  const result = useList<ArchetypeAlert>(`statistics/alerts?${query}`);
  if (result.status !== "ready") return <LoadState status={result.status} />;
  const alerts = result.data;

  if (!alerts.length) {
    return <Empty description="Nincs riasztás." />;
  }

  const getAlertType = (level: string): "error" | "warning" | "info" => {
    if (level === "critical") return "error";
    if (level === "warning") return "warning";
    return "info";
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {alerts.map((alert, idx) => (
        <Alert
          key={idx}
          type={getAlertType(alert.level)}
          message={alert.message}
          description={`${metricLabels[alert.metric] ?? alert.metric}: ${formatPercent(alert.value, 1)} (küszöb: ${formatPercent(alert.threshold, 0)})`}
          showIcon
        />
      ))}
    </div>
  );
};

export default Alerts;
