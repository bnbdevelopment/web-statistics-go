import { useState } from "react";
import { Empty, Select, Table, type TableColumnsType } from "antd";
import CopyPathButton from "../CopyPathButton";
import { dateTime, number, signed, type Journey, type PageStats, type Period } from "./insights";
import styles from "./Insights.module.css";

const tableOptions = {
  pagination: { pageSize: 10, showSizeChanger: false, hideOnSinglePage: true, responsive: true },
  locale: {
    triggerAsc: "Növekvő sorrend",
    triggerDesc: "Csökkenő sorrend",
    cancelSort: "Rendezés törlése",
    emptyText: "Nincs a szűrőnek megfelelő lépés.",
  },
};

function change(row: PageStats) {
  return row.sessions - row.previousSessions;
}

const pageColumns: TableColumnsType<PageStats> = [
  {
    title: "Oldal",
    dataIndex: "page",
    className: styles.path,
    sorter: (a, b) => a.page.localeCompare(b.page, "hu"),
    render: (page: string) => (
      <span style={{ display: "inline-flex", alignItems: "center", gap: 8, maxWidth: "100%" }}>
        <span className="mono" style={{ overflowWrap: "anywhere" }}>{page || "/"}</span>
        <CopyPathButton path={page || "/"} />
      </span>
    ),
  },
  {
    title: "Munkamenetek",
    dataIndex: "sessions",
    align: "right",
    width: 145,
    render: number,
    sorter: (a, b) => a.sessions - b.sessions,
  },
  {
    title: "Előző időszak",
    dataIndex: "previousSessions",
    align: "right",
    width: 135,
    render: number,
    sorter: (a, b) => a.previousSessions - b.previousSessions,
  },
  {
    title: "Változás",
    key: "change",
    align: "right",
    width: 150,
    sortDirections: ["descend", "ascend"],
    sorter: (a, b) => change(a) - change(b),
    render: (_, row) => {
      const delta = change(row);
      return (
        <strong className={delta > 0 ? styles.rise : delta < 0 ? styles.fall : undefined}>
          {signed(delta)}
          {row.previousSessions > 0 && ` (${signed(delta / row.previousSessions * 100)}%)`}
        </strong>
      );
    },
  },
  {
    title: "Kérések",
    dataIndex: "requests",
    align: "right",
    width: 100,
    render: number,
    sorter: (a, b) => a.requests - b.requests,
  },
  {
    title: "Kilépések",
    dataIndex: "exits",
    align: "right",
    width: 110,
    render: number,
    sorter: (a, b) => a.exits - b.exits,
  },
  {
    title: "Kilépési arány",
    dataIndex: "exitRate",
    align: "right",
    width: 140,
    render: (rate: number | null) => rate === null ? "Nincs adat" : `${number(rate)}%`,
    sorter: (a, b, order) => {
      const missing = order === "descend" ? -1 : 101;
      return (a.exitRate ?? missing) - (b.exitRate ?? missing);
    },
  },
];

export function Pages({ pages, previous }: { pages: PageStats[]; previous: Period }) {
  if (!pages.length) {
    return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Nincs adat az oldalak teljesítményéről." />;
  }

  return (
    <>
      <p>
        Előző időszak
        {" "}({dateTime(new Date(previous.from))} – {dateTime(new Date(previous.to))}, budapesti idő).
      </p>
      <p className={styles.note}>
        A változás a munkamenetek számának különbsége. Ha az előző időszakban nem volt
        munkamenet, nem számolunk százalékos változást. A kilépési arány azt mutatja,
        hogy az oldalt érintő munkamenetek hány százaléka ért itt véget.
        {pages.length === 100 && " A lista a 100 legnagyobb abszolút változást mutatja."}
      </p>
      <Table
        {...tableOptions}
        size="small"
        rowKey="page"
        scroll={{ x: 980 }}
        dataSource={pages}
        columns={pageColumns}
      />
    </>
  );
}

const journeyColumns: TableColumnsType<Journey> = [
  {
    title: "Kiinduló oldal",
    dataIndex: "from",
    className: styles.path,
    sorter: (a, b) => a.from.localeCompare(b.from, "hu"),
    render: (from: string) => (
      <span style={{ display: "inline-flex", alignItems: "center", gap: 8, maxWidth: "100%" }}>
        <span className="mono" style={{ overflowWrap: "anywhere" }}>{from || "/"}</span>
        <CopyPathButton path={from || "/"} />
      </span>
    ),
  },
  {
    title: "Következő lépés",
    key: "destination",
    className: styles.path,
    render: (_, row) => {
      if (row.to === null) return <strong className={styles.fall}>Kilépés</strong>;
      if (row.to === row.from) return <strong>Ismétlés ugyanazon az oldalon</strong>;
      return (
        <span style={{ display: "inline-flex", alignItems: "center", gap: 8, maxWidth: "100%" }}>
          <span className="mono" style={{ overflowWrap: "anywhere" }}>{row.to}</span>
          <CopyPathButton path={row.to} />
        </span>
      );
    },
  },
  {
    title: "Lépések",
    dataIndex: "transitions",
    align: "right",
    width: 115,
    render: number,
    sorter: (a, b) => a.transitions - b.transitions,
  },
  {
    title: "Arány",
    dataIndex: "share",
    align: "right",
    width: 105,
    render: (share: number) => `${number(share)}%`,
    sorter: (a, b) => a.share - b.share,
  },
  {
    title: "Visszalépések",
    dataIndex: "returns",
    align: "right",
    width: 145,
    render: number,
    sorter: (a, b) => a.returns - b.returns,
  },
];

const filters = {
  all: { label: "Minden lépés", match: () => true },
  exits: { label: "Kilépések", match: (row: Journey) => row.to === null },
  repeats: { label: "Ismétlések", match: (row: Journey) => row.to === row.from },
  returns: { label: "Visszalépések", match: (row: Journey) => row.returns > 0 },
};

export function Journeys({ journeys }: { journeys: Journey[] }) {
  const [filter, setFilter] = useState<keyof typeof filters>("all");

  if (!journeys.length) {
    return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Nincs megjeleníthető útvonal." />;
  }

  return (
    <>
      <div className={styles.toolbar}>
        <div className={styles.filterGroup}>
          <label htmlFor="journey-filter" className={styles.filterLabel}>Szűrés</label>
          <Select
            id="journey-filter"
            value={filter}
            onChange={setFilter}
            className={styles.select}
            options={Object.entries(filters).map(([value, { label }]) => ({ value, label }))}
          />
        </div>
      </div>
      <p className={styles.note}>
        Az arány az adott oldalról induló összes lépésre vonatkozik, a kilépéseket is beleértve.
        Visszalépéskor a munkamenet azonnal visszatér az előző oldalra (A → B → A).
        {journeys.length === 100 && " A lista a 100 leggyakoribb lépést mutatja."}
      </p>
      <Table
        {...tableOptions}
        size="small"
        rowKey={row => JSON.stringify([row.from, row.to])}
        scroll={{ x: 740 }}
        columns={journeyColumns}
        dataSource={journeys.filter(filters[filter].match)}
      />
    </>
  );
}
