const TARGET_BRANCH = "phase-3d/publication-preparation";
const TARGET_WORKFLOW = "media-lifecycle.yml";
const MAX_BODY_BYTES = 1024 * 1024;

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" }
  });
}

async function sha256Hex(value) {
  const digest = await crypto.subtle.digest("SHA-256", value);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function verifySignature(rawBody, signature, secret) {
  if (!signature || !/^sha256=[a-f0-9]{64}$/i.test(signature) || !secret) return false;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const mac = await crypto.subtle.sign("HMAC", key, rawBody);
  const expected = "sha256=" + [...new Uint8Array(mac)]
    .map((byte) => byte.toString(16).padStart(2, "0")).join("");
  const left = new TextEncoder().encode(expected.toLowerCase());
  const right = new TextEncoder().encode(signature.toLowerCase());
  if (left.length !== right.length) return false;
  let mismatch = 0;
  for (let i = 0; i < left.length; i += 1) mismatch |= left[i] ^ right[i];
  return mismatch === 0;
}

async function dispatchCandidateWorkflow({ repository, token, fetcher }) {
  const response = await fetcher(
    `https://api.github.com/repos/${repository}/actions/workflows/${TARGET_WORKFLOW}/dispatches`,
    {
      method: "POST",
      headers: {
        "accept": "application/vnd.github+json",
        "authorization": `Bearer ${token}`,
        "content-type": "application/json",
        "x-github-api-version": "2022-11-28",
        "user-agent": "phase-3e-event-ingress"
      },
      body: JSON.stringify({
        ref: TARGET_BRANCH,
        inputs: {
          force_rebuild: "false",
          verify_published_assets: "false"
        }
      })
    }
  );
  if (response.status !== 204) {
    throw new Error(`workflow_dispatch returned HTTP ${response.status}`);
  }
}

export async function handleGithubWebhook(request, env, fetcher = fetch) {
  if (request.method !== "POST" || new URL(request.url).pathname !== "/__phase3e/event-ingress") {
    return json({ error: "not_found" }, 404);
  }

  const declaredLength = Number(request.headers.get("content-length") || 0);
  if (declaredLength > MAX_BODY_BYTES) return json({ error: "payload_too_large" }, 413);

  const rawBody = await request.arrayBuffer();
  if (rawBody.byteLength > MAX_BODY_BYTES) return json({ error: "payload_too_large" }, 413);

  const signatureValid = await verifySignature(
    rawBody,
    request.headers.get("x-hub-signature-256"),
    env.GITHUB_WEBHOOK_SECRET
  );
  if (!signatureValid) return json({ error: "invalid_signature" }, 401);

  const eventName = request.headers.get("x-github-event");
  const deliveryId = request.headers.get("x-github-delivery");
  const hookId = request.headers.get("x-github-hook-id");
  if (eventName !== "pull_request") return json({ error: "unsupported_event" }, 202);
  if (!deliveryId || !/^[0-9a-f-]{36}$/i.test(deliveryId) || !hookId) {
    return json({ error: "missing_delivery_identity" }, 400);
  }

  let payload;
  try {
    payload = JSON.parse(new TextDecoder().decode(rawBody));
  } catch {
    return json({ error: "invalid_json" }, 400);
  }

  const repository = payload.repository?.full_name;
  const action = payload.action;
  const baseRef = payload.pull_request?.base?.ref;
  const headRef = payload.pull_request?.head?.ref;
  if (repository !== env.GITHUB_REPOSITORY ||
      action !== "opened" ||
      baseRef !== TARGET_BRANCH ||
      headRef !== env.DUPLICATE_EVENT_TEST_HEAD_REF) {
    return json({ error: "event_outside_test_scope" }, 202);
  }

  if (!env.EVENT_LEDGER_DB || !env.GITHUB_ACTIONS_TOKEN) {
    return json({ error: "test_ingress_not_configured" }, 503);
  }

  const deliveryKey = `${hookId}:${deliveryId}`;
  const payloadHash = await sha256Hex(rawBody);
  const inserted = await env.EVENT_LEDGER_DB.prepare(
    `INSERT INTO github_event_deliveries
      (delivery_key, hook_id, delivery_id, event_name, payload_sha256, repository, source_ref, dispatch_status)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'claimed')
     ON CONFLICT(delivery_key) DO NOTHING`
  ).bind(deliveryKey, hookId, deliveryId, eventName, payloadHash, repository, baseRef).run();

  if (inserted.meta?.changes !== 1) {
    const existing = await env.EVENT_LEDGER_DB.prepare(
      "SELECT payload_sha256, dispatch_status FROM github_event_deliveries WHERE delivery_key = ?"
    ).bind(deliveryKey).first();
    if (!existing) return json({ error: "ledger_state_unavailable" }, 503);
    if (existing.payload_sha256 !== payloadHash) {
      return json({ error: "delivery_identity_payload_conflict" }, 409);
    }
    return json({
      accepted: true,
      duplicate: true,
      dispatch_status: existing.dispatch_status
    }, 200);
  }

  try {
    await dispatchCandidateWorkflow({
      repository,
      token: env.GITHUB_ACTIONS_TOKEN,
      fetcher
    });
    await env.EVENT_LEDGER_DB.prepare(
      "UPDATE github_event_deliveries SET dispatch_status = 'dispatched', dispatch_http_status = 204 WHERE delivery_key = ?"
    ).bind(deliveryKey).run();
    return json({ accepted: true, duplicate: false, dispatched: true }, 202);
  } catch (error) {
    await env.EVENT_LEDGER_DB.prepare(
      "UPDATE github_event_deliveries SET dispatch_status = 'dispatch_failed' WHERE delivery_key = ?"
    ).bind(deliveryKey).run();
    console.error("Phase 3E candidate workflow dispatch failed", error);
    return json({ error: "candidate_dispatch_failed", duplicate: false }, 502);
  }
}

export default {
  async fetch(request, env) {
    return handleGithubWebhook(request, env);
  }
};
