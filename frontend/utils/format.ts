const intFormatter = new Intl.NumberFormat("hu-HU", { maximumFractionDigits: 0 });
const numberFormatter = new Intl.NumberFormat("hu-HU", { maximumFractionDigits: 2 });
const signedNumberFormatter = new Intl.NumberFormat("hu-HU", {
  maximumFractionDigits: 1,
  signDisplay: "exceptZero",
});

export const formatInt = (value: number) => intFormatter.format(value);
export const formatNumber = (value: number) => numberFormatter.format(value);
export const formatSignedNumber = (value: number) => signedNumberFormatter.format(value);

export function formatDecimal(value: number, digits = 1) {
  return new Intl.NumberFormat("hu-HU", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value);
}

export function formatPercent(value: number, digits = 1) {
  return `${formatDecimal(value, digits)}%`;
}

export function formatSignedPercent(value: number, digits = 1) {
  return `${new Intl.NumberFormat("hu-HU", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
    signDisplay: "exceptZero",
  }).format(value)}%`;
}

export const formatDateTime = new Intl.DateTimeFormat("hu-HU", {
  timeZone: "Europe/Budapest",
  year: "numeric",
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
}).format;

export const formatDate = new Intl.DateTimeFormat("hu-HU", {
  timeZone: "Europe/Budapest",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
}).format;
