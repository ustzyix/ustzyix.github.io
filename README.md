# ustzyix — Visual Archive

A static, browser-native media archive for image and motion work. The site is built with HTML, CSS, and native JavaScript ES modules, and is published through GitHub Pages.

- **Live site:** https://ustzyix.github.io/
- **Repository:** https://github.com/ustzyix/ustzyix.github.io
- **Runtime:** Browser-native ES modules; no bundler, framework, backend, or runtime API dependency.
- **Deployment:** GitHub Pages.

## What it does

- Presents media collections in scatter and grid layouts.
- Loads project details on demand and keeps recently used views available in an in-memory cache.
- Uses generated WebP thumbnails for image cards and progressively loads original images in the lightbox.
- Defers video preview loading until cards approach the viewport; opens original video sources in the lightbox.
- Generates lightweight MP4 video previews and WebP posters through GitHub Actions.
- Provides a keyboard-accessible lightbox with focus management, navigation, and media information.
- Applies a restrictive Content Security Policy (CSP) and validates the authored policy in CI.
- Includes an optional Cloudflare Worker edge proxy for response security headers on a separately owned custom domain.

The current project registry contains two gallery collections: **Archive** and **Motion**. Interactive iframe and audio playlist renderers are present in the runtime, but there are no active projects of those types in the current registry.

## Runtime architecture

The application starts at `index.html`, which loads `assets/js/main.js` as a native ES module. Styles are separated into four CSS layers.

| Area | Responsibility |
| --- | --- |
| `assets/js/main.js` | Application bootstrap, project navigation, layout controls, and hash routing. |
| `assets/js/state.js` | Shared state, DOM references, and project/view caches. |
| `assets/js/loader.js` | Lazy project-module loading, media-entry normalization, and view-cache coordination. |
| `assets/js/manifest.js` | Static media-manifest discovery. |
| `assets/js/renderers.js` | Gallery cards and the runtime's interactive/playlist renderer implementations. |
| `assets/js/media.js` | Deferred video observation, poster fallback handling, and asynchronous image-decode LRU cache. |
| `assets/js/media-source.mjs` | Supported video formats and local/external media path resolution. |
| `assets/js/view-lifecycle.js` | View registration and suspend/resume/destroy lifecycle operations. |
| `assets/js/overlays.js` | Project-menu overlay behavior. |
| `assets/js/lightbox.js` | Lightbox media transitions, keyboard interaction, focus trapping/restoration, and metadata panel. |
| `assets/css/` | Design tokens, base layout, gallery presentation, and lightbox styles. |

### Loading and lifecycle

1. The project picker is populated from `data/projects.js`.
2. A selected project's detail module is dynamically imported from `data/`.
3. Media entries are normalized against the generated static manifest in `data/thumbs.js`.
4. Gallery views use generated previews and defer video loading through `IntersectionObserver`.
5. Cached views are suspended when inactive and resumed when restored; evicted views are destroyed so their media and event resources can be released.
6. The lightbox upgrades image previews to original sources and loads original video media when opened.

The runtime does not call the GitHub Contents API to discover media. It uses the repository-generated manifest.

## Media pipeline

### Supported source formats

- **Images:** JPEG, PNG, WebP, GIF, and AVIF (including the `.jpg` and `.jpeg` extensions).
- **Video sources:** `.mp4`, `.webm`, `.mov`, and `.m4v`.
- **Generated video previews:** normalized MP4 files.
- **Generated video posters:** WebP files.

The preview is intended for gallery playback; the original source remains the high-quality media opened by the lightbox.

### Generated assets

| Path | Purpose |
| --- | --- |
| `images/` | Original image sources. |
| `thumbs/` | Generated WebP image thumbnails. |
| `videos/` | Generated previews, posters, and their build manifest; original video sources are stored in R2. |
| `videos/preview/` | Generated lightweight MP4 previews. |
| `videos/posters/` | Generated WebP video posters. |
| `data/thumbs.js` | Generated thumbnail map and media manifest. |

The active media origin is configured in `data/media-storage.js` and points to the public R2 development endpoint. Image and video originals resolve from R2; image originals are also retained in Git, while the three original video files are absent from the current Git tree. Generated image thumbnails, video previews, and video posters remain in Git. The `r2.dev` endpoint is an interim, rate-limited delivery origin rather than a production custom domain. See [docs/cloudflare-r2-storage.md](docs/cloudflare-r2-storage.md) for the actual configuration and safe rollback procedure.

## GitHub Actions

Three workflows maintain and validate the project:

- **Make Thumbnails** (`.github/workflows/make-thumbs.yml`): generates image thumbnails, refreshes the static media manifest, and cleans up stale generated thumbnails.
- **Video Previews** (`.github/workflows/video-preview.yml`): processes supported source video formats into MP4 previews and WebP posters, tracks source changes for incremental generation, removes stale outputs, and supports a manual full rebuild.
- **Runtime Tests** (`.github/workflows/runtime-tests.yml`): runs Node.js tests, CSP/workflow/edge validators, Chromium browser E2E tests, repository media validation, and public R2 object verification.

The thumbnail and video workflows use separate concurrency groups. Their publishers stage only their own generated paths and retry/rebase when another generated-asset commit reaches `main` first. The video workflow restores original sources from R2 into its temporary runner workspace and publishes only previews, posters, and its generation manifest.

## Repository layout

```text
.
├── .github/workflows/
│   ├── make-thumbs.yml
│   ├── runtime-tests.yml
│   └── video-preview.yml
├── assets/
│   ├── css/
│   │   ├── tokens.css
│   │   ├── base.css
│   │   ├── gallery.css
│   │   └── lightbox.css
│   └── js/
│       ├── lightbox.js
│       ├── loader.js
│       ├── main.js
│       ├── manifest.js
│       ├── media-manifest.mjs
│       ├── media-source.mjs
│       ├── media.js
│       ├── module-loader.mjs
│       ├── overlays.js
│       ├── renderers.js
│       ├── state.js
│       ├── url-utils.mjs
│       └── view-lifecycle.js
├── data/
│   ├── archive-01.js
│   ├── media-storage.js
│   ├── projects.js
│   ├── thumbs.js
│   └── videos-01.js
├── docs/
│   ├── browser-e2e.md
│   ├── cloudflare-r2-storage.md
│   ├── edge-proxy.md
│   ├── media-storage.md
│   ├── repository-governance.md
│   └── security-posture.md
├── edge/
│   ├── proxy.mjs
│   ├── worker.mjs
│   └── wrangler.toml
├── images/
├── scripts/
│   ├── artifact-manifest.mjs
│   ├── csp-policy.mjs
│   ├── media-remote-check.mjs
│   ├── r2-storage.mjs
│   ├── validate-edge-proxy.mjs
│   ├── validate-media.mjs
│   ├── validate-security.mjs
│   ├── validate-workflow-pins.mjs
│   └── workflow-governance.mjs
├── test/
│   ├── e2e/smoke.spec.mjs
│   ├── artifact-manifest.test.mjs
│   ├── csp-policy.test.mjs
│   ├── edge-proxy.test.mjs
│   ├── manifest-cache.test.mjs
│   ├── media-remote-check.test.mjs
│   ├── media-source.test.mjs
│   ├── module-loader.test.mjs
│   ├── r2-storage.test.mjs
│   ├── url-utils.test.mjs
│   └── workflow-governance.test.mjs
├── thumbs/
├── videos/
│   ├── .preview-manifest.json
│   ├── posters/
│   └── preview/
├── index.html
├── LICENSE
├── playwright.config.mjs
├── README.md
└── requirements-media.txt
```

## Local development

No dependency installation or build step is required. Because browsers restrict ES module loading from `file://` URLs, serve the repository through a local HTTP server.

With Python 3:

```bash
python3 -m http.server 8080
```

Then open http://localhost:8080/.

## Validation

Unit tests use Node.js built-in `node:test`; browser E2E tests use Playwright Test as a CI/test-only dependency. Neither tool is part of the production runtime. Use Node.js 22 or later.

Run the current checks from the repository root:

```bash
# Runtime utility tests
node --test test/*.test.mjs

# Validate the CSP policy authored in index.html
node scripts/validate-security.mjs

# Validate repository media and generated asset references
node scripts/validate-media.mjs
```

The media validator treats missing generated video outputs as warnings by default. To require every expected generated preview and poster to exist, use strict mode after the video-preview workflow has completed:

```bash
node scripts/validate-media.mjs --strict-generated
```

The automated suite includes 64 Node.js tests and six Chromium E2E tests. Browser coverage includes the Archive gallery, project switching, Lightbox focus behavior, layout controls, and real playback of a Motion preview and its original R2 video, including seeking. Public R2 validation checks every manifest object for HTTP 200, expected Content-Type, and immutable cache metadata. These checks do not replace cross-browser/mobile testing, an accessibility audit, or a deployed-host CORS/header scan. See [docs/browser-e2e.md](docs/browser-e2e.md) for the browser suite.

## Security model and hosting limitations

The site uses a CSP meta policy in `index.html`, with a CI regression check. The policy allows the current same-origin application resources and explicitly required Google Fonts origins. Inline style attributes remain allowed for runtime-applied styles; inline scripts and `eval` are not allowed by `script-src`.

GitHub Pages controls HTTP response headers and TLS configuration. Repository files cannot directly configure response headers such as HSTS, `X-Frame-Options`, or `X-Content-Type-Options`, nor can they change TLS cipher suites. A CSP meta element also cannot provide every response-header feature, including `frame-ancestors`. See [docs/security-posture.md](docs/security-posture.md) for the boundary between repository and hosting controls.

## Optional Edge Proxy

The repository includes an optional Cloudflare Worker in `edge/` that proxies a separately owned hostname to the fixed GitHub Pages origin and adds HTTP response security headers. It does not change the current `ustzyix.github.io` deployment and cannot be activated on the GitHub-owned `github.io` hostname directly. A domain you control and Cloudflare DNS/Worker configuration are required. See [docs/edge-proxy.md](docs/edge-proxy.md) for deployment, DNS, verification, and rollback steps.

## Licensing

The repository uses a split license:

- Original application source code and documentation are licensed under the **MIT License**.
- Photographs, videos, audio, thumbnails, posters, and other creative media are **All Rights Reserved**, unless a separate license is stated for a particular item.

The MIT license for the software does not grant permission to reuse the media. Read [LICENSE](LICENSE) before copying or adapting any repository content.
