# ustzyix — Visual Archive

A browser-native media archive for image and motion work. The public site is delivered by GitHub Pages; media originals are served from Cloudflare R2; optional telemetry and edge services run on Cloudflare Workers.

- **Live site:** https://ustzyix.github.io/
- **Repository:** https://github.com/ustzyix/ustzyix.github.io
- **Primary hosting:** GitHub Pages
- **Application runtime:** HTML, CSS, native JavaScript ES modules
- **Media origin:** Cloudflare R2 public development endpoint, configured in `data/media-storage.js`
- **Optional edge services:** Cloudflare Worker `ustzyix-github-io`
- **Build/test automation:** GitHub Actions

> The gallery's primary browsing experience is a static-site runtime. The optional telemetry API is a separate Worker service and is not required to render the gallery.

## Current project status

The project contains two active gallery collections: **Archive** and **Motion**. Interactive iframe and audio-playlist renderers exist in the runtime, but no active project currently uses those modes.

### Architecture progress map

The percentages below are engineering estimates based on repository source inspection, CI coverage, and the read-only production checks recorded on 2026-11-29. They are not measured test-coverage percentages, uptime figures, or formal acceptance results. Implementation maturity and production verification are different dimensions; a high implementation score does not imply that a system is fully verified in production.

| System | Estimated completion | Current interpretation |
| --- | ---: | --- |
| Frontend architecture | 94% | Core browser application and navigation are implemented |
| Application runtime | 93% | Loading, rendering, state, cache, and lifecycle are implemented |
| Media pipeline | 93% | Thumbnail and video-preview generation and validation are automated |
| Cloudflare R2 storage | 88% | Public object delivery and integrity checks work; custom domain is pending |
| CI/CD automation | 93% | Main validation and media-generation workflows are in place |
| Open Graph generation | 90% | Generator exists; workflow trigger scope should be reviewed |
| Security architecture | 85% | CSP, API controls, and data minimization are implemented; hosting boundaries remain |
| Cloudflare Worker | 90% | Worker API and deployed code are present; not every live behavior is verified |
| Telemetry platform | 82% | Collector, aggregate schema, rate limiting, and API integration are implemented |
| Diagnostics dashboard | 75% | Dashboard implementation exists; live authenticated API workflow remains unverified |
| Cron and retention | 65% | Daily schedule and retention handler exist; execution log is not confirmed |
| Observability | 30% | Operational evidence and alerting coverage remain incomplete |
| Documentation and governance | 55% | Core docs exist, but some phase/telemetry documents need reconciliation |
| Custom-domain edge delivery | 20% | Proxy code exists; no user-owned hostname is routed through it |

### Machine-readable progress mapping

This object is the single authored progress map used for the README summary. Update it when a review changes a system's estimate, and keep the explanatory table above in sync.

```js
export const PROJECT_PROGRESS = {
  reviewedAt: "2026-11-29",
  scale: "estimated-architecture-completion-percent",
  systems: {
    frontendArchitecture: { percent: 94, status: "implemented" },
    applicationRuntime: { percent: 93, status: "implemented" },
    mediaPipeline: { percent: 93, status: "automated-and-tested" },
    cloudflareR2: { percent: 88, status: "active-public-origin-custom-domain-pending" },
    cicdAutomation: { percent: 93, status: "active" },
    openGraphGeneration: { percent: 90, status: "implemented-trigger-review-pending" },
    securityArchitecture: { percent: 85, status: "implemented-verification-incomplete" },
    cloudflareWorker: { percent: 90, status: "deployed-live-checks-incomplete" },
    telemetryPlatform: { percent: 82, status: "implemented-collection-disabled" },
    diagnosticsDashboard: { percent: 75, status: "implemented-live-api-check-pending" },
    cronRetention: { percent: 65, status: "scheduled-execution-unconfirmed" },
    observability: { percent: 30, status: "incomplete" },
    documentationGovernance: { percent: 55, status: "reconciliation-needed" },
    customDomainEdgeDelivery: { percent: 20, status: "proxy-not-routed" },
  },
};
```

These values are deliberately not averaged into one project-wide percentage. The systems have different scopes and dependencies, and an average would conceal operational blockers.

## Architecture map

```mermaid
flowchart TD
  Visitor[Visitor browser] --> Pages[GitHub Pages]
  Pages --> HTML[index.html]
  HTML --> App[Native ES module runtime]
  App --> Registry[Project registry and data modules]
  App --> Render[Gallery renderers and Lightbox]
  Registry --> Manifest[Generated media manifest]
  Render --> Local[Git-hosted thumbnails and previews]
  Render --> R2[Cloudflare R2 original media]
  Actions[GitHub Actions] --> Thumb[Thumbnail generation]
  Actions --> Preview[Video preview and poster generation]
  Thumb --> Manifest
  Preview --> Local
  Preview --> R2
  App -. optional, currently disabled .-> TelemetryClient[Client telemetry module]
  TelemetryClient --> Worker[Cloudflare Worker API]
  Dashboard[Diagnostics dashboard] -->|Bearer-authenticated summary request| Worker
  Worker --> D1[(Cloudflare D1 aggregates)]
  Worker --> Limiter[Rate Limiting binding]
  Cron[Daily Cron 03:23 UTC] --> Worker
  Worker -. scheduled retention .-> D1
  Proxy[Optional edge proxy] -. requires a user-owned hostname and route .-> Pages
```

The diagram distinguishes the main gallery path from optional telemetry and custom-domain edge delivery. The Worker does not currently proxy the public `ustzyix.github.io` hostname.

## Runtime architecture

The application starts at `index.html`, which loads `assets/js/main.js` as a native ES module. Styles are separated into CSS layers.

| Area | Responsibility |
| --- | --- |
| `assets/js/main.js` | Application bootstrap, project navigation, layout controls, and hash routing |
| `assets/js/state.js` | Shared state, DOM references, and project/view caches |
| `assets/js/loader.js` | Lazy project-module loading, media-entry normalization, and view-cache coordination |
| `assets/js/manifest.js` | Static media-manifest discovery |
| `assets/js/renderers.js` | Gallery cards and interactive/playlist renderer implementations |
| `assets/js/media.js` | Deferred video observation, poster fallback, and asynchronous image-decode LRU cache |
| `assets/js/media-source.mjs` | Supported video formats and local/external media path resolution |
| `assets/js/view-lifecycle.js` | View registration and suspend/resume/destroy lifecycle operations |
| `assets/js/lightbox.js` | Lightbox media transitions, keyboard interaction, focus management, and metadata panel |
| `assets/css/` | Design tokens, base layout, gallery presentation, and lightbox styles |

### Loading and lifecycle

1. The project picker is populated from `data/projects.js`.
2. A selected project's detail module is dynamically imported from `data/`.
3. Media entries are normalized against the generated static manifest in `data/thumbs.js`.
4. Gallery views use generated previews and defer video loading through `IntersectionObserver`.
5. Cached views are suspended when inactive and resumed when restored; evicted views are destroyed so media and event resources can be released.
6. The lightbox upgrades image previews to original sources and loads original video media when opened.

The runtime does not call the GitHub Contents API to discover media. It uses the repository-generated manifest.

## Media pipeline and storage

### Supported media

- **Images:** JPEG, PNG, WebP, GIF, and AVIF.
- **Video sources:** MP4, WebM, MOV, and M4V.
- **Generated video previews:** normalized MP4.
- **Generated video posters:** WebP.

The gallery uses lightweight previews; the lightbox loads the original media.

| Path | Purpose |
| --- | --- |
| `images/` | Original image sources retained in Git |
| `thumbs/` | Generated WebP image thumbnails |
| `videos/` | Generated video metadata and manifest; original videos are stored in R2 |
| `videos/preview/` | Generated lightweight MP4 previews |
| `videos/posters/` | Generated WebP video posters |
| `data/thumbs.js` | Generated thumbnail map and media manifest |
| `data/media-storage.js` | Active media origin configuration |

The configured public R2 development endpoint is an interim, rate-limited delivery origin. It is publicly readable and is not private-media authentication. A user-owned R2 custom domain is not currently configured. Original video sources are restored into temporary GitHub Actions workspaces for processing and are not committed back into the repository.

### Media automation

- **Make Thumbnails** (`.github/workflows/make-thumbs.yml`) generates image thumbnails and refreshes the static manifest.
- **Video Previews** (`.github/workflows/video-preview.yml`) restores source videos from R2 into a temporary runner workspace, generates MP4 previews and WebP posters, validates outputs, and publishes generated artifacts only.
- The storage tooling verifies object size and SHA-256 metadata. Upload is additive; workflows do not delete R2 objects.
- Runtime Tests checks manifest objects for HTTP status, content type, and immutable cache metadata.
- Browser E2E checks Motion preview playback and Lightbox playback/seeking of the original R2 video.

## Cloudflare Worker and telemetry

The Cloudflare Worker `ustzyix-github-io` provides a separate telemetry API and contains an optional GET/HEAD edge-proxy implementation.

### Telemetry API

- Event ingestion: `POST /__telemetry/v1/events`
- Aggregate summary: `GET /__telemetry/v1/summary`
- The browser client and Diagnostics dashboard call the Worker `workers.dev` API origin directly.
- CORS permits the exact site origin `https://ustzyix.github.io` and narrowly scoped methods/headers. CORS is not authentication.
- The summary endpoint requires a Bearer token.
- The Worker stores daily aggregates in D1; raw event payloads are not exposed by the dashboard.
- A Rate Limiting binding is configured.
- The client telemetry module remains **disabled** in `index.html`. Do not enable it until live API behavior, privacy messaging, and operational controls are accepted.

### Production facts and verification boundaries

Read-only checks on 2026-11-29 confirmed that Worker deployment Version 23 was receiving 100% traffic and contained the Phase 4 API/CORS implementation. The D1 binding, Rate Limiting binding, and scheduled Cron expression `23 3 * * *` were also present.

The following are not yet confirmed:

- A real browser CORS preflight and authenticated Summary API round trip.
- A successful Diagnostics dashboard query against the live Worker.
- A Cron retention execution log in the queried Observability time window.
- End-to-end telemetry ingestion into D1.

The inspected D1 aggregate query returned zero rows. No test event was submitted and no retention cleanup was manually triggered during the verification. Absence of a matching log in the queried window is not proof that the scheduled job failed.

### Retention

The Worker scheduled handler invokes the 90-day aggregate-retention routine daily at **03:23 UTC (10:23 Thailand time)**. It logs the cutoff date and deleted-row count. The schedule and handler are configured, but a successful production execution has not yet been evidenced. Do not manually invoke cleanup as a test against production data.

### Optional edge proxy

The Worker proxy accepts only GET and HEAD and uses the fixed GitHub Pages upstream. It adds response security headers and does not forward browser cookies or authorization credentials. It is not currently routed in front of the GitHub-owned `github.io` hostname. Activation requires a domain the project owner controls, DNS configuration, and an explicit Worker Route.

## GitHub Actions and validation

The repository uses GitHub Actions for generated media and continuous validation. The Runtime Tests workflow covers Node.js tests, CSP and workflow validators, edge-proxy validation, browser E2E, media validation, and public R2 object checks.

Use Node.js 22 or later.

```sh
# Runtime utility tests
node --test test/*.test.mjs

# Validate the CSP policy
node scripts/validate-security.mjs

# Validate repository media and generated asset references
node scripts/validate-media.mjs

# Require generated previews and posters to exist
node scripts/validate-media.mjs --strict-generated

# Browser E2E (Playwright test dependency required)
npx playwright test
```

These checks do not replace cross-browser/mobile testing, a full accessibility audit, or live production verification of every Cloudflare API behavior.

## Security model

- The application uses a restrictive CSP meta policy in `index.html`, validated in CI.
- The telemetry API uses exact-origin CORS, schema validation, rate limiting, and Bearer authentication for aggregate summaries.
- Telemetry is privacy-minimized and disabled by default.
- R2 objects on the public development endpoint are publicly readable; the URL is not an access-control mechanism.
- GitHub Pages controls HTTP response headers and TLS configuration. Repository files cannot independently configure arbitrary GitHub Pages response headers, HSTS, or TLS cipher suites.
- The optional Worker proxy can add response headers only when a separately owned hostname is correctly routed through it.

See `docs/security-posture.md`, `docs/cloudflare-r2-storage.md`, and `docs/edge-proxy.md` for implementation details. Those operational documents should be reconciled with the latest Phase 4 deployment evidence before being treated as the current phase record.

## Repository layout

```text
.
├── .github/workflows/
├── assets/
│   ├── css/
│   └── js/
├── data/
├── diagnostics/
├── docs/
├── edge/
├── images/
├── scripts/
├── test/
├── thumbs/
├── videos/
│   ├── posters/
│   └── preview/
├── index.html
├── LICENSE
├── README.md
└── playwright.config.mjs
```

## Local development

No production build step is required. Serve the repository through a local HTTP server because browsers restrict ES module loading from `file://` URLs.

```sh
python3 -m http.server 8080
```

Open http://localhost:8080/.

## Licensing

This repository uses a split license:

- Original application source code, automation, tests, configuration, and documentation are licensed under the **MIT License**, subject to the exclusions in `LICENSE`.
- Photographs, images, videos, audio, thumbnails, posters, and other project creative media—including media delivered from the project's R2 bucket—are **All Rights Reserved**, unless a separate license is stated for a particular item.

The MIT license for the software does not grant permission to reuse the media. Read [LICENSE](LICENSE) before copying or adapting repository content.
