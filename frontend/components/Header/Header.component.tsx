"use client";
import { Row, Col, Select, DatePicker } from "antd";
import { useSearchParams } from "next/navigation";
import huHU from "antd/locale/hu_HU";
import "dayjs/locale/hu";
import Image from "next/image";

const { RangePicker } = DatePicker;

interface HeaderProps {
  sites: string[];
  selectedSite: string;
  onDateChange: (dates: [Date | null, Date | null]) => void;
}

export default function Header({
  sites,
  selectedSite,
  onDateChange,
}: HeaderProps) {
  const searchParams = useSearchParams();

  return (
    <header className="site-header">
      <div className="site-header-inner">
        <Row justify="space-between" align="bottom" gutter={[16, 12]}>
          <Col>
            <div style={{ display: "flex", alignItems: "center", gap: 10, minHeight: 36 }}>
              <Image src="/logo.png" alt="" width={28} height={28} priority />
              <span
                style={{
                  fontSize: "1.125rem",
                  fontWeight: 700,
                  letterSpacing: "-0.01em",
                  color: "#18202c",
                }}
              >
                Statisztikák
              </span>
            </div>
          </Col>
          <Col xs={24} md={14} lg={12}>
            <Row gutter={[12, 12]} justify="end">
              <Col xs={24} sm={11}>
                <label htmlFor="site-select" className="control-label">
                  Webhely
                </label>
                <Select
                  id="site-select"
                  style={{ width: "100%" }}
                  placeholder="Válassz webhelyet"
                  value={selectedSite || ""}
                  allowClear
                  options={[
                    { value: "", label: "Összes webhely" },
                    ...sites
                      .filter((site) => site !== "")
                      .map((site: string) => ({ value: site, label: site })),
                  ]}
                  onChange={(value) => {
                    const siteVal = value || "";
                    const params = new URLSearchParams(searchParams.toString());
                    if (siteVal) {
                      params.set("site", siteVal);
                    } else {
                      params.delete("site");
                    }
                    window.history.replaceState(null, "", `?${params.toString()}`);
                  }}
                />
              </Col>
              <Col xs={24} sm={13}>
                <label htmlFor="date-range" className="control-label">
                  Időszak
                </label>
                <RangePicker
                  id="date-range"
                  style={{ width: "100%" }}
                  locale={huHU.DatePicker}
                  placeholder={["Kezdőnap", "Zárónap"]}
                  onChange={(dates) => {
                    onDateChange(
                      dates
                        ? [dates[0]?.toDate() ?? null, dates[1]?.toDate() ?? null]
                        : [null, null],
                    );
                  }}
                />
              </Col>
            </Row>
          </Col>
        </Row>
      </div>
    </header>
  );
}
