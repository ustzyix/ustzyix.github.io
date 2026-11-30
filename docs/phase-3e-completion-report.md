# Phase 3E — Integration Test Completion Report

## Executive status

**All 8 defined scenarios have been executed and have passing evidence within their explicitly stated test boundaries.**

This is a test-phase completion report, not a Production release approval. The evidence spans real GitHub/CMS/Worker/Actions behavior, isolated validator tests, synthetic storage responses, and a Playwright browser test. Those proof levels are not interchangeable; limitations are recorded per scenario below.

- Phase: 3E — Integration Test
- Scope: 8 scenarios
- Scenario status: 8/8 PASS (with proof-boundary qualifications below)
- Production deployment: none
- Merge to `main`: none authorized or performed
- Original R2 objects: immutable; no writes or deletions performed by these scenarios

## Scenario evidence matrix

| # | Scenario | Status | Primary evidence | Proof boundary |
|---|---|---|---|---|
| 1 | CMS Draft PR | PASS | [PR #91](https://github.com/ustzyix/ustzyix.github.io/pull/91) | Genuine CMS Publisher bot created a Draft PR. PR remains open/unmerged. Runtime test run had an unrelated date-boundary assertion failure (Node 129/130); this does not invalidate the observed CMS Draft PR creation. |
| 2 | Candidate Merge triggers Orchestrator | PASS | [Run 46355658059](https://github.com/ustzyix/ustzyix.github.io/actions/runs/46355658059) | Actual push to Candidate branch triggered Orchestrator. Run completed successfully; R2/Git/Deployment publishing gates were skipped, so this did not publish. |
| 3 | Duplicate Event | PASS | [Orchestrator Run 46372646694](https://github.com/ustzyix/ustzyix.github.io/actions/runs/46372646694) · [Worker implementation/evidence branch](https://github.com/ustzyix/ustzyix.github.io/tree/phase-3e/event-idempotency-guard) | Same GitHub webhook delivery ID was redelivered; D1 ledger claimed one delivery identity and the duplicate was suppressed. One Orchestrator dispatch was observed. CI's D1/GitHub mocks alone are not the proof; the manual real webhook redelivery and Worker/D1 evidence provide the external check. Deduplication is at Worker ingress, not inside the Orchestrator workflow. |
| 4 | Job Retry | PASS | [Run 46373948247](https://github.com/ustzyix/ustzyix.github.io/actions/runs/46373948247) · [Evidence report](https://github.com/ustzyix/ustzyix.github.io/blob/phase-3e/scenario-4-job-retry/docs/phase-3e-scenario-4-evidence.md) | Synthetic FFmpeg command failed on first attempt and succeeded after GitHub Actions re-ran the failed job. This proves the retry behavior exercised by the harness, not a live Production/R2 media-generation retry. |
| 5 | Source Commit/Tree Mismatch | PASS | [Run 46374165632](https://github.com/ustzyix/ustzyix.github.io/actions/runs/46374165632) · [Evidence report](https://github.com/ustzyix/ustzyix.github.io/blob/phase-3e/scenario-5-source-lock-negative/docs/phase-3e-scenario-5-evidence.md) | Both commit and tree mismatch conditions were rejected in an isolated temporary Git repository by the actual validator. No full Orchestrator run with a deliberately mismatched source input was performed. |
| 6 | Missing Preview | PASS | [Run 46377910488](https://github.com/ustzyix/ustzyix.github.io/actions/runs/46377910488) · [Evidence report](https://github.com/ustzyix/ustzyix.github.io/blob/phase-3e/scenario-6-missing-preview/docs/phase-3e-scenario-6-evidence.md) | Publishing Gate rejected a simulated Preview HeadObject 404 while Original remained present. This is an isolated in-memory R2 response, not proof that a live Preview object is missing. |
| 7 | Missing Poster | PASS | [Run 46378053403](https://github.com/ustzyix/ustzyix.github.io/actions/runs/46378053403) · [Evidence report](https://github.com/ustzyix/ustzyix.github.io/blob/phase-3e/scenario-7-missing-poster/docs/phase-3e-scenario-7-evidence.md) | Actual Git Poster verification function rejected an absent Poster in a temporary filesystem. No committed Poster was deleted and no full Orchestrator run with a modified Candidate tree was performed. |
| 8 | Runtime Negative — no Original fallback | PASS | [Run 46378678256](https://github.com/ustzyix/ustzyix.github.io/actions/runs/46378678256) · [Evidence report](https://github.com/ustzyix/ustzyix.github.io/blob/phase-3e/scenario-8-runtime-negative-rerun/docs/phase-3e-scenario-8-evidence.md) | Playwright Chromium opened the actual Gallery runtime, intercepted the Preview request with synthetic HTTP 404, verified the Preview error state, and asserted that the Original URL was never requested. All requests to the public media origin were intercepted; no live R2 request was made. |

## Key verified run details

### Scenario 2 — Candidate Orchestrator

- Run ID: `46355658059`
- Event: `push`
- Branch: `phase-3d/publication-preparation`
- Candidate SHA: `fec7c96a22a64189656ab6ae8a32d24f3e10a356`
- Conclusion: success
- Orchestrator jobs for source resolution, validation, preparation, generation, artifact verification, attestation, runtime validation, and artifact-ready completed successfully.
- R2, Git Poster, and Deployment Gate jobs were skipped.

### Scenario 3 — Duplicate Event

- Worker ingress: `phase-3e/event-ingress-guard` implementation branch is `phase-3e/event-idempotency-guard`.
- Dedicated D1 table uses the webhook Hook ID + Delivery ID as its delivery identity.
- Same accepted GitHub delivery was manually redelivered.
- Duplicate was suppressed by the Worker/D1 claim; no second Orchestrator dispatch was observed.
- Orchestrator dispatch run: `46372646694`, event `workflow_dispatch`, Candidate branch, conclusion success.
- Scope: at-most-once dispatch suppression at ingress. A dispatch failure after ledger claim is not automatically retried by the current Worker design.

### Scenario 8 — Browser proof

- Run ID: `46378678256`
- Job ID: `141712254211`
- Head SHA: `0975e963061d99e20661622be9d90a1750292842`
- Playwright result: 1 passed, 0 failed.
- Artifact ID: `15357397115`
- Artifact SHA-256: `e631749347daa34c9fa6b8d75c1952c8d09466fe2ae1599d8c8d5a800dafe285`
- Evidence includes Playwright log, network capture, screenshot, and trace.

## Open PRs — unchanged and unmerged

The following states were refreshed after Scenario 8:

| PR | State | Base | Decision |
|---|---|---|---|
| [#90](https://github.com/ustzyix/ustzyix.github.io/pull/90) | Open, Draft | `phase-3d/publication-preparation` | Not merged |
| [#91](https://github.com/ustzyix/ustzyix.github.io/pull/91) | Open, Draft | `main` | Not merged; CMS test PR remains separate |
| [#92](https://github.com/ustzyix/ustzyix.github.io/pull/92) | Open, Draft | `phase-3d/publication-preparation` | Not merged |

PR #91 targets `main`; merging it could trigger the repository's Production Pages deployment. No merge or deployment authorization is implied by this report.

## Safety and release boundary

- No merge into `main`.
- No Production Pages deployment.
- No Production publishing action.
- No Original R2 upload, overwrite, or deletion.
- Scenario 6 synthetic R2 responses and Scenario 8 intercepted browser requests did not access live R2.
- Scenario 7 used a temporary filesystem; real repository Poster files were not removed.
- The isolated Scenario 8 test changes no application/runtime source.

## Phase 3E conclusion

Phase 3E's eight scenario objectives have passing evidence, with the proof boundaries above retained as explicit limitations. The phase can be marked **test-complete**. This does not imply Production readiness, authorize any PR merge, or authorize a change to the Source Lock.

**Next gate:** review the evidence package and agree on Phase 4 Integration Test Design scope before making any further workflow or application changes. No Phase 4 implementation or Production operation is included in this completion report.
