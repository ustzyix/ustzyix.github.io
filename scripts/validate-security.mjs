#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import { validateCspPolicy } from "./csp-policy.mjs";

const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
const errors = [];
const metaTags = html.match(/<meta\b[^>]*>/gi) || [];
const cspTag = metaTags.find((tag) =>
  /http-equiv\s*=\s*["']content-security-policy["']/i.test(tag)
);

if (!cspTag) {
  errors.push("index.html is missing its Content-Security-Policy meta element.");
} else {
  const contentMatch = cspTag.match(/content\s*=\s*(["'])(.*?)\1/i);
  if (!contentMatch) {
    errors.push("CSP meta element has no quoted content attribute.");
  } else {
    errors.push(...validateCspPolicy(contentMatch[2]));
  }
}

if (errors.length) {
  console.error("Security policy validation: " + errors.length + " error(s).");
  for (const error of errors) console.error("ERROR: " + error);
  process.exitCode = 1;
} else {
  console.log("Security policy validation: passed (strict source allowlist).");
}
