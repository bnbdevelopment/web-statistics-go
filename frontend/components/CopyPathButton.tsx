"use client";

import { useEffect, useRef, useState } from "react";
import { CheckOutlined, CopyOutlined } from "@ant-design/icons";

export default function CopyPathButton({ path }: { path: string }) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => () => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
  }, []);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(path);
    } catch {
      const helper = document.createElement("textarea");
      helper.value = path;
      helper.setAttribute("readonly", "");
      helper.style.position = "fixed";
      helper.style.opacity = "0";
      document.body.appendChild(helper);
      helper.select();
      try {
        document.execCommand("copy");
      } finally {
        document.body.removeChild(helper);
      }
    }
    setCopied(true);
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setCopied(false), 1800);
  };

  return (
    <button
      type="button"
      onClick={handleCopy}
      className="copy-path-btn"
      aria-label={copied ? `Másolva: ${path}` : `Útvonal másolása: ${path}`}
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 4,
        border: "1px solid var(--border-subtle)",
        background: copied ? "var(--brand-tint-bg)" : "transparent",
        color: copied ? "var(--brand-accent-text)" : "var(--text-secondary)",
        borderRadius: 6,
        padding: "2px 6px",
        fontSize: "0.75rem",
        fontWeight: 500,
        lineHeight: 1.4,
        flexShrink: 0,
      }}
    >
      {copied ? <CheckOutlined aria-hidden="true" /> : <CopyOutlined aria-hidden="true" />}
      {copied && <span>Másolva</span>}
    </button>
  );
}
