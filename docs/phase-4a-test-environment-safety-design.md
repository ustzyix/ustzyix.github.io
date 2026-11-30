# Phase 4A — Test Environment & Safety Design (Revision 2)

## 1. Status, revision, and authority

- Phase: 4A — Test Environment & Safety Design
- Revision: 2
- Status: Revised specification; pending user review and explicit Phase 4B approval.
- Application repository: `ustzyix/ustzyix.github.io`
- Design branch: `phase-4a/test-environment-safety-design`
- Design base: `phase-3d/publication-preparation`
- Design base commit: `fec7c96a22a64189656ab6ae8a32d24f3e10a356`
- Application Source Lock (unchanged):
  - Commit: `b0185ed70ab459e9a468998ae61a514f34de83d9`
  - Tree: `c829ed45e243df7299288e5aebc04b17ddbcdbc9`

This revision strengthens GitHub isolation, makes credential scopes enforceable, and defines two-phase teardown and retention. It remains a design document only.

**This document does not authorize** creating a test repository, Cloudflare resources, credentials, secrets, GitHub Apps, webhooks, workflows, or external service configuration. Those actions require a separate explicit approval after the Phase 4B implementation plan is reviewed.

## 2. Design objectives

1. Exercise real external service boundaries using isolated test resources.
2. Ensure test identities have no write or dispatch authority in the Application repository.
3. Use synthetic media and dedicated Test R2/D1 resources only.
4. Preserve the Application Source Lock and Production state.
5. Link each test event, workflow run, artifact, storage operation, Git commit, and browser trace through a stable correlation record.
6. Clearly distinguish external integration evidence from mocked or local evidence.
7. Make cleanup deliberate, reviewable, reversible where possible, and independently authorized.

## 3. Environment topology

### 3.1 Repository separation — mandatory

Phase 4 integration writes MUST run in a separate GitHub Test Repository. Proposed name:

`ustzyix/media-lifecycle-integration-test`

This is a proposed name only; the repository has not been created.

The repositories have separate responsibilities:

| Repository | Responsibility | Test identity permissions |
|---|---|---|
| Application: `ustzyix/ustzyix.github.io` | Locked application source and Production website | Test identities: no write, no Actions dispatch, no PR creation, no secrets access |
| Test: `ustzyix/media-lifecycle-integration-test` | Test workflows, test branches, test fixtures, synthetic Posters, test evidence | Test App may receive only the explicitly listed Test Repository permissions |

The Test Repository MUST NOT be a fork that inherits Production repository secrets, deployment environments, or privileged workflows. It must be an independent repository with no Pages deployment configuration, no Production deployment credentials, and no Production Cloudflare integration.

Test PRs, CMS draft PRs, candidate commits, and Poster commits MUST target the Test Repository only. No test automation may open or update PRs in the Application repository.

#### Access to locked Application source

The test harness may need to execute code from the locked Application Source Commit. Access must be read-only:

- If the Application repository is public, fetch/checkout the exact locked commit without a credential.
- If private, use a separate read-only GitHub App or credential with **Contents: read only** on the Application repository. It must not have Actions, Contents write, Pull Requests, Administration, Secrets, Environments, or Deployments permissions.
- Do not reuse the Test Repository write-capable App for Application repository access.
- Verify the exact commit and tree before executing the code. Fail closed on mismatch.
- Never push a branch, create a tag, open a PR, dispatch an Application workflow, or write a status using the source-read identity.

If this read-only access path cannot be demonstrated, Phase 4B must stop; do not broaden permissions to make the test work.

### 3.2 Cloudflare isolation

| Component | Dedicated test resource | Mandatory boundary |
|---|---|---|
| Worker | `phase-4-test-event-ingress` on its workers.dev hostname | No custom domain, route, Pages binding, or Production traffic |
| D1 | `phase-4-test-event-ledger` | Separate database ID; only this database bound to the Test Worker |
| R2 | `ustzyix-media-lifecycle-phase4-test` | Dedicated bucket; no Production bucket credentials or bindings |
| Media access | Test-only read proxy Worker | Read-only binding to the Test R2 bucket; no write/delete capability |
| Browser runtime | Test Repository runtime served locally or from a test-only endpoint | All media origins must be Test-only; no Production media hostname |

The proposed names are subject to availability and approval. They are not proof that resources exist.

A dedicated R2 bucket is mandatory. A prefix in a shared Production bucket is not an acceptable substitute. If a separate bucket cannot be provisioned, Phase 4B stops for a new isolation review.

The Test Worker and Test Harness must have no Production R2 credentials, Production D1 binding, Production API token, or ability to resolve Production secrets.

### 3.3 Test data and evidence

- Synthetic, non-personal media only.
- Synthetic Poster WebP files in the Test Repository.
- Test-only manifest and runtime configuration.
- Deterministic keys, content lengths, content types, and SHA-256 hashes.
- GitHub Actions artifacts and evidence reports use run-scoped names.
- Evidence contains no secret values, webhook signatures, access tokens, private account identifiers, or unnecessary personal data.

The term `Original-test` means a synthetic source object in the Test R2 bucket. It does not refer to or contain a Production Original.

### 3.4 Data flow

```text
GitHub Test Repository Event
          |
          v
Test Ingress Worker ------> Test D1 ledger
          |
          v
Test Repository Workflow
          |
          v
Phase 4 Test Harness
     |           |
     v           v
Test R2       Test Git tree
     |           |
     +-----+-----+
           |
           v
    Test Media Read Proxy
           |
           v
    Playwright Runtime Test
           |
           v
    Sanitized Evidence Artifacts
```

Every service boundary must carry or be associated with the same `correlation_id`. No component may infer or silently fall back to Production configuration.

## 4. Hard safety invariants

These conditions are mandatory:

1. Test automation has no write, Actions dispatch, PR, deployment, or secrets permission in the Application repository.
2. Test workflows execute only in the independent Test Repository.
3. Test identities receive no Production R2, D1, Worker, Pages, or deployment credentials or bindings.
4. Production Original objects remain untouched; Phase 4 tests use synthetic data.
5. Test publishing flags and deployment operations remain disabled. Test R2 writes and Test Git commits are allowed only inside their dedicated test resources.
6. No test workflow pushes to Application `main`, dispatches Application workflows, opens Application PRs, or changes Application repository settings.
7. Missing, unknown, or inconsistent environment identifiers fail closed.
8. Missing test credentials or test resources cause a hard failure; there is no Production fallback.
9. The Phase 3D Application Source Lock remains unchanged.
10. Teardown cannot act outside the Test Resource Inventory and current approved Deletion Plan.
11. Secrets are never emitted into logs, artifacts, screenshots, traces, evidence reports, or chat.
12. No Cloudflare or GitHub resource is created, modified, or deleted without the required separate approval.

Any violation of items 1–10 is a safety-boundary failure, not a retryable test failure.

## 5. Credential Permission Matrix — mandatory

Credentials must be separate by trust boundary. Do not reuse Production publishing credentials or broad personal tokens.

### 5.1 GitHub identities

| Identity | Repository scope | Required permissions | Explicitly denied |
|---|---|---|---|
| Test GitHub App — workflow dispatcher | Test Repository only | Actions: read/write as required to dispatch the named Test workflow; Metadata: read | Application repository access; Administration; Contents write; Pull Requests write; Secrets; Environments; Deployments |
| Test GitHub App — test content publisher | Test Repository only | Contents: read/write; Pull Requests: read/write only if CMS PR tests require it; Metadata: read | Application repository; Administration; Secrets; Environments; Deployments; Pages |
| Test GitHub App — source reader (only if Application repo is private) | Application Repository only | Contents: read; Metadata: read | Actions; Contents write; Pull Requests; Administration; Secrets; Environments; Deployments |
| Test workflow `GITHUB_TOKEN` | Test Repository workflow run only | Default read-only; elevate individual job permissions only where required | No `write-all`; no Application repository authority; no Production environment secrets |
| Human provisioner | Explicitly approved test resources | Resource creation/configuration needed for approved setup | No routine use by workflow runtime; no secret disclosure; no unrelated account-wide changes |

The Test App must be installed only on the Test Repository. Installation scope must be verified before issuing an installation token.

The dispatcher and content-publisher roles should be separate Apps where the integration path permits. If a single App is technically required, its permission set must be the union of required permissions and the residual risk must be reviewed before approval. It must still be installed only on the Test Repository.

GitHub App permissions are repository-level capabilities, not branch-level guarantees. Therefore:

- Branch naming is not treated as an access-control boundary.
- Test Repository rulesets/branch protection must protect its default branch and workflow definitions.
- The workflow must reject any target ref outside the explicit Test branch allowlist.
- Test publisher operations must use a dedicated test branch and must not update the Test Repository default branch.
- No test credential is installed on the Application repository.
- If repository rulesets cannot enforce the intended Test Repository boundaries, stop and review before creating write-capable credentials.

### 5.2 Cloudflare identities and bindings

| Identity | Exact intended scope | Explicitly denied |
|---|---|---|
| Test ingress Worker runtime | Binding to the single Test D1 database; read Test webhook secret; invoke Test Repository workflow using dispatcher identity | Production D1/R2; R2 write; account administration; Production routes |
| Test R2 writer | Object read/write in the dedicated Test R2 bucket only | Bucket administration; other buckets; Production bucket; account-wide R2 administration |
| Test R2 reader | Object read in the dedicated Test R2 bucket only | Object write/delete; bucket administration; all Production resources |
| Test media proxy Worker | Read-only binding to the Test R2 bucket | Write/delete binding; Production bucket; account administration |
| Human provisioner | Create only approved Test Worker, D1, R2 bucket, bindings, and scoped credentials | No runtime use; no unrelated Production changes |

R2 credentials must be created with bucket-scoped object permissions. The exact permission selection and bucket scope must be inspected and recorded before use. If the platform cannot enforce bucket scope, provisioning stops for review.

D1 access for the ingress Worker must be through a binding to the dedicated Test D1 database. Do not give the Worker a general account API token for D1 administration.

Provisioning credentials and runtime credentials must be different. Test Workflows must not receive Cloudflare account administration tokens.

### 5.3 GitHub Actions job permission profiles

Every Test workflow must declare workflow-level least privilege and job-level overrides only when needed.

Default workflow profile:

```yaml
permissions:
  contents: read
```

Dispatcher job, only if it calls GitHub Actions dispatch within the Test Repository:

```yaml
permissions:
  actions: write
  contents: read
```

Test content publisher job, only if it commits synthetic files or opens a Test PR:

```yaml
permissions:
  contents: write
  pull-requests: write
```

The publisher job must run in a separate job from untrusted test execution and must not consume artifacts or scripts from untrusted PR code without validation. Do not combine dispatch, content publishing, and arbitrary test execution into one privileged job.

No Phase 4 workflow may request `pages: write`, `id-token: write` for deployment, `deployments: write`, `administration: write`, or `secrets: write`. Any later requirement for such a permission requires a new review and explicit approval.

### 5.4 Secret handling

- Store runtime secrets only in Test Repository Actions secrets/environments or Test Worker secrets as appropriate.
- Do not create secrets in the Application repository.
- Do not expose secrets to fork PRs or untrusted pull-request code.
- Use short-lived GitHub App installation tokens where possible.
- Keep webhook secret, GitHub App private key, and R2 credentials separate.
- Document owner, purpose, scope, rotation interval, revocation procedure, and last rotation date in a secret inventory without recording secret values.
- Redact authorization headers, signatures, tokens, and credential-bearing URLs from logs and artifacts.
- Revoke runtime credentials before deleting the associated Worker or repository integration.

## 6. Resource inventory and ownership

Proposed inventory:

| Resource | Proposed identifier | Owner marker |
|---|---|---|
| GitHub Test Repository | `ustzyix/media-lifecycle-integration-test` | Repository description/topic marks Phase 4 Test |
| Test ingress Worker | `phase-4-test-event-ingress` | `environment=test; project=media-lifecycle; phase=4` |
| Test media proxy Worker | `phase-4-test-media-read` | Same Test ownership marker |
| Test D1 | `phase-4-test-event-ledger` | Same Test ownership marker |
| Test R2 bucket | `ustzyix-media-lifecycle-phase4-test` | Same Test ownership marker in inventory |
| Test artifacts | `phase4-<scenario>-<run_id>-attempt-<n>` | Run ID and correlation ID |
| Test Git branches | `phase-4/*` | Test Repository only |

Every provisioned resource must have an inventory record with:
- Environment = `test`
- Project = `media-lifecycle`
- Phase = `4`
- Resource type and exact provider resource identifier
- Creation approval reference
- Creation timestamp
- Owner/maintainer
- Credential references (names only, never values)
- Retention/teardown date
- Current state and last verification timestamp

Do not store secrets, account IDs, or private credential-bearing endpoints in the inventory. Provider resource IDs may be stored in a restricted operational inventory; public evidence should use aliases.

## 7. Test data contract

Each test object record must include:
- `scenario_id`
- `correlation_id`
- `object_role` (`Original-test` or `Preview-test`)
- `object_key`
- `content_length`
- `content_type`
- `sha256`
- `created_by_run_id`
- `created_at`
- `retention_until`

Synthetic media only. Do not copy Production Originals into the Test Bucket. Test manifests and runtime configuration must be stored in the Test Repository and must not be publishable by the Production pipeline.

## 8. Workflow execution controls

Every Test workflow must:

- Run only in the independent Test Repository.
- Validate repository identity, workflow identity, branch/ref, event type, environment marker, and resource aliases before any external write.
- Use a fixed Test Resource Inventory; do not accept arbitrary bucket, database, or repository names from untrusted inputs.
- Use explicit `environment=test`; missing or unknown values fail closed.
- Declare least-privilege `permissions`; avoid `write-all`.
- Use concurrency groups to prevent overlapping writes to the same fixture.
- Record exact source commit and tree SHA, workflow run ID, attempt, and job IDs.
- Use Test Storage Adapters and Test Git adapters. Never dispatch the Production-configured `media-lifecycle.yml` or `media-publication-preparation.yml`.
- Keep Test R2 writes and Test Git commits confined to the dedicated Test resources.
- Keep Pages deployment and Production publishing absent from Test workflows.
- Avoid unsafe `pull_request_target`, privileged `workflow_run`, or reusable-workflow patterns unless separately threat-modelled and approved.
- Upload sanitized evidence on success and failure.
- Stop immediately on any Production hostname, resource identifier, credential source, or Application repository write attempt.

The existing Application Orchestrator and Publication Preparation workflow are not safe Test Harness entry points by assumption. Their existing configuration includes real R2 credentials and candidate Git writes. Phase 4B must reuse only reviewed logic through Test adapters or a separately reviewed Test workflow in the Test Repository.

## 9. Scenario-to-environment coverage

| Scenario | Test integration target | Required external proof |
|---|---|---|
| 1 — CMS Draft PR | CMS submission and duplicate submission in Test Repository | Real Test PR/bot response; one idempotent Draft PR or documented duplicate rejection; PR/commit identifiers |
| 2 — Candidate Merge / Orchestrator | Test candidate event through Test Orchestrator and Test gates | Real Test Repository event, run/job IDs, Test R2 checks, Test Poster commit; deployment absent |
| 3 — Duplicate Event | Redeliver same webhook delivery to Test Worker | Same Hook ID + Delivery ID; real Test D1 claim; duplicate response; one dispatch/run; dispatch-failure reconciliation |
| 4 — Retry | Controlled transient failure in synthetic media generation or Test storage adapter | Actual attempts, classification, retry result, idempotency key, no duplicate side effects |
| 5 — Source Lock Negative | Mismatched commit/tree/manifest through Test Orchestrator entry point | Real workflow rejection before Test R2/Git writes; zero external side effects |
| 6 — Missing Preview | Test Original exists; Test Preview absent in real Test R2 | Real R2 404 distinguished from AccessDenied/timeout; gate fails; Test Original unchanged |
| 7 — Missing Poster | Test candidate commit references missing synthetic Poster | Real Test Git tree inspection rejects candidate; no Application repository files touched |
| 8 — Runtime Negative | Gallery uses Test R2 Preview URL that returns real 404 | Browser trace shows Test bucket 404, Preview error state, no Original-test fallback; positive Lightbox path separately checks Original-test |

A GitHub Actions run alone is not proof of external integration. Evidence must identify the external Test service contacted and the response received.

## 10. Correlation and evidence contract

Each execution must link, where applicable:

- `phase=4`, `scenario_id=1..8`
- `correlation_id` (stable UUID)
- GitHub Test Repository, delivery ID, hook ID
- Worker request ID and D1 delivery key/state
- Workflow run ID, workflow attempt, job ID, job attempt
- Application Source Commit/Tree and verified locked commit/tree
- Artifact ID, name, SHA-256
- Test R2 bucket alias, object key, role, HTTP status, content length, SHA-256
- Test Git branch, candidate commit, changed paths
- Browser media origin alias, request path, HTTP status, request count, trace/screenshot artifact IDs
- Final assertion and proof boundary

Evidence classification:
- `REAL_EXTERNAL`: actual request to dedicated Test service.
- `MOCKED`: response supplied by a mock/stub.
- `ISOLATED_LOCAL`: actual code, but local filesystem/database or temporary repository.
- `SYNTHETIC_RUNTIME`: browser/runtime behavior with synthetic network interception.

Do not upgrade a proof classification without the corresponding external evidence.

## 11. Failure handling

Classify failures as transient, permanent, configuration, authorization, integrity, or safety-boundary violations.

- Retry only classified transient failures, with bounded attempts and backoff.
- Preserve sanitized evidence for every attempt.
- Do not automatically retry non-idempotent external writes.
- Use a durable outbox/reconciliation design for webhook dispatch failures; do not claim distributed exactly-once delivery.
- A safety-boundary violation stops the run and blocks further writes until reviewed.
- Do not clean up evidence as part of routine fixture cleanup.

## 12. Two-Phase Teardown Policy

Teardown is not an automatic finalizer. It is a separately authorized operation.

### 12.1 Phase A — Plan and Dry Run (read-only)

The teardown planner must produce a Deletion Plan without deleting anything. The plan must contain:

- Teardown request ID and requesting operator
- Test environment and phase markers
- Resource type and exact provider identifier
- Ownership/inventory record reference
- Resource creation approval reference
- Run IDs and correlation IDs associated with run-owned objects
- Exact object keys/row IDs/branch names/artifact IDs proposed for removal
- Reason for removal and retention eligibility
- Expected impact and dependencies
- Verification results proving the resource belongs to the Test Environment
- Items explicitly excluded from deletion
- Plan checksum and creation timestamp

The Dry Run must fail closed if any resource lacks an exact inventory match, ownership marker, test-only credential scope, or run ownership proof.

The plan must explicitly confirm:
- No Application repository resource is targeted.
- No `main` branch is targeted.
- No Production R2 bucket/object or Production D1/Worker is targeted.
- No Production Pages/Cloudflare deployment resource is targeted.
- Evidence reports are excluded from fixture cleanup.

### 12.2 Phase B — Explicit approval and execution

Execution requires a separate explicit user approval of the exact Deletion Plan (including its plan checksum and resource list). Approval of Phase 4B or approval of a previous cleanup does not authorize a later teardown.

Execution rules:

1. Re-fetch each resource and revalidate its inventory identity immediately before deletion.
2. Use a dedicated cleanup identity with only the permissions needed for the approved resource types.
3. Delete only the exact allowlisted object keys, row IDs, branches, or artifacts in the approved plan.
4. Do not use wildcard bucket deletion, whole-database deletion, account-wide cleanup, or broad prefix deletion.
5. Do not delete Worker, D1 database, R2 bucket, GitHub Test Repository, GitHub App, or credentials in the same operation as run-fixture cleanup. These are infrastructure teardown and require a separate plan and approval.
6. Record each operation result, timestamp, resource ID, operator, plan checksum, and verification result.
7. If an identity or resource mismatch occurs, stop the entire teardown; do not continue to the next item.
8. Revoke runtime credentials before separately approved infrastructure deletion.
9. Preserve evidence and audit records according to retention policy.

### 12.3 Resource-specific teardown rules

| Resource | Run-level cleanup | Infrastructure teardown |
|---|---|---|
| Test R2 objects | Exact object keys in approved run manifest only | Bucket deletion requires separate plan/approval |
| Test D1 rows | Exact rows keyed by approved run/correlation IDs | Database deletion requires separate plan/approval |
| Test Git branches | Exact non-default Test Repository branches with no open PR or required evidence dependency | Test Repository deletion requires separate plan/approval |
| Test PRs | Close only if explicitly listed; do not merge | Repository removal is separate |
| GitHub Actions artifacts | Delete only exact artifact IDs after retention/review requirements | No broad artifact purge |
| Test Workers | Not part of run cleanup | Disable ingress first; delete only under separate infrastructure plan |
| GitHub Apps/tokens/secrets | Never part of run cleanup | Revoke/delete under separate credential retirement plan |
| Evidence reports | Never auto-delete with fixtures | Retain according to evidence retention schedule |

### 12.4 Retention schedule

The following are mandatory default retention periods for Phase 4 test assets. A shorter period requires a documented reason and explicit approval; a longer period is allowed where an investigation or audit hold applies.

| Data/resource | Default retention | Expiry action |
|---|---:|---|
| Run-scoped Test R2 objects | 14 days after run completion | Add exact keys to a Dry Run deletion plan; delete only after approval |
| Run-scoped Test D1 delivery rows | 30 days after run completion | Export sanitized evidence first; then plan exact row deletion |
| GitHub Actions artifacts | 30 days | Platform retention expiry or exact artifact deletion after evidence review |
| Test branches and closed test PRs | 30 days after scenario acceptance | Candidate for plan-based deletion only if no open PR, dependency, or evidence reference |
| Test Worker, D1 database, R2 bucket | Retain for duration of Phase 4; review at phase closure | Separate infrastructure teardown plan and approval |
| GitHub App installation and credentials | Retain only while required; review at phase closure | Revoke promptly when no longer required, using separate credential retirement approval |
| Final evidence reports and audit records | 90 days after Phase 4 acceptance | Archive or delete only under a separately reviewed evidence-retention action |

Retention clock begins at the relevant run completion or Phase 4 acceptance event stated above. An active investigation, unresolved failure, or audit hold suspends expiry. Evidence must be exported and verified before deleting any underlying run artifacts or D1 rows required to support it.

## 13. Phase 4A exit criteria

- [x] Test environment topology defined.
- [x] Independent GitHub Test Repository boundary specified.
- [x] Application source access is read-only and separately credentialed.
- [x] Cloudflare Worker, D1, and R2 isolation requirements specified.
- [x] Enforceable GitHub and Cloudflare credential permission matrix defined.
- [x] Test data and workflow guardrails defined.
- [x] All eight scenarios mapped to external integration evidence.
- [x] Correlation/evidence contract defined.
- [x] Two-phase teardown, resource-specific rules, and retention schedule defined.
- [ ] User reviews and explicitly approves Revision 2.
- [ ] Phase 4B implementation plan is reviewed and separately approved.
- [ ] Resource inventory, provider permission selections, secret ownership/rotation, cost estimate, and teardown plan are confirmed before provisioning.

## 14. Explicitly out of scope

This document does not:
- Create the proposed Test Repository or any Cloudflare Worker, D1, R2 bucket, route, domain, binding, or resource.
- Create or change GitHub Apps, tokens, secrets, environments, repository rulesets, or account settings.
- Configure webhooks or dispatch workflows.
- Change Application workflows, application code, runtime behavior, Source Lock, or Application `main`.
- Merge PR #90, #91, or #92.
- Upload, overwrite, or delete any Production R2 object.
- Deploy or publish to Production.
- Execute teardown or delete any test resource.

## 15. Gate to Phase 4B

Phase 4B may be proposed only after Revision 2 is accepted. Its implementation plan must include:

1. Exact Test Repository creation/configuration proposal and default-branch protection/ruleset proof.
2. Exact GitHub App permission screens/scopes and installation target.
3. Exact Cloudflare R2 bucket-scoped permission selection and D1/Worker binding plan.
4. Resource inventory with provider IDs after approved provisioning (not to be guessed in advance).
5. Secret ownership, storage, rotation, and revocation plan.
6. Cost estimate and retention schedule.
7. Test workflow threat model and proof that Test identities cannot write to or dispatch workflows in the Application repository.
8. Two-phase teardown planner design and sample Dry Run output.
9. A test proving missing/invalid environment configuration fails closed.
10. Confirmation that no Production credentials or resource bindings are reachable from the Test Harness.

**No infrastructure provisioning, credential creation, workflow dispatch, teardown, merge, or Production operation is authorized by this Revision 2 document.**
