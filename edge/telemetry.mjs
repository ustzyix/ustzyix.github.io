const PROJECT_IDS = new Set(["archive-01", "videos-01"]);
const EVENT_TYPES = new Set(["runtime_error", "unhandled_rejection", "media_error", "project_load_error", "web_vital"]);
const METRICS = new Set(["", "LCP", "CLS", "INP"]);
const MAX_BODY_BYTES = 8192;
const MAX_EVENTS = 10;
const ALLOWED_BROWSER_ORIGIN = "https://ustzyix.github.io";
export const TELEMETRY_RETENTION_DAYS = 90;

function corsHeaders(origin) {
  const headers = { "Vary": "Origin" };
  if (origin === ALLOWED_BROWSER_ORIGIN) {
    headers["Access-Control-Allow-Origin"] = ALLOWED_BROWSER_ORIGIN;
  }
  return headers;
}

function response(status, payload, headers = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      ...headers
    }
  });
}

function preflightResponse(request, url) {
  const origin = request.headers.get("Origin");
  const requestedMethod = request.headers.get("Access-Control-Request-Method") || "";
  const requestedHeaders = (request.headers.get("Access-Control-Request-Headers") || "")
    .split(",").map((value) => value.trim().toLowerCase()).filter(Boolean);
  const policy = url.pathname === "/__telemetry/v1/events"
    ? { method: "POST", headers: new Set(["content-type"]) }
    : url.pathname === "/__telemetry/v1/summary"
      ? { method: "GET", headers: new Set(["authorization"]) }
      : null;

  if (
    origin !== ALLOWED_BROWSER_ORIGIN ||
    !policy ||
    requestedMethod !== policy.method ||
    requestedHeaders.some((header) => !policy.headers.has(header))
  ) {
    return response(403, { error: "preflight_not_allowed" }, corsHeaders(origin));
  }

  return new Response(null, {
    status: 204,
    headers: {
      ...corsHeaders(origin),
      "Access-Control-Allow-Methods": policy.method,
      "Access-Control-Allow-Headers": [...policy.headers].join(", "),
      "Access-Control-Max-Age": "600",
      "Vary": "Origin, Access-Control-Request-Method, Access-Control-Request-Headers",
      "Cache-Control": "no-store"
    }
  });
}

function safeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function runTelemetryRetention(env, now = new Date()) {
  if (!env?.TELEMETRY_DB?.prepare) throw new Error("Telemetry retention requires the TELEMETRY_DB binding.");
  const timestamp = now instanceof Date ? now : new Date(now);
  if (!Number.isFinite(timestamp.getTime())) throw new TypeError("Telemetry retention requires a valid timestamp.");
  const cutoff = new Date(timestamp.getTime() - TELEMETRY_RETENTION_DAYS * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const result = await env.TELEMETRY_DB.prepare(
    "DELETE FROM telemetry_daily WHERE day < ?"
  ).bind(cutoff).run();
  return { cutoff, deletedRows: Number(result?.meta?.changes ?? 0) };
}

async function readBoundedBody(request) {
  const reader = request.body?.getReader();
  if (!reader) return "";
  const chunks = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BODY_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

function validEvent(event) {
  if (!event || typeof event !== "object" || Array.isArray(event)) return false;
  const keys = Object.keys(event);
  if (keys.length !== 4 || !["type", "projectId", "metric", "value"].every((key) => keys.includes(key))) return false;
  if (!EVENT_TYPES.has(event.type) || !PROJECT_IDS.has(event.projectId)) return false;
  if (typeof event.metric !== "string" || !METRICS.has(event.metric)) return false;
  if (event.type === "web_vital") {
    return event.metric !== "" && Number.isFinite(event.value) && event.value >= 0 && event.value <= 120000;
  }
  return event.metric === "" && event.value === 0;
}

async function rateLimit(request, env) {
  if (!env.RATE_LIMITER?.limit) return false;
  const ip = request.headers.get("CF-Connecting-IP") || "anonymous";
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(ip));
  const key = [...new Uint8Array(digest)].slice(0, 16).map((v) => v.toString(16).padStart(2, "0")).join("");
  const result = await env.RATE_LIMITER.limit({ key });
  return result.success;
}

export async function handleTelemetryRequest(request, env) {
  const url = new URL(request.url);
  const origin = request.headers.get("Origin");

  if (request.method === "OPTIONS") return preflightResponse(request, url);
  if (origin && origin !== ALLOWED_BROWSER_ORIGIN) {
    return response(403, { error: "origin_not_allowed" }, corsHeaders(origin));
  }

  const cors = corsHeaders(origin);
  if (url.pathname === "/__telemetry/v1/events" && request.method === "POST") {
    const length = Number(request.headers.get("Content-Length") || 0);
    if (length > MAX_BODY_BYTES) return response(413, { error: "payload_too_large" }, cors);
    if (!env.TELEMETRY_DB || !env.RATE_LIMITER?.limit) return response(503, { error: "collector_not_configured" }, cors);
    let allowed = false;
    try { allowed = await rateLimit(request, env); } catch { return response(503, { error: "rate_limit_unavailable" }, cors); }
    if (!allowed) return response(429, { error: "rate_limited" }, cors);
    let payload;
    try {
      const text = await readBoundedBody(request);
      if (text === null) return response(413, { error: "payload_too_large" }, cors);
      payload = JSON.parse(text);
    } catch { return response(400, { error: "invalid_json" }, cors); }
    if (!payload || !Array.isArray(payload.events) || payload.events.length < 1 || payload.events.length > MAX_EVENTS || !payload.events.every(validEvent)) {
      return response(400, { error: "invalid_events" }, cors);
    }
    const day = new Date().toISOString().slice(0, 10);
    const statements = payload.events.map((event) => env.TELEMETRY_DB.prepare(
      "INSERT INTO telemetry_daily (day, project_id, event_type, metric_name, event_count, value_sum, value_min, value_max) VALUES (?, ?, ?, ?, 1, ?, ?, ?) ON CONFLICT(day, project_id, event_type, metric_name) DO UPDATE SET event_count = event_count + 1, value_sum = value_sum + excluded.value_sum, value_min = MIN(value_min, excluded.value_min), value_max = MAX(value_max, excluded.value_max)"
    ).bind(day, event.projectId, event.type, event.metric, event.value, event.value, event.value));
    try {
      await env.TELEMETRY_DB.batch(statements);
      return response(202, { accepted: payload.events.length }, cors);
    } catch {
      return response(503, { error: "storage_unavailable" }, cors);
    }
  }

  if (url.pathname === "/__telemetry/v1/summary" && request.method === "GET") {
    const token = request.headers.get("Authorization") || "";
    if (!env.TELEMETRY_ADMIN_TOKEN || !safeEqual(token, `Bearer ${env.TELEMETRY_ADMIN_TOKEN}`)) return response(401, { error: "unauthorized" }, cors);
    if (!env.TELEMETRY_DB) return response(503, { error: "collector_not_configured" }, cors);
    try {
      const result = await env.TELEMETRY_DB.prepare(
        "SELECT day, project_id, event_type, metric_name, event_count, value_sum, value_min, value_max FROM telemetry_daily WHERE day >= date('now', '-30 days') ORDER BY day DESC, project_id, event_type"
      ).all();
      return response(200, { days: 30, rows: result.results || [] }, cors);
    } catch {
      return response(503, { error: "storage_unavailable" }, cors);
    }
  }

  return response(404, { error: "not_found" }, cors);
}
