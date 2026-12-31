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

const dayMs = 86_400_000;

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
