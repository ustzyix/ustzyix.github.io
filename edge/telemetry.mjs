const PROJECT_IDS = new Set(["archive-01", "videos-01"]);
const EVENT_TYPES = new Set(["runtime_error", "unhandled_rejection", "media_error", "project_load_error", "web_vital"]);
const METRICS = new Set(["", "LCP", "CLS", "INP"]);
const ALLOWED_WEB_ORIGIN = "https://ustzyix.github.io";
const MAX_BODY_BYTES = 8192;
const MAX_EVENTS = 10;
export const TELEMETRY_RETENTION_DAYS = 90;

function response(status, payload, headers = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", ...headers }
  });
}

function apiResponse(request, status, payload) {
  const origin = request.headers.get("Origin");
  const headers = origin === ALLOWED_WEB_ORIGIN
    ? { "Access-Control-Allow-Origin": ALLOWED_WEB_ORIGIN, "Vary": "Origin" }
    : {};
  return response(status, payload, headers);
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
  if (origin && origin !== ALLOWED_WEB_ORIGIN) return response(403, { error: "origin_not_allowed" });

  if (request.method === "OPTIONS" && ["/__telemetry/v1/events", "/__telemetry/v1/summary"].includes(url.pathname)) {
    if (origin !== ALLOWED_WEB_ORIGIN) return response(403, { error: "origin_not_allowed" });
    return new Response(null, {
      status: 204,
      headers: {
        "Access-Control-Allow-Origin": ALLOWED_WEB_ORIGIN,
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
        "Access-Control-Allow-Headers": "Authorization, Content-Type",
        "Access-Control-Max-Age": "600",
        "Vary": "Origin",
        "Cache-Control": "no-store"
      }
    });
  }

  if (url.pathname === "/__telemetry/v1/events" && request.method === "POST") {
    const length = Number(request.headers.get("Content-Length") || 0);
    if (length > MAX_BODY_BYTES) return apiResponse(request, 413, { error: "payload_too_large" });
    if (!env.TELEMETRY_DB || !env.RATE_LIMITER?.limit) return apiResponse(request, 503, { error: "collector_not_configured" });
    let allowed = false;
    try { allowed = await rateLimit(request, env); } catch { return apiResponse(request, 503, { error: "rate_limit_unavailable" }); }
    if (!allowed) return apiResponse(request, 429, { error: "rate_limited" });
    let payload;
    try {
      const text = await readBoundedBody(request);
      if (text === null) return apiResponse(request, 413, { error: "payload_too_large" });
      payload = JSON.parse(text);
    } catch { return apiResponse(request, 400, { error: "invalid_json" }); }
    if (!payload || !Array.isArray(payload.events) || payload.events.length < 1 || payload.events.length > MAX_EVENTS || !payload.events.every(validEvent)) {
      return apiResponse(request, 400, { error: "invalid_events" });
    }
    const day = new Date().toISOString().slice(0, 10);
    const statements = payload.events.map((event) => env.TELEMETRY_DB.prepare(
      "INSERT INTO telemetry_daily (day, project_id, event_type, metric_name, event_count, value_sum, value_min, value_max) VALUES (?, ?, ?, ?, 1, ?, ?, ?) ON CONFLICT(day, project_id, event_type, metric_name) DO UPDATE SET event_count = event_count + 1, value_sum = value_sum + excluded.value_sum, value_min = MIN(value_min, excluded.value_min), value_max = MAX(value_max, excluded.value_max)"
    ).bind(day, event.projectId, event.type, event.metric, event.value, event.value, event.value));
    try {
      await env.TELEMETRY_DB.batch(statements);
      return apiResponse(request, 202, { accepted: payload.events.length });
    } catch {
      return apiResponse(request, 503, { error: "storage_unavailable" });
    }
  }

  if (url.pathname === "/__telemetry/v1/summary" && request.method === "GET") {
    const token = request.headers.get("Authorization") || "";
    if (!env.TELEMETRY_ADMIN_TOKEN || !safeEqual(token, `Bearer ${env.TELEMETRY_ADMIN_TOKEN}`)) return apiResponse(request, 401, { error: "unauthorized" });
    if (!env.TELEMETRY_DB) return apiResponse(request, 503, { error: "collector_not_configured" });
    try {
      const result = await env.TELEMETRY_DB.prepare(
        "SELECT day, project_id, event_type, metric_name, event_count, value_sum, value_min, value_max FROM telemetry_daily WHERE day >= date('now', '-30 days') ORDER BY day DESC, project_id, event_type"
      ).all();
      return apiResponse(request, 200, { days: 30, rows: result.results || [] });
    } catch {
      return apiResponse(request, 503, { error: "storage_unavailable" });
    }
  }

  return apiResponse(request, 404, { error: "not_found" });
}
