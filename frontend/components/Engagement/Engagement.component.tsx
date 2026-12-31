"use client";
import { Card, Col, Progress, Row, Table, Typography, Empty } from "antd";
import { formatDecimal, formatInt, formatPercent } from "@/utils/format";
import { LoadState, useApi } from "../useApi";

interface EngagementSegment {
  name: string;
  description: string;
  count: number;
  percentage: number;
}

interface EngagementLead {
  sessionId: string;
  score: number;
  duration: number;
  pages: number;
}

interface EngagementResponse {
  segments: EngagementSegment[];
  topSessions: EngagementLead[];
  averageScore: number;
}

interface Props {
  query: string;
}

const { Text } = Typography;

const segmentCopy: Record<string, { name: string; description: string }> = {
  "Highly Engaged": {
    name: "Erősen elkötelezett",
    description: "75 pont felett: fókuszált, magas elköteleződésű munkamenetek.",
  },
  Emerging: {
    name: "Közepesen elkötelezett",
    description: "40–74 pont: közepes elköteleződésű munkamenetek.",
  },
  "At Risk": {
    name: "Kockázatos",
    description: "40 pont alatt: gyors kilépés vagy elakadás.",
  },
};

const columns = [
  { title: "Munkamenet", dataIndex: "sessionId", key: "sessionId" },
  {
    title: "Pontszám",
    dataIndex: "score",
    key: "score",
    align: "right" as const,
    render: (val: number) => formatDecimal(val, 1),
  },
  {
    title: "Időtartam (mp)",
    dataIndex: "duration",
    key: "duration",
    align: "right" as const,
    render: (val: number) => formatInt(Math.round(val)),
  },
  {
    title: "Kérések",
    dataIndex: "pages",
    key: "pages",
    align: "right" as const,
    render: (val: number) => formatInt(val),
  },
];

const Engagement = ({ query }: Props) => {
  const result = useApi<EngagementResponse>(`statistics/engagement?${query}`);
  if (result.status !== "ready") return <LoadState status={result.status} />;
  const data = result.data;

  if (!data?.segments?.length) {
    return <Empty description="Nincs elköteleződési adat." />;
  }

  return (
    <Row gutter={[{ xs: 12, sm: 16, lg: 20 }, { xs: 12, sm: 16, lg: 20 }]}>
      <Col xs={24} lg={10}>
        <Card title={`Átlagos elköteleződés: ${formatDecimal(data.averageScore, 1)}`}>
          {data.segments.map((segment) => {
            const copy = segmentCopy[segment.name];
            return (
              <div key={segment.name} style={{ marginBottom: 16 }}>
                <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 4 }}>
                  <Text strong>{copy?.name ?? segment.name}</Text>
                  <Text style={{ color: "#4d5a6b", fontSize: 13 }}>
                    {formatInt(segment.count)} munkamenet · {formatPercent(segment.percentage, 1)}
                  </Text>
                </div>
                <Text type="secondary" style={{ display: "block", marginBottom: 4 }}>
                  {copy?.description ?? segment.description}
                </Text>
                <Progress percent={segment.percentage} strokeColor="#0f4c81" showInfo={false} />
              </div>
            );
          })}
        </Card>
      </Col>
      <Col xs={24} lg={14}>
        <Card title="Legmagasabb pontszámú munkamenetek">
          <Table scroll={{ x: "max-content" }} columns={columns} dataSource={data.topSessions} pagination={false} rowKey="sessionId" size="small" />
        </Card>
      </Col>
    </Row>
  );
};

export default Engagement;
