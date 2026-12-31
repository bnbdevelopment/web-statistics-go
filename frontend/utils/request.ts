export type Result<T> =
  | { status: "loading" | "error"; data?: undefined }
  | { status: "ready"; data: T };

export function subscribe<T>(
  url: string,
  publish: (result: Result<T>) => void,
  method = "GET",
  refreshMs = 0,
) {
  let controller: AbortController | undefined;
  async function load() {
    if (controller) {
      // The previous poll is still pending. Its last known count is now stale.
      controller.abort();
      publish({ status: "loading" });
    }
    controller = new AbortController();
    const { signal } = controller;
    try {
      const response = await fetch(url, { method, signal, cache: "no-store" });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = await response.json();
      if (data?.error) throw new Error(data.error);
      if (!signal.aborted) publish({ status: "ready", data });
    } catch {
      if (!signal.aborted) publish({ status: "error" });
    } finally {
      if (!signal.aborted) controller = undefined;
    }
  }

  void load();
  const timer = refreshMs ? setInterval(load, refreshMs) : undefined;
  return () => {
    clearInterval(timer);
    controller?.abort();
  };
}
