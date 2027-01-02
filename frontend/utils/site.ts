export function normalizeExternalSiteUrl(site: string): string | null {
  const raw = site.trim();
  if (!raw) return null;
  let candidate = raw;
  if (raw.includes("://")) {
    try {
      const parsed = new URL(raw);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
      candidate = parsed.hostname;
    } catch {
      return null;
    }
  } else {
    candidate = raw.split(/[/?#]/)[0].split(":")[0];
  }
  const host = candidate.trim().toLowerCase().replace(/\.$/, "");
  if (!host || host.length > 253 || !host.includes(".")) return null;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(":")) return null;
  for (const suffix of [".local", ".localhost", ".internal", ".lan", ".home", ".arpa"]) {
    if (host.endsWith(suffix)) return null;
  }
  const labels = host.split(".");
  for (const label of labels) {
    if (!label || label.length > 63 || !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label)) {
      return null;
    }
  }
  return `https://${host}`;
}

export function siteInitials(site: string): string {
  const cleaned = site
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/^www\./i, "")
    .split(/[/?#:]/)[0]
    .trim();
  if (!cleaned) return "∑";
  const parts = cleaned.split(/[.-]/).filter(Boolean);
  if (parts.length >= 2 && parts[0].length === 1) {
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }
  return cleaned.slice(0, 2).toUpperCase();
}

export function faviconUrl(site: string): string {
  return `/api/v1/favicon?${new URLSearchParams({ site })}`;
}
