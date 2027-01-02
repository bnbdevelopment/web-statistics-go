"use client";
import { useMemo, useState } from "react";
import { Card, Col, Progress, Row, Typography, Empty, Select, Space } from "antd";
import { FilterOutlined } from "@ant-design/icons";
import { formatInt, formatPercent } from "@/utils/format";
import { LoadState, useApi } from "../useApi";

interface FunnelStepStat {
  step: string;
  users: number;
  conversion: number;
  dropoff: number;
}

interface FunnelResponse {
  steps: FunnelStepStat[];
  firstStepSize: number;
  overallConversion: number;
}

interface Props {
  query: string;
}

const { Text } = Typography;

const Funnel = ({ query }: Props) => {
  const [customSteps, setCustomSteps] = useState<string[]>([]);
  const pages = useApi<{ pages: string[] | null }>(`statistics/unique-pages?${query}`);
  const params = new URLSearchParams(query);
  if (customSteps.length) params.set("steps", customSteps.join(","));
  const result = useApi<FunnelResponse>(`statistics/funnel?${params}`);
  const funnel = result.data;

  const renderedSteps = useMemo(() => {
    if (!funnel?.steps?.length || !funnel.firstStepSize) return null;
    return funnel.steps.map((step, index) => (
      <Card key={`${step.step}-${index}`} size="small" style={{ marginBottom: 12 }}>
        <Row gutter={[12, 8]} align="middle" justify="space-between">
          <Col xs={24} sm={10}>
            <Text strong style={{ overflowWrap: "anywhere" }}>{`${index + 1}. ${step.step}`}</Text>
            <div style={{ color: "var(--text-secondary)", fontSize: 12 }}>
              {formatInt(step.users)} egyedi munkamenet {index > 0 ? `(-${formatPercent(step.dropoff, 1)} lemorzsolódás)` : ""}
            </div>
          </Col>
          <Col xs={24} sm={14}>
            <Progress
              percent={step.conversion}
              format={(percent) => formatPercent(percent ?? 0, 1)}
              strokeColor={index === funnel.steps.length - 1 ? "var(--semantic-success)" : "var(--brand-primary)"}
            />
          </Col>
        </Row>
      </Card>
    ));
  }, [funnel]);

  return (
    <div>
      <div style={{ marginBottom: 16 }}>
        <Space direction="vertical" style={{ width: "100%" }}>
          <label
            htmlFor="funnel-steps"
            style={{ display: "flex", alignItems: "center", gap: 6, color: "var(--text-secondary)", fontSize: 12, fontWeight: 600 }}
          >
            <FilterOutlined aria-hidden="true" style={{ color: "var(--brand-primary)" }} />
            Egyedi tölcsér összeállítása (válaszd ki a lépéseket sorrendben):
          </label>
          <Select
            id="funnel-steps"
            mode="tags"
            style={{ width: "100%" }}
            placeholder="Alapértelmezett tölcsér (vagy válassz ki aloldalakat)"
            value={customSteps}
            onChange={(values) => setCustomSteps(values)}
            loading={pages.status === "loading"}
            options={(pages.data?.pages ?? []).map((p) => ({ value: p, label: p }))}
            allowClear
          />
          {pages.status === "error" && <Text style={{ color: "var(--semantic-error)" }}>Hiba: Az oldalak listája nem tölthető be.</Text>}
        </Space>
      </div>

      {result.status !== "ready" ? (
        <LoadState status={result.status} />
      ) : !funnel?.steps?.length || !funnel.firstStepSize ? (
        <Empty description="Nincs elég forgalom a tölcsérhez. Válassz oldalakat a fenti mezőben." />
      ) : (
        <div>
          <Card
            size="small"
            style={{ marginBottom: 16, background: "var(--bg-subtle)", borderColor: "var(--border-subtle)" }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
              <div>
                <Text strong style={{ fontSize: 15, color: "var(--text-primary)" }}>
                  Összesített konverzió: {formatPercent(funnel.overallConversion, 1)}
                </Text>
                <div style={{ color: "var(--text-secondary)", fontSize: 12 }}>
                  Az első lépésnél {formatInt(funnel.firstStepSize)} egyedi munkamenet indult.
                </div>
              </div>
              <span style={{ color: "var(--brand-primary)", fontWeight: 600, fontSize: 13 }}>
                {funnel.steps.length} lépéses tölcsér
              </span>
            </div>
          </Card>
          {renderedSteps}
        </div>
      )}
    </div>
  );
};

export default Funnel;
