# Phase 3E Scenario 4 — Retry Evidence

## Current status: PASS — generator retry and GitHub Actions failed-job rerun verified

## Isolated candidate

- Branch: `phase-3e/scenario-4-job-retry`
- Base commit: PR #90 test candidate HEAD `7e0d71671f01ed5418b618137218d85f7493d5d8`
- Workflow: `.github/workflows/phase-3e-scenario-4-job-retry.yml`
- Workflow commit: `2d4dcfdba10dec24edd85f1a7d4ae6dc4f87957f`
- Scope: test workflow only; no application/runtime files changed.

## Generator retry test

The workflow runs only this existing test:

```sh
node --test --test-name-pattern='Phase 3E scenario 4' test/phase-3e-evidence-scenarios.test.mjs
```

The test uses an isolated synthetic FFmpeg executable. Its first invocation exits with code 23; the next generator invocation succeeds and creates non-empty Preview and Poster outputs. The test asserts the first generation rejects with the expected FFmpeg exit code and the retry succeeds without corrupting the cache.

Both GitHub Actions attempts recorded this test result:

- Tests: 1
- Passed: 1
- Failed: 0
- Skipped: 0

## Actual GitHub Actions Job retry

- Workflow Run ID: `46373948247`
- URL: https://github.com/ustzyix/ustzyix.github.io/actions/runs/46373948247
- Head SHA: `2d4dcfdba10dec24edd85f1a7d4ae6dc4f87957f`
- Job name: `generator-retry`

| Attempt | Job ID | Result | Evidence |
|---|---:|---|---|
| 1 | `141696988290` | Failed intentionally with exit 23 after the generator test passed | [Attempt 1 logs](https://github.com/ustzyix/ustzyix.github.io/actions/runs/46373948247/attempts/1) |
| 2 | `141697167054` | Success after GitHub Actions Re-run failed jobs | [Attempt 2 logs](https://github.com/ustzyix/ustzyix.github.io/actions/runs/46373948247/attempts/2) |

The rerun was invoked against the same Run ID using GitHub's Re-run failed jobs operation. GitHub reports the same Run ID with `run_attempt=2`; the second job execution completed successfully. The controlled-failure step was skipped on attempt 2 and the recovery confirmation step succeeded.

## Separate attempt artifacts

- Attempt 1: `phase-3e-scenario-4-run-46373948247-attempt-1`
  - Artifact ID: `15355353374`
  - Size: 919 bytes
  - SHA-256: `97cfcdbc2c4ef1fe0eab5cf2bc1ea0451783d482102e9373a4d3575199366789`
  - [Artifact](https://github.com/ustzyix/ustzyix.github.io/actions/runs/46373948247/artifacts/15355353374)
- Attempt 2: `phase-3e-scenario-4-run-46373948247-attempt-2`
  - Artifact ID: `15355895951`
  - Size: 890 bytes
  - SHA-256: `8fc5ece65e2db90b74da110864d37fab661eeab6800b4c8cc42f0bca4ce74c2a`
  - [Artifact](https://github.com/ustzyix/ustzyix.github.io/actions/runs/46373948247/artifacts/15355895951)

The artifacts are separate and include the attempt-specific JSON evidence and generator test log.

## Harness correction retained for audit

An earlier setup run, `46373880439`, failed at artifact upload because GitHub's upload action excludes hidden directories by default. No artifact was produced in that setup run. The workflow was corrected to write evidence under a non-hidden directory before the formal Run `46373948247`. The formal run then produced both artifacts and the successful rerun.

## Safety boundary

- No Orchestrator workflow was dispatched.
- No R2 access or writes were configured in this workflow.
- No Original R2 objects were accessed or mutated.
- No Production deployment.
- No merge to `main`.
- PR #92 remains open and unmerged.
- PR #90 remains open and unmerged.
- This verifies the isolated Generator retry test and a real GitHub Actions failed-job rerun; it does not claim a production media-generation retry or an R2 retry.
