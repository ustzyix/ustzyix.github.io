# Phase 3E Scenario 3 — Duplicate Event Evidence

## Current status: PASS — real GitHub redelivery suppressed at Worker ingress

This report records a genuine GitHub Pull Request webhook delivery, a successful
redelivery of the exact same Delivery ID, the deployed isolated Cloudflare
Worker response statuses, the dedicated D1 delivery ledger state, and the
single Candidate Orchestrator workflow run.

## Branch and implementation

- Branch: `phase-3e/event-idempotency-guard`
- Handler source: `edge/phase-3e-event-ingress/worker.mjs`
- D1 schema: `edge/phase-3e-event-ingress/schema.sql`
- Focused tests: `test/phase-3e-event-ingress.test.mjs`
- Focused CI Run: `46368841851`
- Focused CI Artifact: `15353581808`
- Focused CI Artifact SHA-256: `edc7a5fd14398469a2b0d11021ae28ee441d10a4f369520f69469a9cb8cf9689`

The handler verifies GitHub's HMAC signature, restricts accepted events to the
repository and disposable test PR scope, and claims the
`X-GitHub-Hook-ID:X-GitHub-Delivery` identity using a D1 primary key before
dispatching the Candidate Orchestrator workflow. A duplicate identity with the
same payload hash is suppressed. Reuse of an identity with a different payload
is rejected.

## Real GitHub webhook delivery evidence

- GitHub repository: `ustzyix/ustzyix.github.io`
- Webhook Hook ID: `718687804`
- Event: `pull_request`
- Delivery ID (identical for both accepted attempts):
  `63076b9e-ec8d-11f1-8cff-d9da29b63d5d`
- Disposable PR: [#92](https://github.com/ustzyix/ustzyix.github.io/pull/92)
- PR head: `phase-3e/duplicate-event-test`
- PR base: `phase-3d/publication-preparation`

Cloudflare Worker Observability records three requests carrying this same
Hook ID, Event name, and Delivery ID:

| UTC timestamp | HTTP status | Interpretation |
|---|---:|---|
| 2026-11-30 07:12:23.465 | 401 | Initial attempt rejected due to invalid signature; no D1 claim |
| 2026-11-30 07:17:59.350 | 202 | First accepted delivery; D1 claim created and GitHub workflow dispatch accepted |
| 2026-11-30 07:21:54.507 | 200 | Second successful redelivery; duplicate identity recognized and no second dispatch |

The 401 attempt is not counted as a successful claim. The 202 attempt is the
first accepted delivery. The later HTTP 200 is the duplicate suppression
response for the same delivery identity. Cloudflare telemetry records the
HTTP response status and request identity; it does not retain the response
body, so the literal JSON `duplicate: true` body is not independently
archived. The deployed handler's duplicate branch returns HTTP 200 and
`duplicate: true` for this matching identity.

## D1 Delivery Ledger evidence

Read-only query against the dedicated test database
`phase-3e-event-idempotency-test` returned exactly one row:

- Hook ID: `718687804`
- Delivery ID: `63076b9e-ec8d-11f1-8cff-d9da29b63d5d`
- Event: `pull_request`
- Repository: `ustzyix/ustzyix.github.io`
- Source ref: `phase-3d/publication-preparation`
- Dispatch status: `dispatched`
- Dispatch HTTP status: `204`
- Query result: one row; no duplicate ledger row

No D1 rows were written by the duplicate request. The primary-key delivery
identity remains represented by one ledger record.

## Candidate Orchestrator and artifact evidence

Exactly one matching `workflow_dispatch` run was found for the test interval:

- Run ID: `46372646694`
- URL: https://github.com/ustzyix/ustzyix.github.io/actions/runs/46372646694
- Event: `workflow_dispatch`
- Branch: `phase-3d/publication-preparation`
- Candidate SHA: `fec7c96a22a64189656ab6ae8a32d24f3e10a356`
- Created: `2026-11-30T07:17:58Z`
- Conclusion: `success`
- Jobs: 8 success, 3 skipped

Successful jobs: resolve-source, validate-source, prepare-media, generate-media,
verify-artifact, attest-artifact, validate-runtime, artifact-ready.

Skipped jobs: verify-git, verify-r2, deployment-gate.

Artifacts:

- `media-lifecycle-inputs`: ID `15354558121`
  - SHA-256: `a89b2cfd87149e6421e5f70b3bfed69d29e7ce8e1bf242a043882533caf91eff`
- `media-lifecycle-bundle`: ID `15354753608`
  - SHA-256: `364ff230882803af3b9e43e0edf8d27559eeb9458feae4a7844fe0575d840bfb`

The repository's workflow_dispatch run listing showed only this one run in
the audit interval. The second successful redelivery at 07:21:54 UTC did not
create another Orchestrator run.

## Focused CI evidence

The isolated handler tests passed 4/4, with 0 failures and 0 skipped tests.
They cover same-identity suppression, payload mismatch rejection, invalid
HMAC rejection, and out-of-scope event rejection. The live evidence above
additionally verifies the deployed Worker and real GitHub webhook redelivery.

## Safety boundary

- No merge to `main`; PR #92 remains open and unmerged.
- No Production deployment.
- No modification to the existing Orchestrator workflow.
- No modification to `edge/wrangler.toml`.
- Original R2 objects were only read by the Orchestrator's preparation job;
  no Original R2 mutation occurred.
- `verify-git`, `verify-r2`, and `deployment-gate` were skipped.
- The dedicated test Worker uses its isolated D1 ledger and workers.dev URL;
  no custom domain or Production route is configured.
- No Cloudflare account-level build-trigger changes.
