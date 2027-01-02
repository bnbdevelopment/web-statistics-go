"use client";
import { Card, Row, Col, List, Empty } from "antd";
import { formatPercent } from "@/utils/format";
import { LoadState, useList } from "../useApi";
import { UserOutlined, ClockCircleOutlined, RetweetOutlined, AimOutlined } from "@ant-design/icons";

interface ArchetypeCharacteristic {
  name: string;
  value: string;
}

interface Archetype {
  name: string;
  percentage: number;
  characteristics: ArchetypeCharacteristic[];
  example_session_id: string;
}

const archetypeLabels: Record<string, string> = {
  "Célirányos Látogató": "Célirányos munkamenet",
  "Elmélyült Böngésző": "Elmélyült munkamenet",
  "Frusztrált vagy Céltalan": "Elakadt vagy céltalan munkamenet",
  "Általános Látogató": "Általános munkamenet",
};

const characteristicLabels: Record<string, string> = {
  "Feltételezett Cél": "Feltételezett cél",
};

const ArchetypeIcon = ({ name }: { name: string }) => {
  switch (name) {
    case "Célirányos Látogató":
      return <AimOutlined aria-hidden="true" style={{ fontSize: 20, color: "var(--brand-primary)" }} />;
    case "Elmélyült Böngésző":
      return <ClockCircleOutlined aria-hidden="true" style={{ fontSize: 20, color: "var(--semantic-success)" }} />;
    case "Frusztrált vagy Céltalan":
      return <RetweetOutlined aria-hidden="true" style={{ fontSize: 20, color: "var(--semantic-error)" }} />;
    default:
      return <UserOutlined aria-hidden="true" style={{ fontSize: 20, color: "var(--text-secondary)" }} />;
  }
};

const Archetypes = ({ query }: { query: string }) => {
  const result = useList<Archetype>(`statistics/archetypes?${query}`);
  if (result.status !== "ready") return <LoadState status={result.status} />;
  const archetypes = result.data;

  if (archetypes.length === 0) {
    return <Empty description="Nincs elég adat a viselkedési minták azonosításához." />;
  }

  return (
    <Row gutter={[16, 16]}>
      {archetypes.map((archetype) => (
        <Col xs={24} md={archetypes.length === 1 ? 24 : 12} xl={24 / archetypes.length} key={archetype.name}>
          <Card
            title={
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <ArchetypeIcon name={archetype.name} />
                <span style={{ fontWeight: 600 }}>{archetypeLabels[archetype.name] ?? archetype.name}</span>
              </div>
            }
            style={{ height: "100%" }}
            extra={<strong style={{ color: "var(--brand-primary)" }}>{formatPercent(archetype.percentage, 1)}</strong>}
          >
            <List
              dataSource={archetype.characteristics}
              renderItem={(item) => (
                <List.Item>
                  <List.Item.Meta
                    title={characteristicLabels[item.name] ?? item.name}
                    description={item.value}
                  />
                </List.Item>
              )}
            />
          </Card>
        </Col>
      ))}
    </Row>
  );
};

export default Archetypes;
