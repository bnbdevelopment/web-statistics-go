"use client";
import { useState, type ReactNode } from "react";
import dynamic from "next/dynamic";
import {
  Alert, Card, Statistic, Row, Col, Layout, Divider, Typography, Collapse, Skeleton, Empty, Grid,
} from "antd";
import type { CollapseProps } from "antd";
import { ResponsiveContainer, Tooltip as RechartsTooltip, XAxis, YAxis, BarChart, Bar, CartesianGrid } from "recharts";
import { useSearchParams } from "next/navigation";
import StatisticsTable from "../StatisticsTable/StatisticsTable.component";
import Header from "../Header/Header.component";
import Footer from "../Footer/Footer.component";
import Insights from "../Insights/Insights.component";
import TrafficChart from "./TrafficChart";
import { CHART_AXIS_LINE, CHART_COLORS, CHART_TICK, ChartLegend, ChartTooltipCard } from "../ChartParts";
import { comparisonPeriods, formatLocalDate, type Period } from "@/utils/date";
import { formatInt, formatSignedPercent } from "@/utils/format";
import type { Result } from "@/utils/request";
import { LoadState, useApi, useList } from "../useApi";
import type { LocationData } from "../Map/Map.component";

const MapComponent = dynamic(() => import("../Map/Map.component"), {
  ssr: false,
  loading: () => <Skeleton active style={{ minHeight: 350, padding: 24 }} />,
});

const AverageJourney = dynamic(() => import("../AverageJourney/AverageJourney.component"), {
  ssr: false,
  loading: () => <Skeleton active style={{ minHeight: 350, padding: 24 }} />,
});

const CohortAnalysis = dynamic(() => import("../CohortAnalysis/CohortAnalysis.component"), {
  loading: () => <Skeleton active paragraph={{ rows: 4 }} />,
});

const TimeAnalysis = dynamic(() => import("../TimeAnalysis/TimeAnalysis.component"), {
  loading: () => <Skeleton active paragraph={{ rows: 4 }} />,
});

const Archetypes = dynamic(() => import("../Archetypes/Archetypes.component"), {
  loading: () => <Skeleton active paragraph={{ rows: 4 }} />,
});

const Funnel = dynamic(() => import("../Funnel/Funnel.component"), {
  loading: () => <Skeleton active paragraph={{ rows: 4 }} />,
});

const Engagement = dynamic(() => import("../Engagement/Engagement.component"), {
  loading: () => <Skeleton active paragraph={{ rows: 4 }} />,
});

const Alerts = dynamic(() => import("../Alerts/Alerts.component"), {
  loading: () => <Skeleton active paragraph={{ rows: 3 }} />,
});

const LandingPages = dynamic(() => import("../LandingPages/LandingPages.component"), {
  loading: () => <Skeleton active paragraph={{ rows: 5 }} />,
});

const { Content } = Layout;
const { Title } = Typography;

function formatPeriodSummary(period: Period) {
  if (period.from.includes("T")) {
    return "Utolsó 24 óra (budapesti idő)";
  }
  return period.from === period.to
    ? `${period.from} (budapesti idő)`
    : `${period.from} – ${period.to} (budapesti idő)`;
}

export default function Home() {
  const sites = useApi<{ sites: string[] | null }>("get-sites");
  const selectedSite = useSearchParams().get("site") || "";
  const [[fromDate, toDate], setDates] = useState<[Date | null, Date | null]>([null, null]);
  const [panels, setPanels] = useState<string[]>(["landing-exit", "funnel"]);
  const scope = JSON.stringify([selectedSite, formatLocalDate(fromDate), formatLocalDate(toDate)]);

  return (
    <Layout style={{ minHeight: "100vh", background: "#f6f5f1" }}>
      <a href="#main-content" className="skip-link">
        Ugrás a tartalomhoz
      </a>
      <Header
        sites={sites.data?.sites ?? []}
        selectedSite={selectedSite}
        onDateChange={setDates}
      />
      {sites.status === "error" && (
        <Alert
          type="error"
          message="Hiba: A webhelyek listája nem tölthető be."
          showIcon
          style={{ maxWidth: 1440, width: "100%", margin: "12px auto 0" }}
        />
      )}
      <Dashboard key={scope} {...{ selectedSite, fromDate, toDate, panels, setPanels }} />
      <Footer />
    </Layout>
  );
}

interface DashboardProps {
  selectedSite: string;
  fromDate: Date | null;
  toDate: Date | null;
  panels: string[];
  setPanels: (keys: string[]) => void;
}

function Dashboard({ selectedSite, fromDate, toDate, panels, setPanels }: DashboardProps) {
  const [periods] = useState(() => comparisonPeriods(fromDate, toDate));
  const query = new URLSearchParams({ site: selectedSite, ...periods.current }).toString();
  const previous = new URLSearchParams({ site: selectedSite, ...periods.previous }).toString();
  const pages = useList<PageCount>(`sites?${query}`);
  const locations = useApi<{ locations: LocationData[] | null }>(`get-locations?${query}`);

  const collapseItems: CollapseProps["items"] = [
    {
      key: "landing-exit",
      label: "Belépési és kilépési oldalak",
      children: <LandingPages query={query} />,
    },
    {
      key: "funnel",
      label: "Konverziós tölcsér és riasztások",
      children: (
        <Row gutter={[{ xs: 12, sm: 16, lg: 20 }, { xs: 12, sm: 16, lg: 20 }]}>
          <Col xs={24} lg={14}>
            <Card title="Konverziós tölcsér">
              <Funnel query={query} />
            </Card>
          </Col>
          <Col xs={24} lg={10}>
            <Card title="Riasztások és elköteleződési eltérések">
              <Alerts query={query} />
            </Card>
          </Col>
        </Row>
      ),
    },
    {
      key: "engagement",
      label: "Elköteleződés és munkamenetcsoportok",
      children: <Engagement query={query} />,
    },
    {
      key: "archetypes",
      label: "Munkamenetek viselkedési mintái",
      children: <Archetypes query={query} />,
    },
    {
      key: "time-analysis",
      label: "Munkamenetek a hét napjai és a nap órái szerint",
      children: <TimeAnalysis query={query} />,
    },
    {
      key: "detailed-tables",
      label: "Részletes forgalmi és földrajzi táblázatok",
      children: (
        <Row gutter={[{ xs: 12, sm: 16, lg: 20 }, { xs: 12, sm: 16, lg: 20 }]}>
          <Col xs={24} lg={12}>
            <Card title="Egyedi munkamenetek aloldalanként" style={{ height: "100%" }}>
              <PageChart pages={pages} />
            </Card>
          </Col>
          <Col xs={24} lg={12}>
            <Card title="Egyedi munkamenetek városonként" style={{ height: "100%" }}>
              <Locations result={locations}>
                {rows => <StatisticsTable site={selectedSite} locations={rows} />}
              </Locations>
            </Card>
          </Col>
        </Row>
      ),
    },
    {
      key: "cohort-analysis",
      label: "Munkamenetek heti megtartása",
      children: <CohortAnalysis query={query} />,
    },
    {
      key: "sankey-diagram",
      label: "Oldalak közötti átlépések",
      children: <AverageJourney query={query} />,
    },
  ];

  return (
    <Content id="main-content" className="dashboard-shell">
      <div style={{ marginBottom: 16 }}>
        <Title
          level={1}
          style={{
            fontSize: "clamp(1.35rem, 2.2vw, 1.7rem)",
            margin: "0 0 4px",
            overflowWrap: "anywhere",
            letterSpacing: "-0.015em",
            color: "#18202c",
          }}
        >
          Pillanatkép: {selectedSite || "Összes webhely"}
        </Title>
        <p style={{ margin: 0, fontSize: 13, color: "#4d5a6b" }}>
          {formatPeriodSummary(periods.current)}
        </p>
      </div>
      <Row gutter={[{ xs: 12, sm: 16, lg: 20 }, { xs: 12, sm: 16, lg: 20 }]}>
        <Metric title="Egyedi munkamenetek" endpoint="traffic" field="traffic" query={query} previous={previous} />
        <Metric title="Oldalon töltött átlagos idő (perc)" endpoint="time" field="avgTimeSpent" query={query} previous={previous} />
        <Metric title="Visszafordulási arány (%)" endpoint="bounce-rate" field="bounceRate" query={query} previous={previous} />
        <ActiveSessions site={selectedSite} />
      </Row>
      <TrafficChart site={selectedSite} {...periods} />
      <Insights query={query} />
      <Row gutter={[{ xs: 12, sm: 16, lg: 20 }, { xs: 12, sm: 16, lg: 20 }]} style={{ marginTop: 20 }}>
        <Col xs={24} lg={12}>
          <Card title="Munkamenetek földrajzi eloszlása" style={{ height: "100%" }}>
            <Locations result={locations}>{rows => <MapComponent locations={rows} />}</Locations>
          </Card>
        </Col>
        <Col xs={24} lg={12}>
          <Card title="Top 5 oldal egyedi munkamenetek szerint" style={{ height: "100%" }}>
            <PageChart pages={pages} topFive />
          </Card>
        </Col>
      </Row>
      <Divider style={{ marginTop: 40, marginBottom: 20, borderColor: "#e2e0d8" }}>
        <Title level={2} style={{ fontSize: "1.15rem", margin: 0, color: "#18202c" }}>
          Részletes elemzések
        </Title>
      </Divider>
      <Collapse
        ghost
        activeKey={panels}
        onChange={keys => setPanels(Array.isArray(keys) ? keys : [keys])}
        accordion={false}
        destroyOnHidden={true}
        items={collapseItems}
      />
    </Content>
  );
}

type MetricProps = {
  title: string;
  endpoint: string;
  field: string;
  query: string;
  previous: string;
};

function Metric({ title, endpoint, field, query, previous }: MetricProps) {
  const current = useApi<Record<string, number>>(`${endpoint}?${query}`);
  const baseline = useApi<Record<string, number>>(`${endpoint}?${previous}`);
  const value = current.data?.[field];
  const prior = baseline.data?.[field];
  const delta = value !== undefined && prior !== undefined && prior > 0 ? (value - prior) / prior * 100 : null;
  const color = !delta ? "#4d5a6b" : (delta > 0) !== (field === "bounceRate") ? "#146343" : "#a61d24";
  const valueColor = current.status !== "loading" && !Number.isFinite(value)
    ? "#a61d24"
    : !delta
      ? "#18202c"
      : color;

  return (
    <Col xs={24} sm={12} lg={6}>
      <Card style={{ height: "100%" }}>
        <Statistic
          title={title}
          value={Number.isFinite(value) ? value : "–"}
          precision={field === "traffic" ? 0 : 1}
          decimalSeparator=","
          groupSeparator=" "
          loading={current.status === "loading"}
          valueStyle={{ color: valueColor }}
        />
        {current.status !== "loading" && (
          <div style={{ fontSize: 13, marginTop: 4, color: !Number.isFinite(value) ? "#a61d24" : color }}>
            {!Number.isFinite(value) ? "Hiba: Az adat nem tölthető be." :
              baseline.status === "loading" ? "Összehasonlítás betöltése…" :
              !Number.isFinite(prior) ? "Hiba: Az előző időszak nem tölthető be." :
              delta === null ? "Előző időszak: 0" : (
                <>
                  {delta !== 0 && <span aria-hidden="true">{delta > 0 ? "▲ " : "▼ "}</span>}
                  {`${formatSignedPercent(delta, 1)} az előző időszakhoz képest`}
                </>
              )}
          </div>
        )}
      </Card>
    </Col>
  );
}

function ActiveSessions({ site }: { site: string }) {
  const active = useApi<{ count: number }>(`active?${new URLSearchParams({ site })}`, "GET", 30_000);
  const available = Number.isFinite(active.data?.count);
  const failed = active.status !== "loading" && !available;
  return (
    <Col xs={24} sm={12} lg={6}>
      <Card style={{ height: "100%" }}>
        <Statistic
          title="Aktív egyedi munkamenetek"
          decimalSeparator=","
          groupSeparator=" "
          loading={active.status === "loading"}
          value={available ? active.data?.count : "–"}
          valueStyle={{ color: failed ? "#a61d24" : "#0f4c81" }}
        />
        <div style={{ fontSize: 13, marginTop: 4, color: failed ? "#a61d24" : "#4d5a6b" }}>
          {failed ? "Hiba: A frissítés nem sikerült." : "Az utolsó 5 percben"}
        </div>
      </Card>
    </Col>
  );
}

type PageCount = { page: string; count: number };

function PageChart({ pages, topFive }: { pages: Result<PageCount[]>; topFive?: boolean }) {
  const small = !Grid.useBreakpoint().sm;
  if (pages.status !== "ready") return <LoadState status={pages.status} />;
  if (!pages.data.length) return <Empty description="Nincs megjeleníthető oldal." />;
  const rows = topFive ? [...pages.data].sort((a, b) => b.count - a.count).slice(0, 5) : pages.data;
  return (
    <>
      <ChartLegend items={[{ color: CHART_COLORS.primary, label: "Egyedi munkamenetek", kind: "bar" }]} />
      <ResponsiveContainer width="100%" height={360}>
        <BarChart layout="vertical" data={rows} margin={{ top: 4, right: 12 }}>
          <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke={CHART_COLORS.grid} />
          <XAxis type="number" allowDecimals={false} axisLine={CHART_AXIS_LINE} tickLine={false} tick={CHART_TICK} />
          <YAxis
            dataKey="page"
            type="category"
            width={small ? 88 : 130}
            axisLine={CHART_AXIS_LINE}
            tickLine={false}
            tick={CHART_TICK}
          />
          <RechartsTooltip
            content={({ active, payload }) => {
              const point: PageCount | undefined = payload?.[0]?.payload;
              if (!active || !point) return null;
              return (
                <ChartTooltipCard
                  title={point.page || "/"}
                  rows={[{ label: "Egyedi munkamenetek", value: formatInt(point.count), color: CHART_COLORS.primary }]}
                />
              );
            }}
          />
          <Bar
            dataKey="count"
            fill={CHART_COLORS.primary}
            name="Egyedi munkamenetek"
            radius={[0, 4, 4, 0]}
            maxBarSize={32}
            isAnimationActive={false}
          />
        </BarChart>
      </ResponsiveContainer>
    </>
  );
}

function Locations({ result, children }: {
  result: Result<{ locations: LocationData[] | null }>;
  children: (rows: LocationData[]) => ReactNode;
}) {
  if (result.status !== "ready") return <LoadState status={result.status} />;
  if (!result.data?.locations?.length) return <Empty description="Nincs megjeleníthető földrajzi adat." />;
  return children(result.data.locations);
}
