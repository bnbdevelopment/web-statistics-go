"use client";

import { useState } from "react";
import { Alert, Button, Card, Skeleton, Tabs } from "antd";
import { useApi } from "../useApi";
import Anomalies from "./Anomalies";
import { Journeys, Pages } from "./Breakdowns";
import Heatmap from "./Heatmap";
import type { InsightsData } from "./insights";
import styles from "./Insights.module.css";

export default function Insights({ query }: { query: string }) {
  const [attempt, setAttempt] = useState(0);

  return (
    <Card className={styles.card} title="Forgalmi elemzés">
      <Report key={attempt} query={query} retry={() => setAttempt(attempt + 1)} />
    </Card>
  );
}

function Report({ query, retry }: { query: string; retry: () => void }) {
  const { status, data } = useApi<InsightsData>(`statistics/insights?${query}`);

  if (status === "loading") {
    return (
      <div role="status">
        Forgalmi adatok betöltése…
        <Skeleton title={false} paragraph={{ rows: 7 }} />
      </div>
    );
  }

  if (status === "error" || !data || !Array.isArray(data.heatmap)) {
    return (
      <Alert
        type="error"
        showIcon
        message="Nem sikerült betölteni a forgalmi elemzést."
        action={<Button onClick={retry}>Újrapróbálkozás</Button>}
      />
    );
  }

  const { heatmap, anomalies, pages, journeys } = data;
  const hasTraffic = heatmap.some(row => row.some(count => count > 0));

  return (
    <>
      <Anomalies items={anomalies} comparedHours={data.comparedHours} hasTraffic={hasTraffic} />
      {(hasTraffic || pages.length > 0 || journeys.length > 0) && (
        <Tabs
          className={styles.tabs}
          defaultActiveKey={hasTraffic ? "heatmap" : "pages"}
          tabBarGutter={20}
          items={[
            { key: "heatmap", label: "Hőtérkép", children: <Heatmap rows={heatmap} /> },
            {
              key: "pages",
              label: "Oldalak",
              children: <Pages pages={pages} previous={data.previous} />,
            },
            {
              key: "journeys",
              label: "Útvonalak",
              children: <Journeys journeys={journeys} />,
            },
          ]}
        />
      )}
    </>
  );
}
