# Browser E2E Smoke Tests

The project uses Playwright Test with Chromium to exercise the static site in a real browser. Playwright is a CI/test-only dependency; it is not imported by the site runtime and does not add a production bundle or browser script.

## Coverage

The smoke suite verifies:

1. The static site serves, the default Archive renders, the first image loads, the CSP meta policy exists, and no page exception or same-origin HTTP error occurs during startup.
2. A media card opens the Lightbox, Escape closes it, and keyboard focus returns to the card that opened it.
3. The project picker filters for Motion, switches the URL hash to `#videos-01`, renders media cards, and closes the picker.
4. The layout control switches from Scatter to Grid and back.

The suite intentionally tests user-visible flows rather than internal module functions. It does not replace unit tests, accessibility audits, security validation, or a full cross-browser matrix.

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
