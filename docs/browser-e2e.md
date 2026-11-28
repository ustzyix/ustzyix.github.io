# Browser E2E Smoke Tests

The project uses Playwright Test with Chromium to exercise the static site in a real browser. Playwright is a CI/test-only dependency; it is not imported by the site runtime and does not add a production bundle or browser script.

## Coverage

The smoke suite verifies:

1. The static site serves, the default Archive renders, the first image loads, the CSP meta policy exists, and no page exception or same-origin HTTP error occurs during startup.
2. A media card opens the Lightbox, Escape closes it, and keyboard focus returns to the card that opened it.
3. The project picker filters for Motion, switches the URL hash to `#videos-01`, renders media cards, and closes the picker.
4. The layout control switches from Scatter to Grid and back.\n5. The Motion gallery loads its muted preview from Cloudflare R2, opens the original R2 video in Lightbox, advances playback, and seeks to a different timestamp.

The video playback test requires the configured public R2 origin and its media objects to be reachable from the CI browser. It exercises the browser media pipeline (metadata, decoding, playback, and seeking), not only HTTP HEAD availability. The suite intentionally tests user-visible flows rather than internal module functions. It does not replace unit tests, accessibility audits, security validation, or a full cross-browser matrix.

## Manifest cache-busting

The thumbnail/media generation workflow writes `MEDIA_MANIFEST_VERSION` into `data/thumbs.js` and updates the matching version meta tag and module-preload URL in `index.html`, using the source commit SHA. Runtime imports the manifest through a dynamic URL containing that revision, so the manifest module itself is fetched under a new cache key after media changes. Runtime-generated local image, video, preview, poster, and manifest-discovered audio URLs receive the same revision as a `v` query parameter. This also invalidates media URLs when a file is replaced without changing its filename. Explicit absolute media URLs and data/blob URLs are left unchanged.

The media validator requires the HTML bootstrap, module-preload URL, and generated manifest revision to match. Runtime Tests cover query-string/fragment handling, invalid revisions, versioned module requests in Chromium, and the workflow's version source. The version is a cache key, not a security or integrity signature.

## Parallel project-data loading

At startup, the active project's data import begins first. The prefetch scheduler then starts other project-data imports concurrently, with a maximum of three workers. Requests for the same module share one in-flight promise, and failed imports are evicted so a later project selection or prefetch can retry them. This applies only to small project metadata modules; image and video loading retain their existing lazy-loading behavior.

The E2E suite checks that the Motion data module is requested during initial Archive startup. Unit tests cover concurrent independent imports, duplicate-request deduplication, invalid exports, and retry after a failed import.

## Run locally

Requires Node.js 22+ and Python 3.

```sh
npm install --no-save --package-lock=false --ignore-scripts @playwright/test@1.65.1
npx playwright install chromium
npx playwright test
```

The Playwright config starts a local static server with Python's `http.server` on `127.0.0.1:4173`. The server is started automatically by the test runner.

For CI, the Runtime Tests workflow installs the exact Playwright version and Chromium (including Linux system dependencies) before running the suite. Traces and screenshots are retained on failure by the Playwright runner configuration.

## Maintenance

- Keep the Playwright package version exact and review upgrades as test-toolchain changes.
- Update selectors and expectations only when the product's intended user flow changes.
- If the local server port changes, update both `playwright.config.mjs` and the workflow/docs references.
- Add Firefox/WebKit or mobile device projects only when the extra coverage is justified by runtime and maintenance cost.
