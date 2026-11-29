/* Privacy-first, opt-in runtime diagnostics. No identifiers, URLs, cookies, or persistence. */
const config = document.querySelector('meta[name="client-telemetry"]');
const PROJECT_IDS = new Set(["archive-01", "videos-01"]);
const API_ORIGIN = "https://ustzyix-github-io.nearzaaaaaa007.workers.dev";
const ENDPOINT = `${API_ORIGIN}/__telemetry/v1/events`;
const MAX_QUEUE = 20;
const BATCH_SIZE = 10;
const queue = [];
const vitals = { LCP: 0, CLS: 0, INP: 0 };
const interactions = new Map();
let flushTimer = 0;
let initialized = false;

function projectId() {
  let id = "archive-01";
  try {
    id = decodeURIComponent(location.hash.replace(/^#/, "")) || id;
  } catch {}
  return PROJECT_IDS.has(id) ? id : "archive-01";
}

function enqueue(type, metric = "", value = 0) {
  if (!initialized || queue.length >= MAX_QUEUE) return;
  queue.push({ type, projectId: projectId(), metric, value });
  if (queue.length >= BATCH_SIZE) flush();
  else if (!flushTimer) flushTimer = setTimeout(flush, 3000);
}

function flush() {
  if (flushTimer) clearTimeout(flushTimer);
  flushTimer = 0;
  if (!queue.length || !initialized) return;
  const events = queue.splice(0, BATCH_SIZE);
  fetch(ENDPOINT, {
    method: "POST",
    body: JSON.stringify({ events }),
    headers: { "Content-Type": "application/json" },
    credentials: "omit",
    cache: "no-store",
    keepalive: true
  }).catch(() => {});
}

function observeVitals() {
  if (!("PerformanceObserver" in window) || Math.random() >= 0.25) return;
  const observers = [
    ["largest-contentful-paint", "LCP"],
    ["layout-shift", "CLS"],
    ["event", "INP"]
  ];
  for (const [entryType, metric] of observers) {
    try {
      const observer = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          if (metric === "LCP") {
            vitals.LCP = Math.max(vitals.LCP, entry.startTime);
          } else if (metric === "CLS") {
            if (!entry.hadRecentInput) vitals.CLS += entry.value;
          } else if (entry.interactionId) {
            interactions.set(
              entry.interactionId,
              Math.max(interactions.get(entry.interactionId) || 0, entry.duration)
            );
          }
        }
      });
      observer.observe({
        type: entryType,
        buffered: true,
        ...(entryType === "event" ? { durationThreshold: 40 } : {})
      });
    } catch {}
  }
}

function flushVitals() {
  const durations = [...interactions.values()].sort((a, b) => b - a);
  if (durations.length) {
    const index = Math.min(Math.floor(durations.length * 0.02), durations.length - 1);
    vitals.INP = durations[index];
  }
  interactions.clear();
  for (const [metric, value] of Object.entries(vitals)) {
    if (value > 0) enqueue("web_vital", metric, Math.round(value * 100) / 100);
    vitals[metric] = 0;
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
  addEventListener("pagehide", () => {
    flushVitals();
    flush();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") {
      flushVitals();
      flush();
    }
  });
  observeVitals();
}

init();
