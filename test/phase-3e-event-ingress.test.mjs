import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { handleGithubWebhook } from "../edge/phase-3e-event-ingress/worker.mjs";

globalThis.crypto ??= webcrypto;

class FakeD1 {
  rows = new Map();

  prepare(sql) {
    let values = [];
    return {
      bind: (...args) => {
        values = args;
        return {
          run: async () => {
            if (sql.includes("INSERT INTO github_event_deliveries")) {
              const [key, hookId, deliveryId, eventName, hash, repository, sourceRef] = values;
              if (this.rows.has(key)) return { meta: { changes: 0 } };
              this.rows.set(key, {
                delivery_key: key,
                hook_id: hookId,
                delivery_id: deliveryId,
                event_name: eventName,
                payload_sha256: hash,
                repository,
                source_ref: sourceRef,
                dispatch_status: "claimed"
              });
              return { meta: { changes: 1 } };
            }
            if (sql.includes("UPDATE github_event_deliveries")) {
              const key = values[0];
              const row = this.rows.get(key);
              if (row) row.dispatch_status = sql.includes("dispatch_status = 'dispatched'") ? "dispatched" : "dispatch_failed";
              return { meta: { changes: row ? 1 : 0 } };
            }
            throw new Error("Unexpected D1 run statement: " + sql);
          },
          first: async () => {
            if (sql.includes("SELECT payload_sha256")) {
              const row = this.rows.get(values[0]);
              return row ? {
                payload_sha256: row.payload_sha256,
                dispatch_status: row.dispatch_status
              } : null;
            }
            throw new Error("Unexpected D1 first statement: " + sql);
          }
        };
      }
    };
  }
}

const secret = "phase-3e-test-secret-only";
const deliveryId = "b7a1d1d2-3e4f-4a5b-8c6d-7e8f90123456";
const hookId = "987654321";

function makePayload(overrides = {}) {
  return {
    action: "opened",
    repository: { full_name: "ustzyix/ustzyix.github.io" },
    pull_request: {
      base: { ref: "phase-3d/publication-preparation" },
      head: { ref: "phase-3e/duplicate-event-delivery-fixture" }
    },
    ...overrides
  };
}

async function signedRequest(payload, id = deliveryId) {
  const body = new TextEncoder().encode(JSON.stringify(payload));
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const mac = await crypto.subtle.sign("HMAC", key, body);
  const signature = "sha256=" + [...new Uint8Array(mac)]
    .map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return new Request("https://test.invalid/__phase3e/event-ingress", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-github-event": "pull_request",
      "x-github-delivery": id,
      "x-github-hook-id": hookId,
      "x-hub-signature-256": signature
    },
    body
  });
}

function makeEnv(db) {
  return {
    EVENT_LEDGER_DB: db,
    GITHUB_WEBHOOK_SECRET: secret,
    GITHUB_ACTIONS_TOKEN: "test-token-not-a-real-secret",
    GITHUB_REPOSITORY: "ustzyix/ustzyix.github.io",
    DUPLICATE_EVENT_TEST_HEAD_REF: "phase-3e/duplicate-event-delivery-fixture"
  };
}

test("Phase 3E scenario 3: same GitHub delivery identity dispatches the Candidate Orchestrator once", async () => {
  const db = new FakeD1();
  const env = makeEnv(db);
  const dispatches = [];
  const fetcher = async (url, init) => {
    dispatches.push({ url, init: JSON.parse(init.body) });
    return new Response(null, { status: 204 });
  };
  const payload = makePayload();

  const first = await handleGithubWebhook(await signedRequest(payload), env, fetcher);
  const duplicate = await handleGithubWebhook(await signedRequest(payload), env, fetcher);

  assert.equal(first.status, 202);
  assert.deepEqual(await first.json(), { accepted: true, duplicate: false, dispatched: true });
  assert.equal(duplicate.status, 200);
  assert.deepEqual(await duplicate.json(), {
    accepted: true,
    duplicate: true,
    dispatch_status: "dispatched"
  });
  assert.equal(dispatches.length, 1);
  assert.equal(dispatches[0].url,
    "https://api.github.com/repos/ustzyix/ustzyix.github.io/actions/workflows/media-lifecycle.yml/dispatches");
  assert.deepEqual(dispatches[0].init, {
    ref: "phase-3d/publication-preparation",
    inputs: { force_rebuild: "false", verify_published_assets: "false" }
  });
  assert.equal(db.rows.size, 1);
});

test("Phase 3E scenario 3: reused delivery identity with a different payload is rejected", async () => {
  const db = new FakeD1();
  const env = makeEnv(db);
  let dispatchCount = 0;
  const fetcher = async () => {
    dispatchCount += 1;
    return new Response(null, { status: 204 });
  };

  const first = await handleGithubWebhook(await signedRequest(makePayload()), env, fetcher);
  const alteredPayload = makePayload({ pull_request: { base: { ref: "phase-3d/publication-preparation" }, head: { ref: "phase-3e/duplicate-event-delivery-fixture" }, number: 999 } });
  const conflict = await handleGithubWebhook(await signedRequest(alteredPayload), env, fetcher);

  assert.equal(first.status, 202);
  assert.equal(conflict.status, 409);
  assert.deepEqual(await conflict.json(), { error: "delivery_identity_payload_conflict" });
  assert.equal(dispatchCount, 1);
});

test("Phase 3E scenario 3: invalid webhook signatures cannot claim or dispatch an event", async () => {
  const db = new FakeD1();
  const env = makeEnv(db);
  const request = await signedRequest(makePayload());
  const headers = new Headers(request.headers);
  headers.set("x-hub-signature-256", "sha256=" + "0".repeat(64));
  const invalid = new Request(request.url, {
    method: "POST",
    headers,
    body: await request.arrayBuffer()
  });
  let dispatchCount = 0;

  const response = await handleGithubWebhook(invalid, env, async () => {
    dispatchCount += 1;
    return new Response(null, { status: 204 });
  });

  assert.equal(response.status, 401);
  assert.equal(db.rows.size, 0);
  assert.equal(dispatchCount, 0);
});

test("Phase 3E scenario 3: events outside the disposable test PR scope are ignored", async () => {
  const db = new FakeD1();
  const env = makeEnv(db);
  const payload = makePayload({
    pull_request: {
      base: { ref: "main" },
      head: { ref: "unrelated-branch" }
    }
  });
  let dispatchCount = 0;

  const response = await handleGithubWebhook(await signedRequest(payload), env, async () => {
    dispatchCount += 1;
    return new Response(null, { status: 204 });
  });

  assert.equal(response.status, 202);
  assert.deepEqual(await response.json(), { error: "event_outside_test_scope" });
  assert.equal(db.rows.size, 0);
  assert.equal(dispatchCount, 0);
});
