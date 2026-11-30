# Phase 3E — Integration Evidence Report

**Status: INCOMPLETE — NOT READY TO CLOSE**

Report is a controlled evidence ledger. A test implementation or static assertion is not counted as a passed end-to-end scenario until its CI/workflow execution, commit, run, and artifact are verified.

## Locked source and candidate

- Locked application branch: `phase-3d/publication-preparation`
- Locked application commit: `b0185ed70ab459e9a468998ae61a514f34de83d9`
- Locked application tree: `c829ed45e243df7299288e5aebc04b17ddbcdbc9`
- Candidate merge commit: `fec7c96a22a64189656ab6ae8a32d24f3e10a356`
- Candidate Merge Orchestrator run: [46355658059](https://github.com/ustzyix/ustzyix.github.io/actions/runs/46355658059)
- Candidate Merge Artifact ID: `15348181882`
- Candidate Merge Artifact SHA-256: `67dc7a2db45dec575d01a9edef02e894557c5c97dcbc7d69aba41f7e7f88a99a`
- Source Lock validation PR: [#90](https://github.com/ustzyix/ustzyix.github.io/pull/90)
- PR #90 latest observed head: `a5ed0f4e379d637c720388bdfa4b8b6e7267b219`
- PR #90 base: `phase-3d/publication-preparation`
- PR #90 remains Draft/Open/Unmerged.

## Eight required scenarios

| # | Scenario | Current evidence | Acceptance status |
|---|---|---|---|
| 1 | CMS Draft PR created through CMS Runtime using test content; do not merge | No authenticated CMS Runtime session or actual CMS-created PR evidence is available in this run. A direct GitHub-created Draft PR is not equivalent. | NOT RUN |
| 2 | Candidate Merge triggers the real Orchestrator | Candidate merge commit `fec7c96...` triggered Push run [46355658059](https://github.com/ustzyix/ustzyix.github.io/actions/runs/46355658059). Orchestrator completed successfully; 8 relevant jobs succeeded; artifact `15348181882` was created. R2/Git/Deployment publication gates were skipped. | PASS |
| 3 | Duplicate Event and Idempotency | New isolated test invokes the media generator twice with the same plan/cache and asserts the second execution reuses outputs. This is duplicate execution coverage, not proof that the same GitHub event was delivered twice. CI execution evidence is pending. | PARTIAL |
| 4 | Retry after Job Failure | New isolated test injects one synthetic FFmpeg failure and retries generation, checking that outputs are produced. This is not yet evidence of an actual GitHub Actions failed-job rerun. CI execution evidence is pending. | PARTIAL |
| 5 | Source Commit/Tree mismatch | New isolated test asserts that mismatching Source Commit and Tree values fail validation. A negative Workflow Run proving rejection before media generation/publication is still required. Source Lock CI run is not yet verified. | PARTIAL |
| 6 | Missing Preview | New isolated R2 Gate test keeps Original available while making only the Preview HeadObject check fail. No isolated Workflow Run/Artifact has yet been verified. | PARTIAL |
| 7 | Missing Poster | New isolated Git Poster test supplies a missing Poster path and expects verification failure. No isolated Workflow Run/Artifact has yet been verified. | PARTIAL |
| 8 | Runtime Negative — no Original fallback | New contract test checks the Preview URL resolver and the actual renderer error handler, which retries the same Preview URL and marks a Preview error. A browser/runtime execution with a missing Preview and network evidence showing no Original request is still required. | PARTIAL |

## PR #90 test harness changes

The PR changes only these three paths relative to the Candidate Base:

- `.github/workflows/media-lifecycle-integration-tests.yml`
- `test/phase-3e-source-lock-boundary.test.mjs`
- `test/phase-3e-evidence-scenarios.test.mjs`

The Integration Test workflow adds a push trigger for the dedicated test branch. Test-only paths are not included in the Media Lifecycle Orchestrator push path filters.

Latest observed PR head: `a5ed0f4e379d637c720388bdfa4b8b6e7267b219`.

The GitHub connector used for this report returns PR-triggered workflow runs only. It returned no PR-triggered run for this head and no combined commit statuses. It does not expose the push-triggered run listing. Therefore, no successful Source Lock CI run is claimed here. The Actions page must be checked for the test branch and the run/job logs and artifacts recorded before accepting Source Lock validation.

## Safety boundary

- No merge into `main` is included in this report.
- No Production deployment is included.
- Original R2 objects remain read-only; no Original object mutation is authorized or claimed.
- No Cloudflare account-level Build Trigger or Wrangler `previews` configuration change is included.
- PR #90 is Draft and must remain unmerged during this validation.

## Closure decision

**Phase 3E remains OPEN.**

Do not start Phase 4 until:
1. Source Lock Validator has a verified successful Workflow Run.
2. CMS Runtime creates a real Draft PR using test content, and that PR remains unmerged.
3. Duplicate GitHub event delivery is directly demonstrated with idempotency evidence.
4. A failed GitHub Actions job is actually rerun and succeeds.
5. Source Commit/Tree mismatch is rejected by a negative Workflow Run before generation/publication.
6. Missing Preview and Missing Poster have separate isolated Workflow Runs and artifacts.
7. Runtime browser evidence shows a missing Preview does not request or play the Original as fallback.
8. All evidence is tied to exact commits, run IDs, job conclusions, and artifact IDs.
