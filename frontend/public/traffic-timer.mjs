const INTERVAL_MS = 5 * 60_000;
const IDLE_MS = 2 * 60_000;
const inputs = ["pointerdown", "keydown", "scroll", "touchstart", "mousemove"];

// Wrap the site's existing request. No event or timing data leaves this module.
export function startTrafficTimer(send) {
  let lastInput = 0;
  let nextSend = 0;
  let timer;

  function check() {
    clearTimeout(timer);
    timer = undefined;
    const now = Date.now();
    if (document.visibilityState !== "visible" || now - lastInput >= IDLE_MS) return;
    if (now >= nextSend) {
      nextSend = now + INTERVAL_MS;
      send();
    }
    timer = setTimeout(check, nextSend - now);
  }

  function onInput() {
    if (document.visibilityState !== "visible") return;
    lastInput = Date.now();
    if (timer === undefined || lastInput >= nextSend) check();
  }

  function pause() {
    clearTimeout(timer);
    timer = undefined;
  }

  function onVisibility() {
    if (document.visibilityState === "visible") onInput();
    else pause();
  }

  onVisibility();
  for (const type of inputs) window.addEventListener(type, onInput, { passive: true });
  document.addEventListener("visibilitychange", onVisibility);
  window.addEventListener("pagehide", pause);
  window.addEventListener("pageshow", onVisibility);

  return () => {
    pause();
    for (const type of inputs) window.removeEventListener(type, onInput);
    document.removeEventListener("visibilitychange", onVisibility);
    window.removeEventListener("pagehide", pause);
    window.removeEventListener("pageshow", onVisibility);
  };
}
