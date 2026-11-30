# Phase 3E Scenario 8 — Runtime Missing Preview Evidence

## Status: PASS — Playwright Chromium runtime negative test

## Isolated candidate

- Branch: `phase-3e/scenario-8-runtime-negative-rerun`
- Workflow: `.github/workflows/phase-3e-scenario-8-runtime-negative-rerun.yml`
- Workflow/test candidate commit: `0975e963061d99e20661622be9d90a1750292842`
- Runtime application files were not changed.
- The test runs the existing Gallery runtime from this isolated checkout.

## GitHub Actions evidence

- Run ID: `46378678256`
- URL: https://github.com/ustzyix/ustzyix.github.io/actions/runs/46378678256
- Event: `push`
- Branch: `phase-3e/scenario-8-runtime-negative-rerun`
- Head SHA: `0975e963061d99e20661622be9d90a1750292842`
- Job ID: `141712254211`
- Conclusion: `success`
- Playwright: 1 passed, 0 failed
- Browser: Chromium

## Runtime test and observed behavior

The test opens the actual Gallery route `/#videos-01` and exercises the first Motion card (Velvet / `008.END_1.mp4`).

All requests to the configured public media origin are intercepted by Playwright; no live R2 object is fetched.

1. The Gallery requests Preview path `/videos/preview/008.END_1.preview.mp4`.
2. The test route returns a synthetic HTTP 404 for that Preview.
3. Runtime reaches the card error state `data-video-error="preview"`.
4. The video element reaches `data-failed="true"`.
5. The test asserts that the Original path `/videos/008.END_1.mp4` was never requested.
6. The test confirms the media element's `data-src` remains the Preview URL.

The runtime's optional retry without CORS may repeat the same Preview request. This does not change the source to Original. The test checks the complete captured request list and asserts `originalRequests` is empty.

## Evidence artifact

- Artifact name: `phase-3e-scenario-8-rerun-46378678256-attempt-1`
- Artifact ID: `15357397115`
- Size: 202,118 bytes
- SHA-256: `e631749347daa34c9fa6b8d75c1952c8d09466fe2ae1599d8c8d5a800dafe285`
- [Download browser evidence artifact](https://github.com/ustzyix/ustzyix.github.io/actions/runs/46378678256/artifacts/15357397115)

The artifact contains the Playwright log, run metadata, network capture JSON, screenshot, and Playwright trace ZIP.

## Initial harness correction

An initial run (`46378427830`) stopped before browser assertions because the Playwright config had already started tracing and the test attempted to start tracing a second time. This was a test-harness configuration conflict, not a runtime assertion failure. The spec disabled automatic tracing for this test, then explicitly captured its own trace. The corrected run above completed successfully.

## Scope and limits

- Preview 404 is synthetic and injected by Playwright; this does not assert that the live Preview object is currently missing.
- All requests to the public media origin are intercepted; no live R2 read or write occurs.
- No Original object is requested or mutated.
- No Production deployment.
- No merge to `main`.
- No application/runtime source changes.

## Conclusion

Scenario #8 proves at browser runtime that when the Gallery Preview request fails, the card enters the Preview error state and the browser does not request the Original media URL as a fallback.
