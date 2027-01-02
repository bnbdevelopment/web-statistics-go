"use client";
import { Button, Table, Empty } from "antd";
import type { TableProps } from "antd";
import { DownloadOutlined } from "@ant-design/icons";
import { formatInt } from "@/utils/format";
import type { LocationData } from "../Map/Map.component";

const columns: TableProps<LocationData>["columns"] = [
  {
    title: "Város",
    dataIndex: "City",
    key: "City",
  },
  {
    title: "Egyedi munkamenetek",
    dataIndex: "UserCount",
    key: "UserCount",
    align: "right",
    render: (val: number) => formatInt(val),
    sorter: (a, b) => a.UserCount - b.UserCount,
  },
];

const StatisticsTable = ({ site, locations }: { site: string; locations: LocationData[] }) => {
  const exportCSV = () => {
    if (!locations.length) return;
    const headers = "Város,Egyedi munkamenetek";
    const rows = locations.map((loc) => `"${loc.City || "Ismeretlen"}",${loc.UserCount}`).join("\n");
    const blob = new Blob([`${headers}\n${rows}`], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.setAttribute("download", `locations_${site || "all"}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 12 }}>
        <Button
          icon={<DownloadOutlined aria-hidden="true" />}
          onClick={exportCSV}
          disabled={!locations.length}
        >
          CSV letöltése
        </Button>
      </div>
      {locations.length === 0 ? (
        <Empty description="Nincs megjeleníthető földrajzi adat." />
      ) : (
        <Table
          columns={columns}
          dataSource={locations}
          rowKey={({ City, Latitude, Longitude }) => JSON.stringify([City, Latitude, Longitude])}
          pagination={{ pageSize: 8, hideOnSinglePage: true, responsive: true, showSizeChanger: false }}
          size="small"
        />
      )}
    </div>
  );
};

export default StatisticsTable;
