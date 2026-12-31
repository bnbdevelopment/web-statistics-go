"use client";
import { Card, Col, Row, Table, Typography, Progress, Button, Empty } from "antd";
import type { TableProps } from "antd";
import { DownloadOutlined, LoginOutlined, LogoutOutlined } from "@ant-design/icons";
import { formatInt, formatPercent } from "@/utils/format";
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
    title: "Belépési oldal",
    dataIndex: "page",
    key: "page",
    render: (text: string) => <Text strong>{text || "/"}</Text>,
  },
  {
    title: "Egyedi munkamenetek",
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
    title: "Visszafordulási arány",
    dataIndex: "bounceRate",
    key: "bounceRate",
    sorter: (a, b) => a.bounceRate - b.bounceRate,
    render: (rate: number) => {
      let color = "#146343";
      if (rate > 60) color = "#a61d24";
      else if (rate > 35) color = "#8a4f00";
      return (
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <Progress
            percent={rate}
            size="small"
            strokeColor={color}
            style={{ width: 80, margin: 0 }}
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
    render: (text: string) => <Text strong>{text || "/"}</Text>,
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
    title: "Az összes kilépés aránya",
    dataIndex: "exitRate",
    key: "exitRate",
    align: "right",
    sorter: (a, b) => a.exitRate - b.exitRate,
    render: (rate: number) => <strong style={{ color: "#18202c" }}>{formatPercent(rate, 1)}</strong>,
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
    <Row gutter={[{ xs: 12, sm: 16, lg: 20 }, { xs: 12, sm: 16, lg: 20 }]}>
      <Col xs={24} lg={12}>
        <Card
          title={
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <LoginOutlined aria-hidden="true" style={{ color: "#0f4c81" }} />
              <span>Belépési oldalak és visszafordulás</span>
            </div>
          }
          extra={
            <Button
              icon={<DownloadOutlined aria-hidden="true" />}
              aria-label="Belépési oldalak CSV letöltése"
              disabled={!landingPages.length}
              onClick={() => exportCSV(landingPages, "landing_pages")}
            >
              CSV letöltése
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
              pagination={{ pageSize: 5 }}
              size="small"
            />
          )}
        </Card>
      </Col>

      <Col xs={24} lg={12}>
        <Card
          title={
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <LogoutOutlined aria-hidden="true" style={{ color: "#8a4f00" }} />
              <span>Kilépési oldalak</span>
            </div>
          }
          extra={
            <Button
              icon={<DownloadOutlined aria-hidden="true" />}
              aria-label="Kilépési oldalak CSV letöltése"
              disabled={!exitPages.length}
              onClick={() => exportCSV(exitPages, "exit_pages")}
            >
              CSV letöltése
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
              pagination={{ pageSize: 5 }}
              size="small"
            />
          )}
        </Card>
      </Col>
    </Row>
  );
}
