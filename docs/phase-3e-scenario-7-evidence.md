# Phase 3E Scenario 7 — Missing Poster Evidence

## Current status: PASS — isolated Git Poster Publishing Gate negative test

## Isolated candidate

- Branch: `phase-3e/scenario-7-missing-poster`
- Workflow: `.github/workflows/phase-3e-scenario-7-missing-poster.yml`
- Workflow commit: `9960b5d8aede38c5c061f94750509efc4c3b2cdd`
- Scope: dedicated test workflow and evidence only; no application/runtime source changes.

## GitHub Actions execution

- Run ID: `46378053403`
- URL: https://github.com/ustzyix/ustzyix.github.io/actions/runs/46378053403
- Event: `push`
- Branch: `phase-3e/scenario-7-missing-poster`
- Head SHA: `9960b5d8aede38c5c061f94750509efc4c3b2cdd`
- Job ID: `141710199418`
- Conclusion: `success`
- Test result: 1 passed, 0 failed, 0 skipped

The workflow ran:

```sh
node --test --test-name-pattern='Phase 3E scenario 7' test/phase-3e-evidence-scenarios.test.mjs
```

## Negative test behavior

The test constructs a temporary isolated filesystem with a Media Plan and generated output metadata that reference:

`videos/posters/missing.webp`

The file is deliberately absent from that temporary root. The real `verifyGitPosters` implementation is invoked and must reject with an error containing the exact missing path. The temporary directory is removed in a `finally` block.

This verifies that the Git Poster Publishing Gate fails closed when the referenced Poster is missing. It does not delete or modify any committed Poster in the repository.

## Artifact

- Name: `phase-3e-scenario-7-run-46378053403-attempt-1`
- Artifact ID: `15358035067`
- Size: 923 bytes
- SHA-256: `0fa67950ec98947d31077e8082cb847130e59479adde1e7cbc38146acfbf5eac`
- [Artifact](https://github.com/ustzyix/ustzyix.github.io/actions/runs/46378053403/artifacts/15358035067)

## Limits

This is a real GitHub Actions run executing the production Git Poster verification function against an isolated temporary filesystem. It proves fail-closed behavior for a missing Poster path. It does not prove a live Git repository candidate branch with a removed Poster was passed through the complete Orchestrator workflow; no repository Poster was removed for this test.

## Safety boundary

- No Git Poster in the repository deleted or modified.
- No R2 access or writes.
- No Original R2 object accessed or mutated.
- No Production deployment.
- No merge to `main`.
- PR #90, #91, and #92 remain untouched and unmerged.
