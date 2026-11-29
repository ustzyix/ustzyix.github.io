# Security posture

## Deployment model

The primary website is a public static site deployed on GitHub Pages. Its gallery runtime has no application server, PHP runtime, user account area, or private user data. The project also operates a **separate optional Cloudflare Worker API** for telemetry. That Worker exposes an aggregate-summary endpoint protected by Bearer authentication; it does not make the GitHub Pages site itself a dynamic application or route the public website through Cloudflare.

Security controls must be separated into:

- Repository-controlled application policy (HTML, JavaScript, CSS, asset paths, and CI validation).
- Worker-controlled API behavior and response policy.
- Hosting-controlled HTTP response headers and TLS configuration (GitHub Pages).

Do not claim that repository changes can configure GitHub Pages TLS cipher suites or arbitrary HTTP response headers.

## Phase 4 Worker deployment record

PR #38 merged the secured Worker API integration into `main` with merge commit `8e4b5f97246daa3827c2f75b992cad63f4b27c34`.

A read-only Cloudflare inspection after the merge found Worker `ustzyix-github-io` Version 23 receiving 100% traffic:

- Deployment ID: `c707ffe1-07fc-4405-92c9-73e140b9c1b4`
- Version ID: `8f970f29-5f32-492b-bb72-7865b4594fea`
- Created: `2026-11-29T05:18:43Z`

The deployed source was inspected and contained the Phase 4 API routes and exact-origin CORS implementation. The deployment appeared shortly after PR #38 was merged, but its trigger was not established by this audit; the assistant did not deploy it.

The live Worker settings inspection confirmed `ORIGIN_URL`, `TELEMETRY_DB`, `RATE_LIMITER`, and the presence of the `TELEMETRY_ADMIN_TOKEN` secret binding. Secret values are not recorded.

## Content Security Policy

The active site policy is delivered through a CSP meta element in `index.html`. The CI validator `scripts/validate-security.mjs` checks required directives and rejects broad HTTPS source expressions and unsafe script execution allowances.

The policy intentionally allows inline style attributes because the current runtime applies styles dynamically. It does not allow inline scripts or eval in `script-src`.

Important limitation: CSP delivered through a meta element cannot provide every response-header feature. In particular, `frame-ancestors` and report-only deployment are not supported by a meta-delivered policy. Do not treat `frame-src 'self'` as a substitute for `frame-ancestors`: they control opposite directions of framing.

## Telemetry API security

The Worker exposes:

- `POST /__telemetry/v1/events` for validated event ingestion.
- `GET /__telemetry/v1/summary` for aggregate summary data.

The Phase 4 implementation uses:

- Exact-origin CORS for `https://ustzyix.github.io`.
- Narrow preflight method/header allowlists.
- No credentialed CORS.
- Bearer authentication for the aggregate Summary API.
- D1 daily aggregates rather than raw event payload storage.
- A Rate Limiting binding.
- A client module that remains disabled by default.

CORS is not authentication. Exact-origin CORS constrains browser access but does not prevent non-browser clients from making requests. The Summary API's Bearer token is a separate access control. Never expose the token in source control, URLs, client-side code, or screenshots.

Source and deployed-version inspection confirm the implementation. Real browser preflight requests and live authenticated/unauthenticated Summary API round trips remain unverified. The Diagnostics dashboard's end-to-end API request also remains pending. See [docs/client-telemetry.md](client-telemetry.md) for the detailed evidence matrix.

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

A passing repository validator confirms the authored CSP policy has not regressed. It does not prove that GitHub Pages response headers, TLS configuration, live Worker API behavior, or deployed browser behavior meet every external scanner recommendation. Those require checks against the deployed HTTPS endpoints.

## CI supply-chain integrity

The media workflows apply the following controls before generated files can be committed:

- Third-party GitHub Actions are pinned to full commit SHAs and checked by `scripts/validate-workflow-pins.mjs`.
- The thumbnail job installs only the CPython 3.12 / Linux x86-64 Pillow 13.0.0 wheel recorded in `requirements-media.txt`. pip uses `--require-hashes`, `--only-binary=:all:`, and `--no-deps`; this rejects an unexpected wheel digest, source-build fallback, or implicit dependency installation.
- Media jobs use the `ubuntu-24.04` runner image family. Their Python/pip/Node inventory (thumbnail job) and FFmpeg/ffprobe/runtime versions (video job) are recorded alongside each generated artifact.
- Each processing job creates a SHA-256 manifest covering every file handed to the publishing job. A separate, minimal attestation job downloads only that artifact and signs its manifest with a GitHub artifact attestation; the media-processing job never receives OIDC token or attestation-write permissions. The publishing job verifies the attestation against this repository, the exact workflow identity, and the source ref, then independently recomputes every file hash before running the media validator or committing anything.
- Processing jobs retain read-only repository access. Attestation permissions are limited to the dedicated attestation job; repository write access remains isolated to the publishing job.

### Remaining toolchain considerations

The Pillow wheel is hash-pinned and has no dependencies installed by pip in this job. The project does not have a Node package manifest or third-party Node runtime dependencies. The Ubuntu runner image family is fixed, but GitHub-hosted runner images receive maintenance updates; the exact Python patch release, Node 22 patch release, and Ubuntu apt repository package versions (including FFmpeg) can therefore change. These versions are recorded for auditability, not cryptographically frozen. A future reproducibility requirement would need an immutable runner/container image and a separately maintained, security-updated FFmpeg package lock.

Artifact attestations establish which repository workflow produced the manifest and bind it to its digest; they do not prove that the generated media is benign or correct. The independent media validator remains necessary. PyPI wheel hashes similarly establish byte identity, not that Pillow itself is vulnerability-free.

The Pillow 13.0.0 PyPI release metadata reports Trusted Publishing and provenance metadata for its release files. The workflow's enforcement mechanism is the exact wheel SHA-256 lock; it does not independently verify PyPI's in-toto/Sigstore attestation during each run. Treat those as complementary controls, not interchangeable guarantees.

## Runtime input and CSP validation

- `scripts/csp-policy.mjs` maintains an exact source allowlist for every directive in the meta-delivered CSP. It rejects wildcard sources, broad scheme sources, unreviewed origins/directives, duplicate directives, and unsafe script execution sources. The only inline exception is `style-src-attr 'unsafe-inline'`, retained for current runtime style attributes.
- The policy validator deliberately does not claim to enforce response-header-only controls such as `frame-ancestors`; those remain a hosting-layer concern.
- Project hash fragments are decoded through the shared `safeDecode` helper. Malformed percent-encoding is preserved as an unmatched identifier rather than throwing during application startup or a hash-change event.
- Runtime HTML templates continue to escape text and attribute values before assigning `innerHTML`; iframe sources are parsed as URLs and restricted to same-origin HTTP(S) or explicitly allowlisted HTTPS hosts. The external iframe host allowlist remains empty.
- Node tests cover CSP allowlist regressions and malformed hash decoding. These tests validate code contracts; they do not replace browser-based testing or a deployed response-header scan.

## Optional edge response-header layer

An optional Cloudflare Worker implementation is maintained in `edge/`. It is not active on the current GitHub Pages hostname. The Worker uses a fixed `https://ustzyix.github.io` upstream, accepts only GET/HEAD, forwards byte-range and cache-validation request headers, and does not forward cookies or authorization. It adds a response CSP with `frame-ancestors 'none'`, framing/content-type protections, a referrer policy, a restrictive permissions policy, and one-year HSTS on HTTPS requests.

The Worker can only front a hostname controlled by the repository owner and routed through Cloudflare. It does not configure GitHub's `github.io` DNS, and committing Worker code does not deploy or activate it. Follow [docs/edge-proxy.md](edge-proxy.md) for the custom-domain prerequisite, staged deployment, verification, and rollback. HSTS `includeSubDomains` and preload remain intentionally disabled pending a domain-wide review.
