"use client";

import { useEffect, useState, type ReactNode } from "react";
import Image from "next/image";
import dayjs from "dayjs";
import "dayjs/locale/hu";
import huHU from "antd/locale/hu_HU";
import { DatePicker, Popover } from "antd";
import {
  BarChartOutlined,
  BranchesOutlined,
  CalendarOutlined,
  ClockCircleOutlined,
  CloseOutlined,
  DesktopOutlined,
  ExportOutlined,
  MenuFoldOutlined,
  MenuOutlined,
  MenuUnfoldOutlined,
  MoonOutlined,
  ReloadOutlined,
  SearchOutlined,
  SunOutlined,
  TeamOutlined,
} from "@ant-design/icons";
import { DATE_PRESETS, formatLocalDate, type DatePreset } from "@/utils/date";
import { formatInt } from "@/utils/format";
import { normalizeExternalSiteUrl } from "@/utils/site";
import { useThemeMode, type ThemePreference } from "../ThemeProvider";
import SiteFavicon from "../SiteFavicon";
import styles from "./WorkspaceShell.module.css";

const { RangePicker } = DatePicker;

export type DashboardView = "overview" | "timing" | "pages" | "audience";

export const DASHBOARD_VIEWS: {
  key: DashboardView;
  label: string;
}[] = [
  { key: "overview", label: "Áttekintés" },
  { key: "timing", label: "Forgalom és idő" },
  { key: "pages", label: "Oldalak és útvonalak" },
  { key: "audience", label: "Közönség és földrajz" },
];

const SIDEBAR_STORAGE_KEY = "webstats-sidebar-open";

function ViewIcon({ view }: { view: DashboardView }) {
  switch (view) {
    case "overview":
      return <BarChartOutlined aria-hidden="true" />;
    case "timing":
      return <ClockCircleOutlined aria-hidden="true" />;
    case "pages":
      return <BranchesOutlined aria-hidden="true" />;
    case "audience":
      return <TeamOutlined aria-hidden="true" />;
  }
}

interface WorkspaceShellProps {
  sites: string[];
  selectedSite: string;
  onSiteChange: (site: string) => void;
  activeView: DashboardView;
  onViewChange: (view: DashboardView) => void;
  activePreset: DatePreset;
  onPresetChange: (preset: Exclude<DatePreset, "custom">) => void;
  fromDate: Date | null;
  toDate: Date | null;
  onDateChange: (dates: [Date | null, Date | null]) => void;
  activeCount: number | null;
  activeStatus: "loading" | "ready" | "error";
  onFocusActive: () => void;
  anomalyCount: number;
  alertCount: number;
  lastUpdatedLabel: string;
  onRefresh: () => void;
  children: ReactNode;
}

export default function WorkspaceShell({
  sites,
  selectedSite,
  onSiteChange,
  activeView,
  onViewChange,
  activePreset,
  onPresetChange,
  fromDate,
  toDate,
  onDateChange,
  activeCount,
  activeStatus,
  onFocusActive,
  anomalyCount,
  alertCount,
  lastUpdatedLabel,
  onRefresh,
  children,
}: WorkspaceShellProps) {
  const { preference, setPreference } = useThemeMode();
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [siteQuery, setSiteQuery] = useState("");
  const [dateOpen, setDateOpen] = useState(false);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(SIDEBAR_STORAGE_KEY);
      if (saved === "0") setSidebarOpen(false);
    } catch {
      // Ignore storage errors.
    }
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMobileOpen(false);
        setDateOpen(false);
      }
      if (event.key === "/" && !event.metaKey && !event.ctrlKey && !event.altKey) {
        const target = event.target instanceof HTMLElement ? event.target : null;
        if (
          target &&
          (target.tagName === "INPUT" ||
            target.tagName === "TEXTAREA" ||
            target.tagName === "SELECT" ||
            target.isContentEditable)
        ) {
          return;
        }
        event.preventDefault();
        if (window.innerWidth <= 960) setMobileOpen(true);
        else setSidebarOpen(true);
        window.setTimeout(() => {
          document.getElementById("site-search")?.focus();
        }, 40);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const toggleDesktopSidebar = () => {
    setSidebarOpen(prev => {
      const next = !prev;
      try {
        window.localStorage.setItem(SIDEBAR_STORAGE_KEY, next ? "1" : "0");
      } catch {
        // Ignore storage errors.
      }
      return next;
    });
  };

  const filteredSites = sites
    .filter(Boolean)
    .filter(site => site.toLowerCase().includes(siteQuery.trim().toLowerCase()));

  const currentViewLabel = DASHBOARD_VIEWS.find(v => v.key === activeView)?.label ?? "Áttekintés";
  const externalUrl = normalizeExternalSiteUrl(selectedSite);

  const liveText =
    activeStatus === "loading"
      ? "Aktív: …"
      : activeStatus === "error" || activeCount === null
        ? "Aktív: hiba"
        : `${formatInt(activeCount)} aktív most`;

  const pickerValue: [dayjs.Dayjs, dayjs.Dayjs] | null =
    fromDate && toDate ? [dayjs(fromDate), dayjs(toDate)] : null;

  const customLabel =
    activePreset === "custom" && fromDate && toDate
      ? `${formatLocalDate(fromDate).slice(5)} – ${formatLocalDate(toDate).slice(5)}`
      : null;

  const themeOptions: { key: ThemePreference; label: string; icon: ReactNode }[] = [
    { key: "light", label: "Világos", icon: <SunOutlined aria-hidden="true" /> },
    { key: "dark", label: "Sötét", icon: <MoonOutlined aria-hidden="true" /> },
    { key: "system", label: "Auto", icon: <DesktopOutlined aria-hidden="true" /> },
  ];

  const handleSelectSite = (site: string) => {
    onSiteChange(site);
    setMobileOpen(false);
  };

  const handleSelectView = (view: DashboardView) => {
    onViewChange(view);
    setMobileOpen(false);
  };

  const datePopoverContent = (
    <div className={styles.popoverBody}>
      <span className={styles.popoverTitle}>Egyéni időszak (budapesti idő)</span>
      <RangePicker
        id="date-range"
        style={{ width: "100%" }}
        locale={huHU.DatePicker}
        value={pickerValue}
        placeholder={["Kezdőnap", "Zárónap"]}
        onChange={(dates) => {
          onDateChange(
            dates
              ? [dates[0]?.toDate() ?? null, dates[1]?.toDate() ?? null]
              : [null, null],
          );
          if (dates?.[0] && dates?.[1]) setDateOpen(false);
        }}
      />
    </div>
  );

  return (
    <div className={styles.shell}>
      <a href="#main-content" className="skip-link">
        Ugrás a tartalomhoz
      </a>

      <button
        type="button"
        className={`${styles.backdrop} ${mobileOpen ? styles.backdropOpen : ""}`}
        aria-label="Menü bezárása"
        tabIndex={mobileOpen ? 0 : -1}
        onClick={() => setMobileOpen(false)}
      />

      <aside
        aria-label="Oldalsáv"
        className={`${styles.sidebar} ${!sidebarOpen ? styles.sidebarCollapsed : ""} ${mobileOpen ? styles.sidebarMobileOpen : ""}`}
      >
        <div className={styles.sidebarHeader}>
          <div className={styles.brand}>
            <Image src="/logo.png" alt="" width={22} height={22} priority />
            <span className={styles.brandText}>Statisztikák</span>
          </div>
          <button
            type="button"
            className={`${styles.iconBtn} ${styles.desktopExpandBtn}`}
            onClick={toggleDesktopSidebar}
            aria-label="Oldalsáv elrejtése"
            title="Oldalsáv elrejtése"
          >
            <MenuFoldOutlined aria-hidden="true" />
          </button>
          <button
            type="button"
            className={`${styles.iconBtn} ${styles.mobileMenuBtn}`}
            onClick={() => setMobileOpen(false)}
            aria-label="Menü bezárása"
          >
            <CloseOutlined aria-hidden="true" />
          </button>
        </div>

        <div className={styles.sidebarBody}>
          <nav className={styles.navSection} aria-label="Nézetek" role="tablist" aria-orientation="vertical">
            <div className={styles.sectionLabel}>Nézetek</div>
            {DASHBOARD_VIEWS.map((view) => {
              const active = activeView === view.key;
              const badgeCount =
                view.key === "timing" ? anomalyCount : view.key === "audience" ? alertCount : 0;
              return (
                <button
                  key={view.key}
                  type="button"
                  role="tab"
                  id={`tab-${view.key}`}
                  aria-selected={active}
                  aria-controls={`panel-${view.key}`}
                  onClick={() => handleSelectView(view.key)}
                  className={`${styles.navRow} ${active ? styles.navRowActive : ""}`}
                >
                  <ViewIcon view={view.key} />
                  <span className={styles.navRowText}>{view.label}</span>
                  {badgeCount > 0 && (
                    <span className={styles.navBadge} aria-label={`${badgeCount} figyelmeztetés`}>
                      {formatInt(badgeCount)}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          <div className={styles.navSection} role="region" aria-label="Webhelyek">
            <div className={styles.sectionLabel}>Webhelyek</div>
            <div className={styles.siteSearchWrap}>
              <SearchOutlined className={styles.siteSearchIcon} aria-hidden="true" />
              <input
                id="site-search"
                type="search"
                className={styles.siteSearch}
                value={siteQuery}
                onChange={e => setSiteQuery(e.target.value)}
                placeholder="Webhely szűrése"
                aria-label="Webhely szűrése"
              />
            </div>

            <button
              type="button"
              onClick={() => handleSelectSite("")}
              aria-current={selectedSite === "" ? "true" : undefined}
              className={`${styles.navRow} ${selectedSite === "" ? styles.navRowActive : ""}`}
            >
              <SiteFavicon site="" size={16} />
              <span className={styles.navRowText}>Összes webhely</span>
            </button>

            {filteredSites.map((site) => {
              const active = selectedSite === site;
              return (
                <button
                  key={site}
                  type="button"
                  title={site}
                  onClick={() => handleSelectSite(site)}
                  aria-current={active ? "true" : undefined}
                  className={`${styles.navRow} ${active ? styles.navRowActive : ""}`}
                >
                  <SiteFavicon site={site} size={16} />
                  <span className={styles.navRowText}>{site}</span>
                </button>
              );
            })}

            {siteQuery.trim() && filteredSites.length === 0 && (
              <div className={styles.siteEmpty}>Nincs találat</div>
            )}
          </div>
        </div>

        <div className={styles.sidebarFooter}>
          <button
            type="button"
            onClick={() => {
              setMobileOpen(false);
              onFocusActive();
            }}
            className={styles.liveRow}
            aria-label={`${liveText}. Ugrás a forgalmi grafikonhoz.`}
          >
            <span
              aria-hidden="true"
              className={`${styles.liveDot} ${activeStatus === "error" ? styles.liveDotError : ""}`}
            />
            <span className={styles.navRowText}>{liveText}</span>
          </button>

          <div className={styles.themeSwitch} role="group" aria-label="Megjelenési téma">
            {themeOptions.map((opt) => {
              const active = preference === opt.key;
              return (
                <button
                  key={opt.key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setPreference(opt.key)}
                  className={`${styles.themeBtn} ${active ? styles.themeBtnActive : ""}`}
                >
                  {opt.icon}
                  <span>{opt.label}</span>
                </button>
              );
            })}
          </div>

        </div>
      </aside>

      <div className={`${styles.workspace} ${!sidebarOpen ? styles.workspaceFull : ""}`}>
        <header className={styles.topbar}>
          <div className={styles.topbarLeft}>
            <button
              type="button"
              className={`${styles.iconBtn} ${styles.mobileMenuBtn}`}
              onClick={() => setMobileOpen(true)}
              aria-label="Menü megnyitása"
            >
              <MenuOutlined aria-hidden="true" />
            </button>
            {!sidebarOpen && (
              <button
                type="button"
                className={`${styles.iconBtn} ${styles.desktopExpandBtn}`}
                onClick={toggleDesktopSidebar}
                aria-label="Oldalsáv megnyitása"
                title="Oldalsáv megnyitása"
              >
                <MenuUnfoldOutlined aria-hidden="true" />
              </button>
            )}

            <div className={styles.breadcrumb}>
              <SiteFavicon site={selectedSite} size={18} />
              <h1 className={styles.workspaceTitle} title={selectedSite}>{selectedSite || "Összes webhely"}</h1>
              {externalUrl && (
                <a
                  href={externalUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={styles.iconBtn}
                  aria-label="Weboldal megnyitása új lapon"
                  title={`Megnyitás: ${externalUrl}`}
                >
                  <ExportOutlined aria-hidden="true" />
                </a>
              )}
              <span className={styles.crumbSep} aria-hidden="true">/</span>
              <span className={styles.crumbView}>{currentViewLabel}</span>
            </div>
          </div>

          <div className={styles.topbarRight}>
            <div className={`${styles.presetTrack} ${styles.presetTrackDesktop}`} role="group" aria-label="Időszak">
              {DATE_PRESETS.map((preset) => {
                const active = activePreset === preset.key;
                return (
                  <button
                    key={preset.key}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onPresetChange(preset.key)}
                    title={preset.label}
                    className={`${styles.presetBtn} ${active ? styles.presetBtnActive : ""}`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>

            <Popover
              content={datePopoverContent}
              trigger="click"
              open={dateOpen}
              onOpenChange={setDateOpen}
              placement="bottomRight"
            >
              <button
                type="button"
                className={`${styles.dateBtn} ${customLabel ? styles.dateBtnActive : ""}`}
                aria-label="Egyéni dátumtartomány kiválasztása"
                title="Egyéni dátumtartomány"
              >
                <CalendarOutlined aria-hidden="true" />
                {customLabel && <span className="mono">{customLabel}</span>}
              </button>
            </Popover>

            <button
              type="button"
              className={styles.iconBtn}
              onClick={onRefresh}
              aria-label="Adatok frissítése"
              title={lastUpdatedLabel ? `Frissítve: ${lastUpdatedLabel}` : "Adatok frissítése"}
            >
              <ReloadOutlined aria-hidden="true" />
            </button>
          </div>
        </header>

        <div className={styles.mobilePresetRow} role="group" aria-label="Gyors időszakválasztás">
          {DATE_PRESETS.map((preset) => {
            const active = activePreset === preset.key;
            return (
              <button
                key={preset.key}
                type="button"
                aria-pressed={active}
                onClick={() => onPresetChange(preset.key)}
                className={`${styles.presetBtn} ${active ? styles.presetBtnActive : ""}`}
              >
                {preset.label}
              </button>
            );
          })}
        </div>

        <main id="main-content" className={styles.content}>
          {children}
        </main>
      </div>
    </div>
  );
}
