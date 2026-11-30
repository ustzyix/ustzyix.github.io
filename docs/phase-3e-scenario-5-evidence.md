# Phase 3E Scenario 5 — Source Lock Negative Workflow Evidence

## Current status: PASS — Source Commit and Tree mismatch rejected in GitHub Actions

## Isolated candidate

- Branch: `phase-3e/scenario-5-source-lock-negative`
- Workflow: `.github/workflows/phase-3e-scenario-5-source-lock-negative.yml`
- Workflow commit: `ccae57201278cd9a2af9f95668255121976e05c0`
- Scope: isolated test workflow and evidence only; no application/runtime source changes.

## Negative cases executed

The workflow ran:

```sh
node --test --test-name-pattern='Phase 3E scenario 5' test/phase-3e-evidence-scenarios.test.mjs
```

The test created a temporary Git repository and media plan, then independently introduced:

1. A Source Commit mismatch: `media-plan source.commit differs from checked-out HEAD`.
2. A Source Tree mismatch: `media-plan source.tree differs from checked-out Git tree`.

The validator returned errors for both mismatches. The test asserts both failure conditions and removes the temporary repository afterward.

## GitHub Actions evidence

- Run ID: `46374165632`
- URL: https://github.com/ustzyix/ustzyix.github.io/actions/runs/46374165632
- Event: `push`
- Branch: `phase-3e/scenario-5-source-lock-negative`
- Head SHA: `ccae57201278cd9a2af9f95668255121976e05c0`
- Job ID: `141697687626`
- Conclusion: `success`
- Test result: 1 passed, 0 failed, 0 skipped

The workflow succeeds only when the negative test confirms both mismatches are rejected.

## Artifact

- Name: `phase-3e-scenario-5-run-46374165632-attempt-1`
- Artifact ID: `15355552775`
- Size: 934 bytes
- SHA-256: `8e33e306329537473fc6893a0f07d18a37597189cd343c1d11e39e6f17382f4a`
- [Artifact](https://github.com/ustzyix/ustzyix.github.io/actions/runs/46374165632/artifacts/15355552775)

## Interpretation and limits

This is a real GitHub Actions Negative Workflow Run executing the Source Commit and Tree mismatch assertions. It proves the validator's fail-closed behavior through CI. It does not yet claim that the complete production Orchestrator workflow was dispatched with a forged/mismatched source input; that would require a separately isolated workflow-level gate test if the scenario's acceptance criteria require testing the full orchestration entry point.

## Safety boundary

- No Orchestrator workflow was dispatched.
- No R2 access or writes.
- No Original R2 mutation.
- No Production deployment.
- No merge to `main`.
- PR #90 and PR #92 remain open and unmerged.
