export interface TrafficPoint {
  interval: number;
  timestamp: string;
  uniqueSessions: number;
  totalRequests: number;
}

export function alignTraffic(current: TrafficPoint[], previous: TrafficPoint[]) {
  const priorByInterval = new Map(previous.map(point => [point.interval, point]));
  return current.map(point => {
    const prior = priorByInterval.get(point.interval);
    return {
      ...point,
      previousTimestamp: prior?.timestamp,
      previousSessions: prior?.uniqueSessions,
      previousRequests: prior?.totalRequests,
    };
  });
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
