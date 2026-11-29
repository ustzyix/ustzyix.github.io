#!/usr/bin/env node
import { readFile } from "node:fs/promises";
const [client, worker, page, entry, dashboard, config, docs] = await Promise.all([
  readFile("assets/js/telemetry.js", "utf8"),
  readFile("edge/telemetry.mjs", "utf8"),
  readFile("index.html", "utf8"),
  readFile("edge/worker.mjs", "utf8"),
  readFile("diagnostics/diagnostics.js", "utf8"),
  readFile("edge/wrangler.toml", "utf8"),
  readFile("docs/client-telemetry.md", "utf8")
]);
const errors = [];
if (!page.includes('<meta name="client-telemetry" content="disabled"/>')) errors.push("Client telemetry must remain disabled by default.");
if (!page.includes("connect-src 'self'")) errors.push("The site CSP must keep telemetry same-origin only.");
for (const field of ["document.cookie", "localStorage", "sessionStorage", "document.referrer", "navigator.userAgent"]) {
  if (client.includes(field)) errors.push("Client telemetry must not access " + field + ".");
}
for (const field of ["url", "referrer", "visitor_id", "user_agent", "ip_address"]) {
  if (worker.includes("INSERT INTO telemetry_daily") && worker.includes(field + ",")) errors.push("Collector must not persist " + field + ".");
}
if (!worker.includes("MAX_BODY_BYTES") || !worker.includes("MAX_EVENTS") || !worker.includes("RATE_LIMITER")) errors.push("Collector must enforce body, batch, and rate limits.");
if (!entry.includes('pathname.startsWith("/__telemetry/")')) errors.push("Worker entrypoint must route telemetry paths to the collector.");
if (!dashboard.includes('credentials: "omit"') || !dashboard.includes("tokenInput.value = ")) errors.push("Dashboard must omit ambient credentials and clear the entered token.");
if (!worker.includes("TELEMETRY_RETENTION_DAYS = 90") || !worker.includes("DELETE FROM telemetry_daily WHERE day < ?")) errors.push("Collector must implement the 90-day aggregate retention deletion.");
if (!entry.includes("runTelemetryRetention(env)") || !config.includes('crons = ["23 3 * * *"]')) errors.push("Worker must schedule the daily retention cleanup.");
if (!docs.includes("90 days") || !docs.includes("03:23 UTC")) errors.push("Telemetry documentation must state the retention period and UTC cleanup schedule.");
if (errors.length) {
  for (const error of errors) console.error("ERROR: " + error);
  process.exitCode = 1;
} else {
  console.log("Telemetry validation passed (opt-in client, bounded allowlist collector, aggregate-only storage, protected dashboard, scheduled 90-day retention).");
}
