import test from "node:test";
import assert from "node:assert/strict";
import { handleTelemetryRequest } from "../edge/telemetry.mjs";

function env(overrides = {}) {
  const writes = [];
  const db = {
    prepare(sql) { return { bind(...values) { return { sql, values }; }, async all() { return { results: [] }; } }; },
    async batch(statements) { writes.push(...statements); }
  };
  return { writes, TELEMETRY_DB: db, RATE_LIMITER: { async limit() { return { success: true }; } }, TELEMETRY_ADMIN_TOKEN: "test-token", ...overrides };
}

test("collector fails closed until storage and rate limiting are configured", async () => {
  const response = await handleTelemetryRequest(new Request("https://gallery.example/__telemetry/v1/events", {
    method: "POST",
    body: JSON.stringify({ events: [{ type: "runtime_error", projectId: "archive-01", metric: "", value: 0 }] })
  }), {});
  assert.equal(response.status, 503);
});

test("collector accepts allowlisted events and writes aggregates only", async () => {
  const bindings = env();
  const response = await handleTelemetryRequest(new Request("https://gallery.example/__telemetry/v1/events", {
    method: "POST",
    headers: { Origin: "https://gallery.example", "Content-Type": "application/json" },
    body: JSON.stringify({ events: [{ type: "web_vital", projectId: "videos-01", metric: "LCP", value: 1234 }] })
  }), bindings);
  assert.equal(response.status, 202);
  assert.equal(bindings.writes.length, 1);
  assert.deepEqual(bindings.writes[0].values.slice(1, 5), ["videos-01", "web_vital", "LCP", 1234]);
  assert.doesNotMatch(bindings.writes[0].sql, /url|referrer|user_agent|visitor_id|ip_address/i);
});

test("collector rejects cross-origin requests and unknown fields", async () => {
  const crossOrigin = await handleTelemetryRequest(new Request("https://gallery.example/__telemetry/v1/events", {
    method: "POST", headers: { Origin: "https://attacker.example" }, body: "{}"
  }), env());
  assert.equal(crossOrigin.status, 403);
  const unknownField = await handleTelemetryRequest(new Request("https://gallery.example/__telemetry/v1/events", {
    method: "POST",
    body: JSON.stringify({ events: [{ type: "runtime_error", projectId: "archive-01", metric: "", value: 0, url: "https://private.example" }] })
  }), env());
  assert.equal(unknownField.status, 400);
});

test("summary endpoint requires a bearer token", async () => {
  const response = await handleTelemetryRequest(new Request("https://gallery.example/__telemetry/v1/summary"), env());
  assert.equal(response.status, 401);
});
test("collector enforces the request-size limit and rejects rate-limited batches", async () => {
  const tooLarge = await handleTelemetryRequest(new Request("https://gallery.example/__telemetry/v1/events", {
    method: "POST",
    body: JSON.stringify({ events: [], padding: "x".repeat(9000) })
  }), env());
  assert.equal(tooLarge.status, 413);

  const limited = await handleTelemetryRequest(new Request("https://gallery.example/__telemetry/v1/events", {
    method: "POST",
    body: JSON.stringify({ events: [{ type: "runtime_error", projectId: "archive-01", metric: "", value: 0 }] })
  }), env({ RATE_LIMITER: { async limit() { return { success: false }; } } }));
  assert.equal(limited.status, 429);
});
