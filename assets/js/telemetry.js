/* Privacy-first, opt-in runtime diagnostics. No identifiers, URLs, cookies, or persistence. */
const config = document.querySelector('meta[name="client-telemetry"]');
const PROJECT_IDS = new Set(["archive-01", "videos-01"]);
const ENDPOINT = "/__telemetry/v1/events";
const MAX_QUEUE = 20;
const BATCH_SIZE = 10;
const queue = [];
let flushTimer = 0;
let initialized = false;

function projectId() {
  let id = "archive-01";
  try { id = decodeURIComponent(location.hash.replace(/^#/, "")) || id; } catch {}
  return PROJECT_IDS.has(id) ? id : "archive-01";
}

function enqueue(type, metric = "", value = 0) {
  if (!initialized || queue.length >= MAX_QUEUE) return;
  const event = { type, projectId: projectId(), metric, value };
  queue.push(event);
  if (queue.length >= BATCH_SIZE) flush();
  else if (!flushTimer) flushTimer = setTimeout(flush, 3000);
}

function flush() {
  if (flushTimer) clearTimeout(flushTimer);
  flushTimer = 0;
  if (!queue.length || !initialized) return;
  const events = queue.splice(0, BATCH_SIZE);
  const body = JSON.stringify({ events });
  try {
    const blob = new Blob([body], { type: "application/json" });
    if (navigator.sendBeacon?.(ENDPOINT, blob)) return;
  } catch {}
  fetch(ENDPOINT, {
    method: "POST",
    body,
    headers: { "Content-Type": "application/json" },
    credentials: "omit",
    cache: "no-store",
    keepalive: true
  }).catch(() => {});
}

function observeVitals() {
  if (!("PerformanceObserver" in window)) return;
  const sample = Math.random() < 0.25;
  if (!sample) return;
  for (const [entryType, metric] of [["largest-contentful-paint", "LCP"], ["layout-shift", "CLS"], ["event", "INP"]]) {
    try {
      const observer = new PerformanceObserver((list) => {
        const entries = list.getEntries();
        if (!entries.length) return;
        const entry = entries[entries.length - 1];
        if (metric === "CLS" && entry.hadRecentInput) return;
        const value = metric === "LCP" ? entry.startTime : metric === "CLS" ? entry.value : entry.duration;
        if (Number.isFinite(value) && value >= 0) enqueue("web_vital", metric, Math.round(value * 100) / 100);
      });
      observer.observe({ type: entryType, buffered: true, ...(entryType === "event" ? { durationThreshold: 40 } : {}) });
    } catch {}
  }
}

function init() {
  if (config?.content !== "enabled") return;
  initialized = true;
  addEventListener("error", (event) => {
    const target = event.target;
    if (target && target !== window && ["IMG", "VIDEO", "AUDIO"].includes(target.tagName)) {
      enqueue("media_error");
    } else {
      enqueue("runtime_error");
    }
  }, true);
  addEventListener("unhandledrejection", () => enqueue("unhandled_rejection"));
  addEventListener("ustzyix:project-load-error", () => enqueue("project_load_error"));
  addEventListener("pagehide", flush);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flush();
  });
  observeVitals();
}

init();
