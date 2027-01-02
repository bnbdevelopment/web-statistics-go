"use client";
import { Card, Col, Row, Table, Typography, Progress, Button, Empty } from "antd";
import type { TableProps } from "antd";
import { DownloadOutlined } from "@ant-design/icons";
import { formatInt, formatPercent } from "@/utils/format";
import CopyPathButton from "../CopyPathButton";
import { LoadState, useList } from "../useApi";

const { Text } = Typography;

interface LandingPageStat {
  page: string;
  sessions: number;
  bounces: number;
  bounceRate: number;
}

interface ExitPageStat {
  page: string;
  exits: number;
  exitRate: number;
}

interface Props {
  query: string;
}

const landingColumns: TableProps<LandingPageStat>["columns"] = [
  {
    title: "Oldal",
    dataIndex: "page",
    key: "page",
    render: (text: string) => (
      <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
        <Text strong className="mono" style={{ overflowWrap: "anywhere" }}>{text || "/"}</Text>
        <CopyPathButton path={text || "/"} />
      </span>
    ),
  },
  {
    title: "Munkamenet",
    dataIndex: "sessions",
    key: "sessions",
    align: "right",
    render: (val: number) => formatInt(val),
    sorter: (a, b) => a.sessions - b.sessions,
  },
  {
    title: "Visszafordult",
    dataIndex: "bounces",
    key: "bounces",
    align: "right",
    render: (val: number) => formatInt(val),
    sorter: (a, b) => a.bounces - b.bounces,
  },
  {
    title: "Arány",
    dataIndex: "bounceRate",
    key: "bounceRate",
    sorter: (a, b) => a.bounceRate - b.bounceRate,
    render: (rate: number) => {
      let color = "var(--semantic-success)";
      if (rate > 60) color = "var(--semantic-error)";
      else if (rate > 35) color = "var(--semantic-warning)";
      return (
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <Progress
            percent={rate}
            size="small"
            strokeColor={color}
            style={{ width: 44, margin: 0 }}
            showInfo={false}
          />
          <span style={{ color }}>{formatPercent(rate, 1)}</span>
        </div>
      );
    },
  },
];

const exitColumns: TableProps<ExitPageStat>["columns"] = [
  {
    title: "Kilépési oldal",
    dataIndex: "page",
    key: "page",
    render: (text: string) => (
      <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
        <Text strong className="mono" style={{ overflowWrap: "anywhere" }}>{text || "/"}</Text>
        <CopyPathButton path={text || "/"} />
      </span>
    ),
  },
  {
    title: "Kilépések száma",
    dataIndex: "exits",
    key: "exits",
    align: "right",
    render: (val: number) => formatInt(val),
    sorter: (a, b) => a.exits - b.exits,
  },
  {
    title: "Részesedés",
    dataIndex: "exitRate",
    key: "exitRate",
    align: "right",
    sorter: (a, b) => a.exitRate - b.exitRate,
    render: (rate: number) => <strong style={{ color: "var(--text-primary)" }}>{formatPercent(rate, 1)}</strong>,
  },
];

export default function LandingPages({ query }: Props) {
  const landing = useList<LandingPageStat>(`statistics/landing-pages?${query}`);
  const exits = useList<ExitPageStat>(`statistics/exit-pages?${query}`);
  const landingPages = landing.data ?? [];
  const exitPages = exits.data ?? [];

  const exportCSV = <T extends object>(data: T[], filename: string) => {
    if (!data.length) return;
    const headers = Object.keys(data[0]).join(",");
    const rows = data.map((item) => Object.values(item).join(",")).join("\n");
    const blob = new Blob([`${headers}\n${rows}`], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.setAttribute("download", `${filename}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <Row gutter={[16, 16]}>
      <Col xs={24} xl={13}>
        <Card
          style={{ height: "100%" }}
          title="Belépési oldalak és visszafordulás"
          extra={
            <Button
              icon={<DownloadOutlined aria-hidden="true" />}
              aria-label="Belépési oldalak CSV letöltése"
              disabled={!landingPages.length}
              onClick={() => exportCSV(landingPages, "landing_pages")}
            >
              CSV
            </Button>
          }
        >
          {landing.status !== "ready" ? <LoadState status={landing.status} /> : landingPages.length === 0 ? (
            <Empty description="Nincs megjeleníthető belépési oldal." />
          ) : (
            <Table
              scroll={{ x: "max-content" }}
              columns={landingColumns}
              dataSource={landingPages}
              rowKey="page"
              pagination={{ pageSize: 5, hideOnSinglePage: true, responsive: true }}
              size="small"
            />
          )}
        </Card>
      </Col>

      <Col xs={24} xl={11}>
        <Card
          style={{ height: "100%" }}
          title="Kilépési oldalak"
          extra={
            <Button
              icon={<DownloadOutlined aria-hidden="true" />}
              aria-label="Kilépési oldalak CSV letöltése"
              disabled={!exitPages.length}
              onClick={() => exportCSV(exitPages, "exit_pages")}
            >
              CSV
            </Button>
          }
        >
          {exits.status !== "ready" ? <LoadState status={exits.status} /> : exitPages.length === 0 ? (
            <Empty description="Nincs megjeleníthető kilépési oldal." />
          ) : (
            <Table
              scroll={{ x: "max-content" }}
              columns={exitColumns}
              dataSource={exitPages}
              rowKey="page"
              pagination={{ pageSize: 5, hideOnSinglePage: true, responsive: true }}
              size="small"
            />
          )}
        </Card>
      </Col>
    </Row>
  );
}
