/* Strict allowlist validation for the site's meta-delivered CSP. */
const WORKER_API_ORIGIN = "https://ustzyix-github-io.nearzaaaaaa007.workers.dev";
const BASE_ALLOWED_DIRECTIVES = Object.freeze({
  "default-src": ["'self'"],
  "script-src": ["'self'"],
  "style-src": ["'self'", "https://fonts.googleapis.com"],
  "style-src-attr": ["'unsafe-inline'"],
  "font-src": ["'self'", "https://fonts.gstatic.com"],
  "img-src": ["'self'", "data:", "blob:", "https://*.r2.dev"],
  "media-src": ["'self'", "blob:", "https://*.r2.dev"],
  "frame-src": ["'self'"],
  "connect-src": ["'self'", WORKER_API_ORIGIN],
  "object-src": ["'none'"],
  "base-uri": ["'self'"],
  "form-action": ["'self'"]
});

export function validateCspPolicy(policy, mediaOrigin = "") {
  const allowedDirectives = Object.fromEntries(
    Object.entries(BASE_ALLOWED_DIRECTIVES).map(([name, values]) => [name, [...values]])
  );

  if (mediaOrigin) {
    let mediaSource;
    try {
      const parsed = new URL(mediaOrigin);
      if (parsed.protocol !== "https:" || parsed.username || parsed.password) {
        throw new TypeError("Media origin must be an HTTPS origin.");
      }
      mediaSource = parsed.hostname.endsWith(".r2.dev")
        ? "https://*.r2.dev"
        : parsed.origin;
    } catch {
      return ["Configured media origin must be a valid HTTPS origin."];
    }
    allowedDirectives["img-src"] = ["'self'", "data:", "blob:", mediaSource];
    allowedDirectives["media-src"] = ["'self'", "blob:", mediaSource];
  }

  const errors = [];
  if (typeof policy !== "string" || !policy.trim()) {
    return ["CSP policy is empty."];
  }

  const directives = new Map();
  for (const rawDirective of policy.split(";")) {
    const tokens = rawDirective.trim().split(/\s+/).filter(Boolean);
    if (!tokens.length) continue;
    const name = tokens.shift().toLowerCase();

    if (directives.has(name)) {
      errors.push("CSP contains duplicate directive: " + name);
      continue;
    }
    directives.set(name, tokens);
  }

  for (const name of Object.keys(allowedDirectives)) {
    if (!directives.has(name)) {
      errors.push("CSP is missing required directive: " + name);
    }
  }

  for (const [name, values] of directives) {
    const allowed = allowedDirectives[name];
    if (!allowed) {
      errors.push("CSP contains an unreviewed directive: " + name);
      continue;
    }
    if (!values.length) {
      errors.push("CSP directive " + name + " has no source expression.");
      continue;
    }
    const seen = new Set();
    for (const value of values) {
      if (seen.has(value)) {
        errors.push("CSP directive " + name + " contains duplicate source: " + value);
        continue;
      }
      seen.add(value);
      if (!allowed.includes(value)) {
        errors.push("CSP directive " + name + " contains unapproved source: " + value);
      }
    }
    if (values.includes("'none'") && values.length !== 1) {
      errors.push("CSP 'none' must be the only source in directive " + name + ".");
    }
  }

  return errors;
}
