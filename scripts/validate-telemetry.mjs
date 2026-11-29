#!/usr/bin/env node
import { readFile } from "node:fs/promises";
const [client, worker, page, entry, dashboard, config, docs, proxy] = await Promise.all([
  readFile("assets/js/telemetry.js", "utf8"),
  readFile("edge/telemetry.mjs", "utf8"),
  readFile("index.html", "utf8"),
  readFile("edge/worker.mjs", "utf8"),
  readFile("diagnostics/diagnostics.js", "utf8"),
  readFile("edge/wrangler.toml", "utf8"),
  readFile("docs/client-telemetry.md", "utf8"),
  readFile("edge/proxy.mjs", "utf8")
]);
const errors = [];
const apiOrigin = "https://ustzyix-github-io.nearzaaaaaa007.workers.dev";
if (!page.includes('<meta name="client-telemetry" content="disabled"/>')) errors.push("Client telemetry must remain disabled by default.");
if (!page.includes(`connect-src 'self' ${apiOrigin}`)) errors.push("The site CSP must allow only the same origin and the configured telemetry API origin.");
for (const field of ["document.cookie", "localStorage", "sessionStorage", "document.referrer", "navigator.userAgent"]) {
  if (client.includes(field)) errors.push("Client telemetry must not access " + field + ".");
}
if (!client.includes(apiOrigin + "/__telemetry/v1/events")) errors.push("Client collector must use the configured Worker API origin.");
if (!dashboard.includes(apiOrigin + "/__telemetry/v1/summary")) errors.push("Diagnostics dashboard must use the configured Worker API origin.");
if (!worker.includes("MAX_BODY_BYTES") || !worker.includes("MAX_EVENTS") || !worker.includes("RATE_LIMITER")) errors.push("Collector must enforce body, batch, and rate limits.");
if (!worker.includes('ALLOWED_WEB_ORIGIN = "https://ustzyix.github.io"') || !worker.includes("Access-Control-Allow-Origin") || !worker.includes("Access-Control-Allow-Headers")) errors.push("Worker must enforce the explicit CORS allowlist and preflight headers.");
if (!proxy.includes(apiOrigin) || !proxy.includes("connect-src")) errors.push("Edge CSP must allow the configured telemetry API origin.");
if (!entry.includes('pathname.startsWith("/__telemetry/")')) errors.push("Worker entrypoint must route telemetry paths to the collector.");
if (!dashboard.includes('credentials: "omit"') || !dashboard.includes("tokenInput.value = ")) errors.push("Dashboard must omit ambient credentials and clear the entered token.");
if (!worker.includes("TELEMETRY_RETENTION_DAYS = 90") || !worker.includes("DELETE FROM telemetry_daily WHERE day < ?")) errors.push("Collector must implement the 90-day aggregate retention deletion.");
if (!entry.includes("runTelemetryRetention(env)") || !config.includes('crons = ["23 3 * * *"]')) errors.push("Worker must schedule the daily retention cleanup.");
if (!config.includes('binding = "TELEMETRY_DB"') || !config.includes('database_name = "ustzyix-telemetry"') || !config.includes('database_id = "64a53c28-ee14-4d53-934a-7f8d71349ae0"')) errors.push("Worker config must declare the existing telemetry D1 database binding.");
if (!config.includes('name = "RATE_LIMITER"') || !config.includes('namespace_id = "2026112901"') || !config.includes("[ratelimits.simple]") || !config.includes("limit = 60") || !config.includes("period = 60")) errors.push("Worker config must declare the telemetry rate-limit binding and 60-second policy.");
if (!docs.includes("90 days") || !docs.includes("03:23 UTC") || !docs.includes(apiOrigin)) errors.push("Telemetry documentation must state retention, cleanup schedule, and API origin.");
if (errors.length) {
  for (const error of errors) console.error("ERROR: " + error);
  process.exitCode = 1;
} else {
  console.log("Telemetry validation passed (opt-in client, explicit cross-origin API/CORS, bounded aggregate collector, protected dashboard, D1 and rate-limit bindings, scheduled 90-day retention).");
}
