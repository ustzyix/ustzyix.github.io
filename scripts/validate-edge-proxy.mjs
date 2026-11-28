#!/usr/bin/env node
import { readFile } from "node:fs/promises";

const worker = await readFile(new URL("../edge/worker.mjs", import.meta.url), "utf8");
const proxy = await readFile(new URL("../edge/proxy.mjs", import.meta.url), "utf8");
const config = await readFile(new URL("../edge/wrangler.toml", import.meta.url), "utf8");
const docs = await readFile(new URL("../docs/edge-proxy.md", import.meta.url), "utf8");
const errors = [];

if (!worker.includes('from "./proxy.mjs"') || !worker.includes("handleEdgeRequest")) {
  errors.push("Worker entrypoint must delegate to the tested edge proxy handler.");
}
if (!proxy.includes('const ALLOWED_ORIGIN_HOST = "ustzyix.github.io"')) {
  errors.push("Edge proxy must keep the upstream hostname fixed to ustzyix.github.io.");
}
if (!proxy.includes('request.method !== "GET" && request.method !== "HEAD"')) {
  errors.push("Edge proxy must restrict upstream requests to GET and HEAD.");
}
for (const header of [
  "Content-Security-Policy",
  "X-Frame-Options",
  "X-Content-Type-Options",
  "Referrer-Policy",
  "Permissions-Policy",
  "Strict-Transport-Security"
]) {
  if (!proxy.includes(header)) errors.push(`Edge proxy is missing the ${header} response policy.`);
}
if (!config.includes('ORIGIN_URL = "https://ustzyix.github.io"')) {
  errors.push("Wrangler configuration must use the fixed HTTPS GitHub Pages origin.");
}
if (!config.includes("[previews]") || !config.includes('[previews.vars]') ||
    !config.includes('ORIGIN_URL = "https://ustzyix.github.io"')) {
  errors.push("Wrangler Previews must define their own fixed HTTPS origin variable.");
}
if (!docs.includes("npx wrangler deploy") || !docs.includes("npx wrangler preview")) {
  errors.push("Edge proxy documentation must distinguish production deploy and branch Preview commands.");
}
if (!docs.includes("domain that you control") || !docs.includes("Rollback")) {
  errors.push("Edge proxy setup documentation must explain the custom-domain prerequisite and rollback.");
}

if (errors.length) {
  console.error(`Edge proxy validation: ${errors.length} error(s).`);
  for (const error of errors) console.error("ERROR: " + error);
  process.exitCode = 1;
} else {
  console.log("Edge proxy validation: passed (fixed origin, safe methods, security headers, and setup/rollback documentation).");
}
