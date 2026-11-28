# Security posture

## Deployment model

This project is a public static site deployed on GitHub Pages. It has no application server, PHP runtime, authenticated API, user account area, or private user data. Security controls must therefore be separated into:

- Repository-controlled application policy (HTML, JavaScript, CSS, asset paths, and CI validation).
- Hosting-controlled HTTP response headers and TLS configuration (GitHub Pages).

Do not claim that repository changes can configure GitHub Pages TLS cipher suites or arbitrary HTTP response headers.

## Content Security Policy

The active policy is delivered through a CSP meta element in `index.html`. The CI validator `scripts/validate-security.mjs` checks for required directives and rejects broad HTTPS source expressions and unsafe script execution allowances.

The policy intentionally allows inline style attributes because the current runtime applies styles dynamically. It does not allow inline scripts or eval in `script-src`.

Important limitation: CSP delivered through a meta element cannot provide every response-header feature. In particular, `frame-ancestors` and report-only deployment are not supported by a meta-delivered policy. Do not treat `frame-src 'self'` as a substitute for `frame-ancestors`: they control opposite directions of framing.

## GitHub Pages boundary

The repository cannot directly set arbitrary response headers or TLS server configuration. The following scanner findings must be evaluated at the hosting/CDN layer:

- HSTS policy and `includeSubDomains`
- `X-Frame-Options`
- `X-Content-Type-Options: nosniff`
- HTTP cache policy
- TLS cipher suites, key exchange, and Forward Secrecy

Do not add fake HTML meta elements for these headers; they will not become HTTP response headers.

## Site-specific decisions

- Public images, videos, CSS, and JavaScript are intentionally cacheable. Do not apply `Cache-Control: no-store` globally to this public archive.
- A wildcard CORS policy on public static assets is not automatically a vulnerability. Reassess if private or credentialed APIs are introduced.
- The site does not run PHP; PHP-specific vulnerability checks are not applicable to this repository's application runtime.
- Preserve exact external origins in CSP. When enabling external media storage or embeds, update the relevant CSP directive and iframe hostname allowlist together.
- Keep generated media validation in the video workflow and security policy validation in Runtime Tests.

## Verification

Run locally:

```sh
node scripts/validate-security.mjs
node --test test/*.test.mjs
node scripts/validate-media.mjs
```

A passing repository validator confirms the authored CSP policy has not regressed. It does not prove that GitHub Pages response headers, TLS configuration, or deployed browser behavior meet every external scanner recommendation. Those require checks against the deployed HTTPS endpoint.
