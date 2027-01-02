export function formatLocalDate(date: Date | string | null | undefined): string {
  if (!date) return "";
  const d = typeof date === "string" ? new Date(date) : date;
  if (isNaN(d.getTime())) return "";
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export interface Period {
  from: string;
  to: string;
}

export type DatePreset = "24h" | "today" | "yesterday" | "7d" | "30d" | "90d" | "custom";

export const DATE_PRESETS: { key: Exclude<DatePreset, "custom">; label: string }[] = [
  { key: "24h", label: "24 óra" },
  { key: "today", label: "Ma" },
  { key: "yesterday", label: "Tegnap" },
  { key: "7d", label: "7 nap" },
  { key: "30d", label: "30 nap" },
  { key: "90d", label: "90 nap" },
];

const dayMs = 86_400_000;
const budapestDateFmt = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Budapest",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export function parseIsoDateLocal(value: string | null | undefined): Date | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [y, m, d] = value.split("-").map(Number);
  const date = new Date(y, m - 1, d);
  if (
    date.getFullYear() !== y ||
    date.getMonth() !== m - 1 ||
    date.getDate() !== d
  ) {
    return null;
  }
  return date;
}

function budapestToday(now: Date): Date {
  const iso = budapestDateFmt.format(now);
  return parseIsoDateLocal(iso) ?? new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

export function presetDates(
  preset: Exclude<DatePreset, "custom">,
  now = new Date(),
): [Date | null, Date | null] {
  if (preset === "24h") return [null, null];
  const today = budapestToday(now);
  const shiftDays = (days: number) =>
    new Date(today.getFullYear(), today.getMonth(), today.getDate() + days);
  switch (preset) {
    case "today":
      return [today, today];
    case "yesterday": {
      const y = shiftDays(-1);
      return [y, y];
    }
    case "7d":
      return [shiftDays(-6), today];
    case "30d":
      return [shiftDays(-29), today];
    case "90d":
      return [shiftDays(-89), today];
  }
}

export function comparisonPeriods(from: Date | null, to: Date | null, now = new Date()) {
  if (!from || !to) {
    const start = new Date(now.getTime() - dayMs).toISOString();
    return {
      current: { from: start, to: now.toISOString() },
      previous: { from: new Date(now.getTime() - 2 * dayMs).toISOString(), to: start },
      intervals: 24,
    };
  }

  // Treat the picker's calendar labels as UTC day numbers for arithmetic only.
  // The API interprets both inclusive dates in Europe/Budapest.
  const current = { from: formatLocalDate(from), to: formatLocalDate(to) };
  const start = Date.parse(current.from);
  const days = (Date.parse(current.to) - start) / dayMs + 1;
  const before = (n: number) => new Date(start - n * dayMs).toISOString().slice(0, 10);
  return {
    current,
    previous: { from: before(days), to: before(1) },
    intervals: days <= 2 ? 24 : days <= 7 ? 28 : Math.min(days, 30),
  };
}
