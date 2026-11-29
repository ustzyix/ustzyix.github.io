import test from "node:test";
import assert from "node:assert/strict";
import worker from "../edge/worker.mjs";
import { handleTelemetryRequest, runTelemetryRetention } from "../edge/telemetry.mjs";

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

test("retention deletes aggregate rows older than the 90-day cutoff", async () => {
  let query;
  let values;
  const result = await runTelemetryRetention({
    TELEMETRY_DB: {
      prepare(sql) {
        query = sql;
        return {
          bind(...params) {
            values = params;
            return { async run() { return { meta: { changes: 7 } }; } };
          }
        };
      }
    }
  }, new Date("2026-11-29T03:23:00.000Z"));

  assert.equal(query, "DELETE FROM telemetry_daily WHERE day < ?");
  assert.deepEqual(values, ["2026-08-31"]);
  assert.deepEqual(result, { cutoff: "2026-08-31", deletedRows: 7 });
});

test("retention fails closed when the D1 binding is unavailable", async () => {
  await assert.rejects(() => runTelemetryRetention({}, new Date("2026-11-29T00:00:00.000Z")), /TELEMETRY_DB/);
});

test("scheduled Worker invokes retention through waitUntil", async () => {
  let scheduledTask;
  let query;
  let values;
  worker.scheduled({ cron: "23 3 * * *" }, {
    TELEMETRY_DB: {
      prepare(sql) {
        query = sql;
        return {
          bind(...params) {
            values = params;
            return { async run() { return { meta: { changes: 2 } }; } };
          }
        };
      }
    }
  }, {
    waitUntil(promise) { scheduledTask = promise; }
  });

  assert.ok(scheduledTask instanceof Promise);
  await scheduledTask;
  assert.equal(query, "DELETE FROM telemetry_daily WHERE day < ?");
  assert.deepEqual(values, ["2026-08-31"]);
});
