# Phase 3E Duplicate Event Ingress (isolated)

This Worker is a test-only webhook ingress. It is not wired into the existing
site Worker, the Production Orchestrator, the existing Telemetry D1 database,
or any R2 bucket.

## Scope

- Accept only signed GitHub `pull_request.opened` deliveries for the exact
  repository, Candidate base branch, and explicitly configured test head branch.
- Claim each `X-GitHub-Hook-ID:X-GitHub-Delivery` identity in a dedicated D1
  ledger using a primary key before dispatching anything.
- Dispatch the existing Media Lifecycle workflow only after the first claim.
- Return a duplicate response for a redelivery with the same delivery identity
  and payload hash. A reused identity with a different payload is rejected.
- Workflow dispatch sets both publication-related inputs to false. It does not
  request R2/Git publication checks or deployment.

## Required isolated bindings and secrets

- `EVENT_LEDGER_DB`: a newly created D1 database used only for this test.
- `GITHUB_WEBHOOK_SECRET`: a dedicated webhook secret, not a production secret.
- `GITHUB_ACTIONS_TOKEN`: a narrowly scoped token with Actions write access to
  this repository, stored as a Worker secret and never committed.
- `GITHUB_REPOSITORY`: `ustzyix/ustzyix.github.io`.
- `DUPLICATE_EVENT_TEST_HEAD_REF`: the exact disposable test PR head branch.

The existing `edge/wrangler.toml` and its Telemetry D1 binding must not be
modified or reused. This Worker must be deployed under a distinct test-only
name and workers.dev endpoint, with no Production route or custom domain.

## Delivery semantics

The unique ledger claim provides at-most-once dispatch for a delivery identity.
If dispatch returns an ambiguous failure after GitHub accepted the request,
the delivery remains claimed and redelivery is suppressed. This intentionally
prefers preventing duplicate Orchestrator runs over automatic retry; recovery
must be a separate, explicitly reviewed operation.

A local test or a manually repeated payload is not proof of GitHub redelivery.
Scenario 3 can be marked PASS only after GitHub's webhook delivery record shows
the original delivery and its redelivery share the same GUID / delivery ID,
the isolated Worker logs one first-claim dispatch and one duplicate suppression,
and exactly one corresponding Orchestrator workflow run is observed.
