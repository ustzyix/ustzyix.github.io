# Phase 4A — Test Environment & Safety Design

## 1. Status and scope

- Phase: 4A — Test Environment & Safety Design
- Status: Design specification drafted; no test infrastructure provisioned.
- Repository: `ustzyix/ustzyix.github.io`
- Design branch: `phase-4a/test-environment-safety-design`
- Base: `phase-3d/publication-preparation`
- Base commit: `fec7c96a22a64189656ab6ae8a32d24f3e10a356`

This document defines an isolated environment for higher-fidelity integration testing of the eight Phase 3E scenarios. It does not authorize infrastructure creation, secret configuration, workflow dispatch, Production deployment, changes to the application Source Lock, or any operation against Production storage.

## 2. Design objectives

1. Exercise real external service boundaries where practical: GitHub Actions/API, Cloudflare Worker, Cloudflare D1, a dedicated Cloudflare R2 test bucket, Git candidate commits, and browser requests.
2. Preserve the Production boundary: no Production R2 credentials, Original R2 writes, Production publishing, or Pages deployment.
3. Keep the existing application Source Lock unchanged.
4. Make every test execution attributable through a correlation record linking event delivery, orchestration, source, artifacts, storage, Git, and browser evidence.
5. Distinguish a real external integration result from a mock, stub, synthetic response, or isolated unit test.
6. Make teardown safe and auditable without deleting or modifying any Production data.

## 3. Environment topology

### 3.1 Proposed isolated resources

| Component | Test resource | Isolation requirement |
|---|---|---|
| GitHub | Dedicated test branches and test-only workflows in this repository | No push to `main`; no merge of test PRs to `main`; workflow permissions least-privilege |
| Orchestrator | Phase 4 test harness invoking the same validated orchestration modules through explicit test adapters | Must not inherit Production secrets or Production defaults |
| Cloudflare Worker | Dedicated test ingress Worker on its workers.dev hostname | No custom domain, route, Pages binding, or Production traffic |
| Cloudflare D1 | Dedicated Phase 4 test database | Separate database ID and schema namespace; no Production D1 binding |
| Cloudflare R2 | Dedicated test bucket, preferably separate from any existing bucket | Synthetic objects only; no Production bucket credentials or cross-bucket access |
| Git Posters | Dedicated test candidate branch and synthetic Poster files | No deletion or overwrite of real Poster files |
| Browser runtime | Local/test deployment served from a test branch or test harness | Media origin explicitly points to the test bucket; no Production media origin |
| Evidence | GitHub Actions artifacts plus committed Markdown evidence reports | Run-scoped names, checksums, retention policy, no secrets or personal data |

A dedicated bucket is preferred over a prefix in a shared bucket because bucket-level credentials and bindings provide a stronger isolation boundary. If account policy makes a dedicated bucket impossible, Phase 4B must stop for a separate review; a prefix alone is not an equivalent security boundary.

### 3.2 Data flow

```text
Test GitHub Event
      |
      v
Test Ingress Worker -----> Test D1 delivery ledger
      |
      v
Test-only workflow dispatch
      |
      v
Phase 4 Integration Harness
      |             |                |
      v             v                v
Test R2 Bucket   Test Git Branch   Test Artifact Store
      |             |                |
      +-------------+----------------+
                    |
                    v
             Test Runtime Server
                    |
                    v
             Playwright Evidence
```

Every arrow crossing a service boundary must carry or be associated with a stable `correlation_id`. No component may silently fall back to Production resources.

## 4. Hard safety invariants

The following are non-negotiable acceptance conditions for Phase 4B and later:

1. **No Production R2 access:** test workflows and Workers receive no Production R2 access keys, bucket bindings, or credentials.
2. **Original media immutability:** test scenarios use synthetic media. Production Original objects remain read-only and are not needed for Phase 4 integration tests.
3. **No Production publishing:** test workflows must not execute the Production publication path or set publication flags to true.
4. **No Pages deployment:** test workflows must not push to `main`, invoke the Production Pages workflow, or alter account-level Cloudflare Workers Builds settings.
5. **No implicit environment selection:** the environment must be an explicit required input or a hard-coded test-only configuration. Missing or unknown environment values fail closed.
6. **No fallback:** missing test credentials, test bucket, test database, or test media origin must fail the run. The system must never fall back to Production configuration.
7. **No Source Lock mutation:** the Phase 3D locked Application Source Commit and Tree remain unchanged unless a separately reviewed design change is approved.
8. **No destructive cleanup:** teardown may delete only resources created by the current test run and only after ownership, environment, and run ID checks pass. Production resources are outside the cleanup identity.
9. **No secret leakage:** logs, artifacts, screenshots, traces, and evidence reports must redact tokens, signatures, credentials, and account-sensitive identifiers.
10. **No unapproved infrastructure mutation:** creating D1/R2/Worker resources, configuring webhook secrets, or changing permissions requires a separate explicit approval after this design is reviewed.

## 5. Credential and permission model

Use separate credentials for separate trust boundaries. Do not reuse the current Production publishing credentials.

| Identity | Minimum intended access | Explicitly prohibited |
|---|---|---|
| Test ingress Worker | Read webhook secret; write only to test D1; dispatch only the named test workflow/ref | Production D1/R2, repository contents write, Pages deployment |
| Test GitHub dispatch token | Actions: write for the specific repository; metadata/read access only as required by GitHub | Administration, secrets management, environment management, main-branch contents write |
| Test R2 writer | Object read/write only in the dedicated test bucket | Any Production bucket, account-wide R2 administration |
| Test R2 reader | Object read only in the dedicated test bucket | Object write/delete and Production bucket access |
| Test Poster publisher | Contents write limited operationally to a dedicated test branch; pull-request access only if the test requires PR creation | Main-branch updates, workflow file changes, repository administration |
| Human operator | Resource creation/configuration only for approved test resources | Secret disclosure in chat, broad account changes, Production configuration changes |

Where GitHub fine-grained permissions cannot restrict a token to a branch, enforce branch restrictions in workflow code and repository rules, and use a separate test repository if the required isolation cannot be demonstrated. Do not assume a token is branch-scoped when the platform permission is repository-scoped.

Secrets should be stored as test-only GitHub Actions secrets or Worker secrets. Secret values must never be written to artifacts, evidence reports, command output, or chat. Rotation and revocation steps must be documented before provisioning.

## 6. Resource naming, ownership, and lifecycle

Proposed names (subject to availability and review):

- Worker: `phase-4-test-event-ingress`
- D1: `phase-4-test-event-ledger`
- R2 bucket: `ustzyix-media-lifecycle-phase4-test`
- Git branches: `phase-4/*` and `phase-4evidence/*`
- Artifact prefix: `phase4-<scenario>-<run_id>-attempt-<n>`

Each created resource must have an ownership record containing:
- Environment = `test`
- Project = `media-lifecycle`
- Phase = `4`
- Creation approval reference
- Creation timestamp
- Owner/maintainer
- Intended retention and teardown date

Do not put secrets, account IDs, or private endpoints in the ownership record. Resource deletion must be a separately logged operation and must verify the resource's test ownership before acting.

## 7. Test data contract

- Use synthetic, non-personal video/audio/image assets generated specifically for testing.
- Use deterministic filenames and content hashes.
- Use synthetic Poster WebP files in a test-only Git path.
- Use a test-only manifest and test-only runtime configuration.
- Ensure all media URLs resolve to the dedicated test bucket or local test server.
- Ensure test assets cannot be mistaken for publishable Production media.
- Do not copy Production Originals into the test bucket unless a future, separately approved review establishes a compelling need and a safe, read-only extraction process. Synthetic media is the default.

Each test object record should include `scenario_id`, `correlation_id`, object role (Original-test or Preview-test), key, content length, content type, SHA-256, creation run ID, and expected retention. The word “Original” in this test contract denotes a synthetic source asset, not a Production Original.

## 8. Workflow and execution controls

Every Phase 4 workflow must:

- Run only from an explicitly approved Phase 4 test branch or a narrowly scoped test event.
- Declare least-privilege `permissions`; avoid `write-all`.
- Use concurrency groups that prevent accidental overlapping mutation of the same test fixture.
- Validate the expected repository, branch, workflow identity, environment, and test resource identifiers before any external write.
- Require an explicit `environment=test` assertion and fail closed on mismatch.
- Use separate test-only workflow files; do not modify Production workflow triggers as a shortcut.
- Avoid `workflow_run` or reusable-workflow privilege escalation unless the caller/callee trust boundary is explicitly validated.
- Upload evidence even on failure, while ensuring artifact contents are sanitized.
- Record the exact commit SHA tested, not just the branch name.
- Never enable R2/Git publication or deployment gates by changing a boolean alone; the target resource identity must also be verified.

The current Orchestrator may access Production Original R2 through existing configuration. Therefore, Phase 4B must not simply dispatch the existing Production-configured `media-lifecycle.yml` and assume it is safe. The harness must route the same relevant logic through explicit Test Storage Adapters and test-only credentials, or use a reviewed test-only workflow that cannot resolve Production secrets.

## 9. Scenario-to-environment coverage

| Scenario | Phase 4 integration target | Required external proof |
|---|---|---|
| 1 — CMS Draft PR | Test CMS submission and duplicate submission against a test branch | Actual bot/API response; one idempotent Draft PR or a documented duplicate rejection; PR and commit identifiers |
| 2 — Candidate Merge / Orchestrator | Test candidate event through the test Orchestrator and all eligible test gates | Actual GitHub event, run/job IDs, test R2 checks, test Poster commit, gate outcomes; deployment remains disabled |
| 3 — Duplicate Event | Redeliver the same GitHub delivery to the test Worker | Same Hook ID + Delivery ID, real test D1 claim record, duplicate response, one dispatch/run; separately test dispatch failure and reconciliation |
| 4 — Retry | Inject a controlled transient failure in test media generation or test storage adapter | Actual attempt numbers, failure classification, retry success, stable idempotency key, no duplicate side effects |
| 5 — Source Lock Negative | Send mismatched commit/tree/manifest through the test Orchestrator entry point | Actual workflow rejection before R2/Git writes; evidence of zero external side effects |
| 6 — Missing Preview | Create test Original and omit test Preview in real test R2 | Real R2 HeadObject 404 distinguished from AccessDenied/timeout; gate fails and test Original remains unchanged |
| 7 — Missing Poster | Candidate test commit references a missing Poster | Real Git tree/contents inspection rejects the candidate; no real repository Poster is deleted |
| 8 — Runtime Negative | Test Gallery runtime uses real test R2 Preview URL that returns 404 | Browser trace shows real test-bucket 404, Preview error state, and zero Original-test fallback requests; positive Lightbox test separately verifies intended Original-test request |

A scenario is not “real external integration” merely because it runs in GitHub Actions. The evidence must show that the named external service was actually contacted and returned the observed result.

## 10. Correlation and evidence contract

A single test execution must be traceable through these fields where applicable:

- `phase`: `4`
- `scenario_id`: `1` through `8`
- `correlation_id`: stable UUID generated at test ingress
- `github_delivery_id` and `github_hook_id`
- `worker_request_id`
- `d1_delivery_key` and resulting state (never include secrets)
- `workflow_run_id`, `workflow_attempt`, `job_id`, `job_attempt`
- `source_commit_sha`, `source_tree_sha`, locked Source Commit/Tree
- `artifact_id`, artifact name, SHA-256
- test R2 bucket alias, object key, role, HTTP status, content length, SHA-256
- test Git branch, candidate commit, changed paths
- browser URL origin, request URL path, HTTP status, request count, trace/screenshot artifact IDs
- final assertion result and explicit proof boundary

Evidence reports must state whether each result is:
- `REAL_EXTERNAL` — a real request to a dedicated test service;
- `MOCKED` — response supplied by a mock/stub;
- `ISOLATED_LOCAL` — actual code under test, but local filesystem/database or temporary repository;
- `SYNTHETIC_RUNTIME` — browser/runtime behavior with synthetic network interception.

Do not combine these labels or upgrade a proof level without evidence.

## 11. Failure handling and teardown

- Classify failures as transient, permanent, configuration, authorization, integrity, or safety-boundary violations.
- Retry only explicitly classified transient failures, with bounded attempts and backoff.
- Preserve failed attempt logs and sanitized evidence.
- Do not automatically retry non-idempotent external writes.
- For webhook dispatch failures, use a durable outbox/reconciliation design in Phase 4B/4C; do not claim distributed exactly-once delivery.
- Teardown is allowed only for test resources and run-owned objects. Verify environment marker, resource identity, and correlation/run ownership before deletion.
- Retain evidence long enough to complete review; define exact retention before provisioning.
- Any observed Production hostname, Production bucket identity, `main` push, or unexpected credential use is a hard stop. Cancel the run where safe, preserve sanitized evidence, and investigate before resuming.

## 12. Phase 4A exit criteria

Phase 4A is ready for review when:

- [x] Test environment topology is defined.
- [x] Production isolation invariants are explicit.
- [x] Credential roles and prohibited permissions are specified.
- [x] Test data and resource lifecycle are defined.
- [x] Workflow guardrails are specified.
- [x] All eight scenarios are mapped to external integration proof.
- [x] Correlation/evidence contract is defined.
- [x] Failure handling and teardown controls are specified.
- [ ] User reviews and approves the design.
- [ ] Resource inventory, retention, and exact permission scopes are confirmed before provisioning.

## 13. Explicitly out of scope

This Phase 4A document does not:
- Create or configure Cloudflare Worker, D1, R2, routes, domains, or bindings.
- Create or change GitHub secrets, tokens, environments, repository rules, or account-level settings.
- Dispatch any workflow or redeliver any webhook.
- Change Production workflows, application code, runtime behavior, Source Lock, or main branch.
- Merge PR #90, #91, or #92.
- Upload, overwrite, or delete any Production R2 object.
- Deploy or publish to Production.

## 14. Gate to Phase 4B

Phase 4B may begin only after this design is reviewed and separately approved. The Phase 4B proposal must first provide a concrete resource inventory, exact permission scopes, secret ownership/rotation plan, cost/retention estimate, teardown procedure, and proof that test workflows cannot resolve Production credentials or resources.

No infrastructure provisioning is authorized by this document.
