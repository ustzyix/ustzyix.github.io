# Phase 3E — Integration Evidence Report

**Status: INCOMPLETE — NOT READY TO CLOSE**

This file is the controlled evidence ledger. A test implementation or static assertion is not counted as a passed end-to-end scenario until its actual execution, commit, run, and artifact are verified.

## Locked source and candidate

- Locked application branch: `phase-3d/publication-preparation`
- Locked application commit: `b0185ed70ab459e9a468998ae61a514f34de83d9`
- Locked application tree: `c829ed45e243df7299288e5aebc04b17ddbcdbc9`
- Candidate merge commit: `fec7c96a22a64189656ab6ae8a32d24f3e10a356`
- Candidate Merge Orchestrator run: [46355658059](https://github.com/ustzyix/ustzyix.github.io/actions/runs/46355658059)
- Candidate Merge Artifact ID: `15348181882`
- Candidate Merge Artifact SHA-256: `67dc7a2db45dec575d01a9edef02e894557c5c97dcbc7d69aba41f7e7f88a99a`
- Source Lock validation PR: [#90](https://github.com/ustzyix/ustzyix.github.io/pull/90)
- Evidence baseline test-harness commit: `12db6c83db8f01f10cdbb569693a3fcedc82e0f6`
- PR #90 base: `phase-3d/publication-preparation`
- PR #90 remains Draft/Open/Unmerged. The report update itself will create a later head commit and trigger CI; the run records below explicitly identify the tested baseline commit.

## Latest verified Source Lock CI and Full Suite evidence

Both successful runs tested the exact evidence baseline commit `12db6c83db8f01f10cdbb569693a3fcedc82e0f6` on branch `phase-3e/source-lock-validator-ci`.

| Evidence | Push CI | Pull Request CI |
|---|---|---|
| Workflow Run | [46364082171](https://github.com/ustzyix/ustzyix.github.io/actions/runs/46364082171) | [46364086054](https://github.com/ustzyix/ustzyix.github.io/actions/runs/46364086054) |
| Event | `push` | `pull_request` |
| Conclusion | SUCCESS | SUCCESS |
| Jobs | 8/8 success | 8/8 success |
| Full Suite job | [141666283199](https://github.com/ustzyix/ustzyix.github.io/actions/runs/46364082171/job/141666283199) | [141665700844](https://github.com/ustzyix/ustzyix.github.io/actions/runs/46364086054/job/141665700844) |
| Integration Report job | 141666630377 | 141666161539 |

Full Repository Test Suite, independently successful in both runs:

| Suite | Passed | Failed | Skipped |
|---|---:|---:|---:|
| Node.js | 175 | 0 | 0 |
| Python | 4 | 0 | 0 |
| Playwright | 10 | 0 | 0 |
| **Total** | **189** | **0** | **0** |

- Push Full Suite Results Artifact: `15351627392`, SHA-256 `646c00d3b1a3c3dcdd22fe4085b2e81b3c880f57d1b861230577cc437aed3603`
- Push Integration Report Artifact: `15351652164`, SHA-256 `8cef5df8ec1041bfe4118ec5822b49f193c3ff96c28fce43f05dd2dd01b49bf3`
- PR Full Suite Results Artifact: `15352045138`, SHA-256 `20de9c7551b9f4b0b5effc3c03ad2d67fefdbeb573748842b64fb31014574eef`
- PR Integration Report Artifact: `15351503033`, SHA-256 `d5ffa3cd747890d0f08502f5cecaedb22741008de809bcb771841fbf875b74fc`
- All four artifacts were reported by GitHub as present and not expired at verification time.
- Remote Media Verification passed for 13 objects; no validation errors or warnings were reported.
- Source Lock validator verified the locked commit ancestry, exact protected-file boundary, and reviewed workflow delta.
- The Full Suite run with commit `90cb92b25702f4870e080dbf92cc6595bc4dd17d` ([46364078675](https://github.com/ustzyix/ustzyix.github.io/actions/runs/46364078675)) failed before the second fix was committed. It is retained as superseded historical evidence and is not the result for the baseline commit above.

## Eight required scenarios

| # | Scenario | Current evidence | Acceptance status |
|---|---|---|---|
| 1 | CMS Draft PR created through CMS Runtime using test content; do not merge | No authenticated CMS Runtime session or actual CMS-created PR evidence is available. A GitHub API-created Draft PR is not equivalent. | NOT RUN |
| 2 | Candidate Merge triggers the real Orchestrator | Candidate merge commit `fec7c96...` triggered Push run [46355658059](https://github.com/ustzyix/ustzyix.github.io/actions/runs/46355658059). Orchestrator completed successfully; 8 relevant jobs succeeded; artifact `15348181882` was created. R2/Git/Deployment publication gates were skipped. | PASS |
| 3 | Duplicate Event and Idempotency | Isolated test executes the generator twice with the same plan/cache and verifies cached outputs are reused. This is not proof that the same GitHub event was delivered twice. The test is included in successful Full Suite run `46364082171` and PR run `46364086054`; isolated duplicate-event delivery evidence remains absent. | PARTIAL |
| 4 | Retry after Job Failure | Isolated test injects one synthetic FFmpeg failure and retries generation successfully. This is not evidence of an actual GitHub Actions failed-job rerun. The test is included in successful Full Suite run `46364082171` and PR run `46364086054`; actual Actions rerun evidence remains absent. | PARTIAL |
| 5 | Source Commit/Tree mismatch | Negative validator tests assert mismatching Source Commit and Tree values fail closed; included in successful Full Suite run `46364082171` and PR run `46364086054`. A dedicated negative Workflow Run proving rejection before generation/publication remains required. | PARTIAL |
| 6 | Missing Preview | Isolated R2 Gate test keeps Original available while making only the Preview HeadObject check fail; included in successful Full Suite run `46364082171` and PR run `46364086054`. A dedicated isolated Workflow Run and its artifact remain required. | PARTIAL |
| 7 | Missing Poster | Isolated Git Poster test supplies a missing Poster path and expects verification failure; included in successful Full Suite run `46364082171` and PR run `46364086054`. A dedicated isolated Workflow Run and its artifact remain required. | PARTIAL |
| 8 | Runtime Negative — no Original fallback | Contract test checks the Preview URL resolver and renderer error handler; included in successful Full Suite run `46364082171` and PR run `46364086054`. Browser/runtime execution with a missing Preview and network evidence showing no Original request remains required. | PARTIAL |

## PR #90 test harness changes and boundary

The PR changes only the following paths relative to the Candidate Base:

- `.github/workflows/media-lifecycle-integration-tests.yml`
- `test/phase-3e-source-lock-boundary.test.mjs`
- `test/phase-3e-evidence-scenarios.test.mjs`
- `.github/workflows/media-lifecycle.yml`
- `.github/workflows/media-publication-preparation.yml`
- `docs/phase-3e-evidence-report.md`

The Integration Test workflow adds a push trigger for the dedicated test branch. Test-only paths are not included in the Media Lifecycle Orchestrator push path filters.

The Source Lock CI verified:
- Locked Source Commit: `b0185ed70ab459e9a468998ae61a514f34de83d9`
- Locked Source Tree: `c829ed45e243df7299288e5aebc04b17ddbcdbc9`
- Protected application paths match the reviewed boundary.
- The Orchestrator workflow differs from the locked version only by the reviewed candidate-branch push-trigger block.
- The Publication Preparation workflow matches the reviewed baseline blob.

## Safety boundary

- No merge into `main` is included in this report.
- No Production deployment is included.
- Original R2 objects remain read-only; no Original object mutation is authorized or claimed.
- No R2 write or Git Poster push is performed by the Phase 3E Integration Test workflow.
- No Cloudflare account-level Build Trigger or Wrangler `previews` configuration change is included.
- PR #90 must remain Draft/Open/Unmerged during this validation.
- The report update is documentation-only; its push will cause the configured CI checks to run again.

## Closure decision

**Phase 3E remains OPEN.**

Do not start Phase 4 until:
1. CMS Runtime creates a real Draft PR using test content, and that PR remains unmerged.
2. Duplicate GitHub event delivery is directly demonstrated with idempotency evidence.
3. A failed GitHub Actions job is actually rerun and succeeds.
4. Source Commit/Tree mismatch is rejected by a negative Workflow Run before generation/publication.
5. Missing Preview and Missing Poster have separate isolated Workflow Runs and artifacts.
6. Runtime browser evidence shows a missing Preview does not request or play the Original as fallback.
7. All evidence is tied to exact commits, run IDs, job conclusions, and artifact IDs.
8. The documentation-only report update receives successful Push and PR CI for its resulting commit.
