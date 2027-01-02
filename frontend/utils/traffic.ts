export interface TrafficPoint {
  interval: number;
  timestamp: string;
  uniqueSessions: number;
  totalRequests: number;
  activeUsers?: number;
  peakActiveAt?: string;
}

export interface AlignedTrafficPoint extends TrafficPoint {
  previousTimestamp?: string;
  previousSessions?: number;
  previousRequests?: number;
  previousActiveUsers?: number;
  previousPeakActiveAt?: string;
}

export interface PeakActiveSummary {
  count: number;
  interval: number;
  at?: string;
}

export interface TrafficSeriesVisibility {
  uniqueSessions: boolean;
  totalRequests: boolean;
  activeUsers: boolean;
  previous: boolean;
}

export const DEFAULT_TRAFFIC_SERIES: TrafficSeriesVisibility = {
  uniqueSessions: true,
  totalRequests: true,
  activeUsers: true,
  previous: true,
};

export function alignTraffic(current: TrafficPoint[], previous: TrafficPoint[]): AlignedTrafficPoint[] {
  const priorByInterval = new Map(previous.map(point => [point.interval, point]));
  return current.map(point => {
    const prior = priorByInterval.get(point.interval);
    return {
      ...point,
      previousTimestamp: prior?.timestamp,
      previousSessions: prior?.uniqueSessions,
      previousRequests: prior?.totalRequests,
      previousActiveUsers: prior?.activeUsers,
      previousPeakActiveAt: prior?.peakActiveAt,
    };
  });
}

export function peakActiveUsers(points: TrafficPoint[]): PeakActiveSummary | null {
  let peak: PeakActiveSummary | null = null;
  for (const point of points) {
    if (typeof point.activeUsers !== "number" || !Number.isFinite(point.activeUsers)) {
      continue;
    }
    if (peak === null || point.activeUsers > peak.count) {
      peak = {
        count: point.activeUsers,
        interval: point.interval,
        at: point.activeUsers > 0 ? (point.peakActiveAt || point.timestamp) : undefined,
      };
    }
  }
  return peak;
}

export function hasVisibleMetric(visibility: TrafficSeriesVisibility): boolean {
  return visibility.uniqueSessions || visibility.totalRequests || visibility.activeUsers;
}

export function hasTrafficData(rows: AlignedTrafficPoint[]): boolean {
  return rows.some(row =>
    row.totalRequests > 0 ||
    (row.previousRequests ?? 0) > 0 ||
    row.uniqueSessions > 0 ||
    (row.previousSessions ?? 0) > 0 ||
    (row.activeUsers ?? 0) > 0 ||
    (row.previousActiveUsers ?? 0) > 0,
  );
}

const STORAGE_SERIES_KEY = "webstats-traffic-series";

export function loadSavedSeries(storage?: Pick<Storage, "getItem"> | null): TrafficSeriesVisibility {
  const target = storage ?? (typeof window !== "undefined" ? window.localStorage : null);
  if (!target) return DEFAULT_TRAFFIC_SERIES;
  try {
    const raw = target.getItem(STORAGE_SERIES_KEY);
    if (!raw) return DEFAULT_TRAFFIC_SERIES;
    const parsed = JSON.parse(raw) as Partial<TrafficSeriesVisibility>;
    return {
      uniqueSessions: typeof parsed.uniqueSessions === "boolean" ? parsed.uniqueSessions : true,
      totalRequests: typeof parsed.totalRequests === "boolean" ? parsed.totalRequests : true,
      activeUsers: typeof parsed.activeUsers === "boolean" ? parsed.activeUsers : true,
      previous: typeof parsed.previous === "boolean" ? parsed.previous : true,
    };
  } catch {
    return DEFAULT_TRAFFIC_SERIES;
  }
}

export function saveSeries(
  series: TrafficSeriesVisibility,
  storage?: Pick<Storage, "setItem"> | null,
): void {
  const target = storage ?? (typeof window !== "undefined" ? window.localStorage : null);
  if (!target) return;
  try {
    target.setItem(STORAGE_SERIES_KEY, JSON.stringify(series));
  } catch {
    // Ignore storage quota or privacy-mode errors.
  }
}

function escapeCsvCell(value: string | number | undefined): string {
  const text = value === undefined ? "" : String(value);
  if (/[",\n\r]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export function trafficToCsv(rows: AlignedTrafficPoint[]): string {
  const header = [
    "Időpont (Budapest)",
    "Egyedi munkamenetek",
    "Összes kérés",
    "Aktív felhasználók (csúcs)",
    "Csúcs időpontja (Budapest)",
    "Előző időszak időpontja",
    "Előző egyedi munkamenetek",
    "Előző összes kérés",
    "Előző aktív felhasználók (csúcs)",
  ];
  const lines = [header.join(",")];
  for (const row of rows) {
    lines.push([
      chartTime(row.timestamp),
      row.uniqueSessions,
      row.totalRequests,
      row.activeUsers ?? "",
      row.peakActiveAt ? chartTime(row.peakActiveAt) : "",
      row.previousTimestamp ? chartTime(row.previousTimestamp) : "",
      row.previousSessions ?? "",
      row.previousRequests ?? "",
      row.previousActiveUsers ?? "",
    ].map(escapeCsvCell).join(","));
  }
  return lines.join("\n");
}

const timeZone = "Europe/Budapest";
const fullDate = new Intl.DateTimeFormat("hu-HU", {
  timeZone, dateStyle: "short", timeStyle: "short",
});
const shortDate = new Intl.DateTimeFormat("hu-HU", {
  timeZone, month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
});

export function chartTime(timestamp: string, compact = false) {
  const instant = Date.parse(timestamp);
  if (!Number.isFinite(instant)) return "–";
  return (compact ? shortDate : fullDate).format(instant);
}
