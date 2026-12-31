export interface Period {
  site: string;
  from: string;
  to: string;
}

export interface Anomaly {
  hour: string;
  requests: number;
  expected: number;
}

export interface PageStats {
  page: string;
  sessions: number;
  previousSessions: number;
  requests: number;
  exits: number;
  exitRate: number | null;
}

export interface Journey {
  from: string;
  to: string | null;
  transitions: number;
  share: number;
  returns: number;
}

export interface InsightsData {
  current: Period;
  previous: Period;
  heatmap: number[][];
  anomalies: Anomaly[];
  comparedHours: number;
  pages: PageStats[];
  journeys: Journey[];
}

export {
  formatNumber as number,
  formatSignedNumber as signed,
  formatDateTime as dateTime,
} from "@/utils/format";
