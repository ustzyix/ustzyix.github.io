# Phase 3E Scenario 6 — Missing Preview Evidence

## Current status: PASS — isolated Publishing Gate negative test

## Isolated candidate

- Branch: `phase-3e/scenario-6-missing-preview`
- Workflow: `.github/workflows/phase-3e-scenario-6-missing-preview.yml`
- Workflow commit: `c499b50834dc0f7ad4b00736d176620326d0ad12`
- Scope: dedicated test workflow and evidence only; no application/runtime source changes.

## GitHub Actions execution

- Run ID: `46377910488`
- URL: https://github.com/ustzyix/ustzyix.github.io/actions/runs/46377910488
- Event: `push`
- Head SHA: `c499b50834dc0f7ad4b00736d176620326d0ad12`
- Job ID: `141709734154`
- Conclusion: `success`
- Test result: 1 passed, 0 failed, 0 skipped

The workflow ran:

```sh
node --test --test-name-pattern='Phase 3E scenario 6' test/phase-3e-evidence-scenarios.test.mjs
```

## Negative test behavior

The test supplies an isolated in-memory read-only HeadObject runner:

1. Original key `videos/clip.mp4` returns valid content length, video/mp4 content type, and the expected locked SHA-256.
2. Preview key `videos/preview/clip.preview.mp4` returns a simulated 404 Not Found.
3. Publishing Gate rejects the operation and identifies `role=Preview` and the exact Preview key.
4. The assertion verifies that the failure does not identify Original as missing.
5. The runner call sequence is asserted as Original first, Preview second.

This verifies fail-closed handling and diagnostic classification when the Preview is absent while the Original remains present.

## Artifact

- Name: `phase-3e-scenario-6-run-46377910488-attempt-1`
- Artifact ID: `15357013080`
- Size: 1,016 bytes
- SHA-256: `fbe251b8fc2fb95491f6d6edaff6ea0c0e15ead078b2f7392a4f066d1fbba26f`
- [Artifact](https://github.com/ustzyix/ustzyix.github.io/actions/runs/46377910488/artifacts/15357013080)

## Limits

This is a real GitHub Actions run of the Publishing Gate negative test, but the R2 response is simulated by an in-memory runner. It does not prove that a live R2 Preview object is currently missing, nor does it issue any live R2 request. A live isolated object test would require a separately authorized disposable R2 object/bucket and explicit cleanup scope; this scenario does not need such a mutation to prove the gate's fail-closed logic.

## Safety boundary

- No live R2 credentials used.
- No R2 access or writes.
- No Original R2 object accessed or mutated.
- No Production deployment.
- No merge to `main`.
- PR #90, #91, and #92 remain untouched and unmerged.
