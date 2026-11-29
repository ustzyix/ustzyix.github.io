import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  createSessionToken,
  verifySessionToken,
  isAllowedLogin,
  isAllowedGithubUser
} from "../cms/worker/src/index.mjs";

const workerSource = await readFile(new URL("../cms/worker/src/index.mjs", import.meta.url), "utf8");
const config = await readFile(new URL("../cms/worker/wrangler.toml", import.meta.url), "utf8");

const secret = "test-session-secret-with-more-than-32-characters";
const now = 1_800_000_000;

test("session tokens are signed, scoped to Content Studio, and expire", async () => {
  const token = await createSessionToken({
    iss: "ustzyix-cms",
    aud: "admin",
    sub: 85784562,
    login: "authorized-user",
    iat: now,
    exp: now + 600
  }, secret);

  const verified = await verifySessionToken(token, secret, now);
  assert.equal(verified.login, "authorized-user");
  assert.equal(verified.sub, 85784562);
  assert.equal(await verifySessionToken(token, secret, now + 601), null);
});

test("session verification rejects tampering and a different signing secret", async () => {
  const token = await createSessionToken({
    iss: "ustzyix-cms",
    aud: "admin",
    sub: 1,
    login: "authorized-user",
    exp: now + 600
  }, secret);
  const [payload, signature] = token.split(".");
  const tampered = payload.slice(0, -1) + (payload.endsWith("a") ? "b" : "a") + "." + signature;
  assert.equal(await verifySessionToken(tampered, secret, now), null);
  assert.equal(await verifySessionToken(token, secret + "-wrong", now), null);
});

test("single-account allowlist matching is case-insensitive and rejects other accounts", () => {
  assert.equal(isAllowedLogin("Authorized-User", "authorized-user"), true);
  assert.equal(isAllowedLogin("other-user", "authorized-user"), false);
  assert.equal(isAllowedLogin("authorized-user", ""), false);
  assert.equal(isAllowedLogin("", "authorized-user"), false);
  assert.equal(isAllowedGithubUser({ id: 42, login: "Authorized-User" }, "authorized-user", "42"), true);
  assert.equal(isAllowedGithubUser({ id: 43, login: "authorized-user" }, "authorized-user", "42"), false);
  assert.equal(isAllowedGithubUser({ id: 42, login: "other-user" }, "authorized-user", "42"), false);
});

test("Worker protects dashboard assets and exposes no mutation or upload routes", () => {
  assert.match(workerSource, /readSession\(request, env\)/);
  assert.match(workerSource, /isAllowedGithubUser\(profile, env\.CMS_ALLOWED_GITHUB_LOGIN, env\.CMS_ALLOWED_GITHUB_USER_ID\)/);
  assert.match(workerSource, /String\(session\.sub\) !== String\(env\.CMS_ALLOWED_GITHUB_USER_ID\)/);
  assert.match(workerSource, /env\.ASSETS\.fetch\(assetRequest\)/);
  assert.match(workerSource, /code_challenge_method", "S256"/);
  assert.match(workerSource, /code_verifier: parts\[2\]/);
  assert.match(workerSource, /\/auth\/callback/);
  assert.match(workerSource, /\/auth\/logout/);
  assert.doesNotMatch(workerSource, /\/api\/upload|\/api\/delete|\/api\/publish|TELEMETRY_DB|R2_BUCKET/);
  assert.match(config, /run_worker_first = true/);
  assert.match(config, /CMS_WORKER_ORIGIN/);
  assert.match(config, /CMS_SITE_ORIGIN/);
});
