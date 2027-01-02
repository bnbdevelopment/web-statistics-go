"use client";

import { useState } from "react";
import { GlobalOutlined } from "@ant-design/icons";
import { faviconUrl, siteInitials } from "@/utils/site";

interface Props {
  site: string;
  size?: number;
}

export default function SiteFavicon({ site, size = 18 }: Props) {
  const [failedSite, setFailedSite] = useState<string | null>(null);
  const cleaned = site.trim();

  if (!cleaned) {
    return (
      <span
        aria-hidden="true"
        style={{
          width: size,
          height: size,
          borderRadius: Math.max(4, Math.round(size * 0.28)),
          background: "var(--brand-tint-bg)",
          color: "var(--brand-accent-text)",
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          flexShrink: 0,
          fontSize: Math.max(10, Math.round(size * 0.62)),
        }}
      >
        <GlobalOutlined />
      </span>
    );
  }

  if (failedSite === cleaned) {
    return (
      <span
        aria-hidden="true"
        style={{
          width: size,
          height: size,
          borderRadius: Math.max(4, Math.round(size * 0.28)),
          background: "var(--brand-tint-bg)",
          color: "var(--brand-primary)",
          border: "1px solid var(--brand-tint-border)",
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          flexShrink: 0,
          fontSize: Math.max(9, Math.round(size * 0.48)),
          fontWeight: 700,
          lineHeight: 1,
          letterSpacing: "-0.02em",
        }}
      >
        {siteInitials(cleaned)}
      </span>
    );
  }

  return (
    /* eslint-disable-next-line @next/next/no-img-element */
    <img
      src={faviconUrl(cleaned)}
      width={size}
      height={size}
      alt=""
      loading="lazy"
      decoding="async"
      onError={() => setFailedSite(cleaned)}
      style={{
        width: size,
        height: size,
        borderRadius: Math.max(3, Math.round(size * 0.22)),
        objectFit: "contain",
        flexShrink: 0,
        display: "block",
      }}
    />
  );
}
