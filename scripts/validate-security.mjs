#!/usr/bin/env node
import { readFile } from "node:fs/promises";

const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
const errors = [];

const metaTags = html.match(/<meta\\b[^>]*>/gi) || [];
const cspTag = metaTags.find((tag) =>
  /http-equiv\\s*=\\s*["']content-security-policy["']/i.test(tag)
);

if (!cspTag) {
  errors.push("index.html is missing its Content-Security-Policy meta element.");
} else {
  const contentMatch = cspTag.match(/content\\s*=\\s*(["'])(.*?)\\1/i);
  if (!contentMatch) {
    errors.push("CSP meta element has no quoted content attribute.");
  } else {
    const directives = new Map();
    for (const rawDirective of contentMatch[2].split(";")) {
      const tokens = rawDirective.trim().split(/\\s+/).filter(Boolean);
      if (!tokens.length) continue;
      const name = tokens.shift().toLowerCase();
      if (directives.has(name)) {
        errors.push("CSP contains duplicate directive: " + name);
        continue;
      }
      directives.set(name, new Set(tokens));
    }

    const required = {
      "default-src": ["'self'"],
      "script-src": ["'self'"],
      "style-src": ["'self'", "https://fonts.googleapis.com"],
      "font-src": ["'self'", "https://fonts.gstatic.com"],
      "img-src": ["'self'", "data:", "blob:"],
      "media-src": ["'self'", "blob:"],
      "frame-src": ["'self'"],
      "connect-src": ["'self'"],
      "object-src": ["'none'"],
      "base-uri": ["'self'"],
      "form-action": ["'self'"]
    };

    for (const [name, values] of Object.entries(required)) {
      const actual = directives.get(name);
      if (!actual) {
        errors.push("CSP is missing required directive: " + name);
        continue;
      }
      for (const value of values) {
        if (!actual.has(value)) {
          errors.push("CSP directive " + name + " must include " + value);
        }
      }
    }

    const scriptSrc = directives.get("script-src");
    if (scriptSrc?.has("'unsafe-inline'") || scriptSrc?.has("'unsafe-eval'")) {
      errors.push("script-src must not allow unsafe-inline or unsafe-eval.");
    }

    for (const name of ["script-src", "style-src", "font-src", "img-src", "media-src", "frame-src", "connect-src"]) {
      const values = directives.get(name);
      if (values && values.has("https:")) {
        errors.push("CSP directive " + name + " must use explicit origins, not the broad https: source.");
      }
    }
  }
}

if (errors.length) {
  console.error("Security policy validation: " + errors.length + " error(s).");
  for (const error of errors) console.error("ERROR: " + error);
  process.exitCode = 1;
} else {
  console.log("Security policy validation: passed.");
}
