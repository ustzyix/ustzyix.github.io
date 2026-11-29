import test from "node:test";
import assert from "node:assert/strict";
import { createSessionToken } from "../cms/worker/src/index.mjs";
import worker from "../cms/worker/src/index.mjs";

const origin = "https://ustzyix-content-studio.nearzaaaaaa007.workers.dev";
const secret = "test-session-secret-with-more-than-32-characters";

async function cookie() {
  const token = await createSessionToken({
    iss: "ustzyix-cms",
    aud: "admin",
    sub: 85784562,
    login: "ustzyix",
    exp: Math.floor(Date.now() / 1000) + 600
  }, secret);
  return "__Host-cms_session=" + token;
}

function env() {
  return {
    CMS_WORKER_ORIGIN: origin,
    CMS_SESSION_SECRET: secret,
    CMS_ALLOWED_GITHUB_LOGIN: "ustzyix",
    CMS_ALLOWED_GITHUB_USER_ID: "85784562"
  };
}

test("content publishing API requires an authenticated CMS session", async () => {
  const response = await worker.fetch(
    new Request(origin + "/api/content/publish", {
      method: "POST",
      headers: { Origin: origin, "X-CMS-Request": "1", "Content-Type": "application/json" },
      body: "{}"
    }),
    env()
  );
  assert.equal(response.status, 401);
});

test("content publishing API fails closed until GitHub App credentials are configured", async () => {
  const response = await worker.fetch(
    new Request(origin + "/api/content/publish", {
      method: "POST",
      headers: {
        Cookie: await cookie(),
        Origin: origin,
        "X-CMS-Request": "1",
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ projectId: "archive-01", baseSha: "expected" })
    }),
    env()
  );
  assert.equal(response.status, 503);
  assert.match((await response.json()).error, /GitHub App publishing is not configured/);
});

test("content publishing API rejects cross-origin requests before any GitHub action", async () => {
  const response = await worker.fetch(
    new Request(origin + "/api/content/publish", {
      method: "POST",
      headers: {
        Cookie: await cookie(),
        Origin: "https://attacker.example",
        "X-CMS-Request": "1",
        "Content-Type": "application/json"
      },
      body: "{}"
    }),
    env()
  );
  assert.equal(response.status, 403);
});
