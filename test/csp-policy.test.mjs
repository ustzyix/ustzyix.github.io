import test from "node:test";
import assert from "node:assert/strict";
import { validateCspPolicy } from "../scripts/csp-policy.mjs";

const API_ORIGIN = "https://ustzyix-github-io.nearzaaaaaa007.workers.dev";
const validPolicy = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' https://fonts.googleapis.com",
  "style-src-attr 'unsafe-inline'",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data: blob: https://*.r2.dev",
  "media-src 'self' blob: https://*.r2.dev",
  "frame-src 'self'",
  "connect-src 'self' " + API_ORIGIN,
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'"
].join("; ");

test("accepts the reviewed site CSP source allowlist", () => {
  assert.deepEqual(validateCspPolicy(validPolicy), []);
});

test("rejects unreviewed wildcard and broad scheme sources", () => {
  for (const source of ["*", "https:", "http:", "https://*.example.org"]) {
    const policy = validPolicy.replace("script-src 'self'", "script-src 'self' " + source);
    assert.ok(validateCspPolicy(policy).some((error) => error.includes("unapproved source")), source);
  }
});

test("allows the exact Worker API origin only in connect-src", () => {
  const unapproved = validPolicy.replace(API_ORIGIN, "https://other.example.workers.dev");
  assert.ok(validateCspPolicy(unapproved).some((error) => error.includes("connect-src")));
  const wrongDirective = validPolicy.replace("connect-src 'self' " + API_ORIGIN, "script-src 'self' " + API_ORIGIN + "; connect-src 'self'");
  assert.ok(validateCspPolicy(wrongDirective).some((error) => error.includes("script-src")));
});

test("allows R2 development origin only for image and media directives", () => {
  assert.deepEqual(validateCspPolicy(validPolicy), []);
  assert.deepEqual(validateCspPolicy(validPolicy, "https://pub-example.r2.dev"), []);
  const unsafe = validPolicy.replace("script-src 'self'", "script-src 'self' https://*.r2.dev");
  assert.ok(validateCspPolicy(unsafe).some((error) => error.includes("script-src")));
});

test("requires an exact CSP source when a custom media hostname is configured", () => {
  assert.ok(validateCspPolicy(validPolicy, "https://media.example.net").some((error) => error.includes("unapproved source")));
  const exact = validPolicy.replaceAll("https://*.r2.dev", "https://media.example.net");
  assert.deepEqual(validateCspPolicy(exact, "https://media.example.net"), []);
});

test("rejects unsafe script execution allowances", () => {
  for (const source of ["'unsafe-inline'", "'unsafe-eval'"]) {
    const policy = validPolicy.replace("script-src 'self'", "script-src 'self' " + source);
    assert.ok(validateCspPolicy(policy).some((error) => error.includes("script-src")), source);
  }
});

test("rejects duplicate directives and duplicate sources", () => {
  assert.ok(validateCspPolicy(validPolicy + "; script-src 'self'").some((error) => error.includes("duplicate directive")));
  assert.ok(validateCspPolicy(validPolicy.replace("script-src 'self'", "script-src 'self' 'self'")).some((error) => error.includes("duplicate source")));
});

test("rejects missing required directives and unreviewed directives", () => {
  const missing = validPolicy.replace("object-src 'none'; ", "");
  assert.ok(validateCspPolicy(missing).some((error) => error.includes("missing required directive")));
  assert.ok(validateCspPolicy(validPolicy + "; trusted-types 'none'").some((error) => error.includes("unreviewed directive")));
});

test("rejects broad inline styles outside the style attribute exception", () => {
  const policy = validPolicy.replace("style-src 'self' https://fonts.googleapis.com", "style-src 'self' 'unsafe-inline'");
  assert.ok(validateCspPolicy(policy).some((error) => error.includes("unapproved source")));
});

test("rejects 'none' combined with other source expressions", () => {
  const policy = validPolicy.replace("object-src 'none'", "object-src 'none' 'self'");
  assert.ok(validateCspPolicy(policy).some((error) => error.includes("'none' must be the only source")));
});
