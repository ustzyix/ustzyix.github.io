# Phase 3E Scenario 3 — Duplicate Event Evidence

## Current status: PARTIAL — isolated handler tests pass; GitHub redelivery not yet exercised

This report records the test-only implementation on branch
`phase-3e/event-idempotency-guard`. It does not claim that a real GitHub webhook
delivery has been redelivered or that a deployed Event Ingress has prevented a
second Orchestrator dispatch.

## Branch and implementation

- Branch: `phase-3e/event-idempotency-guard`
- Tested commit: `c9132a7018c1205c4c0e46538b85dca1f15856aa`
- Files:
  - `edge/phase-3e-event-ingress/worker.mjs`
  - `edge/phase-3e-event-ingress/schema.sql`
  - `edge/phase-3e-event-ingress/README.md`
  - `test/phase-3e-event-ingress.test.mjs`
  - `.github/workflows/phase-3e-event-ingress-tests.yml`

The handler verifies GitHub's HMAC signature, restricts accepted events to the
repository and disposable test PR scope, and claims the
`X-GitHub-Hook-ID:X-GitHub-Delivery` identity using a D1 primary key before
dispatching the Candidate Orchestrator workflow. A duplicate identity with the
same payload hash is suppressed. Reuse of an identity with a different payload
is rejected.

The D1 schema is intended for a newly provisioned, isolated test database only.
The existing Telemetry D1 database and `edge/wrangler.toml` are not used.

## Focused CI evidence

- Workflow: Phase 3E Event Ingress Tests
- Run ID: `46368841851`
- URL: https://github.com/ustzyix/ustzyix.github.io/actions/runs/46368841851
- Event: `push`
- Branch: `phase-3e/event-idempotency-guard`
- Tested commit: `c9132a7018c1205c4c0e46538b85dca1f15856aa`
- Job: `event-ingress-tests` — success
- Tests: 4 passed, 0 failed, 0 skipped
- Artifact: `phase-3e-event-ingress-test-results`
- Artifact ID: `15353581808`
- Artifact ZIP SHA-256: `edc7a5fd14398469a2b0d11021ae28ee441d10a4f369520f69469a9cb8cf9689`

The four tests cover:
1. Same synthetic delivery identity dispatches the Candidate workflow once.
2. Same identity with a different payload hash is rejected.
3. Invalid HMAC signatures cannot claim or dispatch an event.
4. Events outside the disposable test PR scope are ignored.

These tests use a Fake D1 implementation and a mocked GitHub workflow-dispatch
request. They validate handler logic, not Cloudflare D1's deployed behavior or
a real GitHub webhook delivery.

## Remaining requirements before Scenario 3 can be PASS

1. Provision a distinct test-only Cloudflare Worker and D1 database. Do not reuse
   the deployed site Worker, its Telemetry D1 database, custom domains, or
   Production routes.
2. Configure a repository webhook to target only the isolated test ingress and
   restrict it to the disposable test PR event.
3. Record one genuine GitHub webhook delivery, then redeliver that exact
   delivery so the delivery GUID/ID remains identical.
4. Verify the isolated Worker records one first claim and one duplicate
   suppression, and only one Candidate Orchestrator workflow run is dispatched.
5. Record the webhook delivery identifiers, both delivery attempt results,
   Orchestrator Run ID, and a dedicated artifact containing the evidence.

The available GitHub connector supports repository reads and workflow-run
inspection but does not expose repository webhook creation or redelivery
mutations. Therefore those GitHub webhook operations cannot be claimed as
completed by this report.

## Safety boundary

- No merge to `main`.
- No Production deployment.
- No modification of the existing Orchestrator workflow.
- No modification of `edge/wrangler.toml`.
- No access to or mutation of Original R2 objects.
- No use of the existing Telemetry D1 database.
- No Cloudflare account-level build-trigger changes.
