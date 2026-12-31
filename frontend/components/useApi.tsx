"use client";

import { useEffect, useState } from "react";
import { Alert, Skeleton } from "antd";
import { subscribe, type Result } from "@/utils/request";

export function useApi<T>(endpoint: string, method = "GET", refreshMs = 0): Result<T> {
  const [response, setResponse] = useState<{ endpoint: string; result: Result<T> }>();
  useEffect(() => subscribe<T>(
    `/api/v1/${endpoint}`,
    result => setResponse({ endpoint, result }),
    method,
    refreshMs,
  ), [endpoint, method, refreshMs]);

  return response?.endpoint === endpoint ? response.result : { status: "loading" };
}

export function useList<T>(endpoint: string, method = "GET"): Result<T[]> {
  const result = useApi<T[] | null>(endpoint, method);
  if (result.status !== "ready") return result;
  // Empty Go slices may arrive as null.
  if (result.data === null) return { status: "ready", data: [] };
  return Array.isArray(result.data) ? { status: "ready", data: result.data } : { status: "error" };
}

export function LoadState({ status }: { status: "loading" | "error" }) {
  return status === "loading"
    ? <Skeleton active paragraph={{ rows: 3 }} />
    : <Alert message="Hiba: Az adatok betöltése nem sikerült." type="error" showIcon />;
}
