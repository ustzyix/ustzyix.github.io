# Phase 4B — Resource Inventory & Permission Proof Plan

## 1. Status and authority

- Phase: 4B — Initial planning gate
- Status: Inventory and permission-proof plan drafted; no resources provisioned and no credentials created.
- Baseline: Phase 4A Revision 2
- Baseline commit: `64628f14bbbaadc28e327cd230dd01b7f36c24e5`
- Planning branch: `phase-4b/resource-inventory-permission-proof`
- Application repository: `ustzyix/ustzyix.github.io`
- Proposed independent Test Repository: `ustzyix/media-lifecycle-integration-test` (not created)

This document authorizes only planning and read-only verification of currently available public/repository metadata. It does not authorize repository creation, GitHub App creation/installation, token issuance, Cloudflare resource creation, secret configuration, webhook configuration, workflow dispatch, or any Production operation.

## 2. Phase 4B work sequence

| Step | Work | Mutation allowed? | Exit evidence |
|---|---|---:|---|
| 4B.1 | Resource inventory and dependency map | No | Reviewed inventory with owners, scope, dependencies, cost/retention placeholders |
| 4B.2 | GitHub permission proof design | No | Exact App permission matrix and negative-proof procedures |
| 4B.3 | Cloudflare permission proof design | No | Exact D1/R2/Worker scope and verification procedures |
| 4B.4 | Safety-boundary test plan | No | Fail-closed tests for Production IDs, hosts, credentials and refs |
| 4B.5 | Provisioning proposal | No | Separate request with resource IDs only after creation approval, cost, retention, teardown plan |
| Gate | User review and explicit provisioning approval | N/A | Explicit approval naming resources and actions |

Phase 4B.1–4B.4 are documentation and read-only planning. Any action that creates or modifies an external resource must wait for separate approval.

## 3. Resource Inventory

### 3.1 Proposed resources

All names below are proposals. No resource should be treated as existing until provider evidence is collected after a separately approved creation.

| ID | Resource | Proposed name | Provider / scope | Required permissions | Current state |
|---|---|---|---|---|---|
| GH-T01 | Independent GitHub Test Repository | `ustzyix/media-lifecycle-integration-test` | GitHub repository | Test-only App installation | NOT CREATED |
| GH-A01 | Test Dispatcher GitHub App | `phase4-test-dispatcher` | GitHub App installed on GH-T01 only | Actions read/write; Metadata read | NOT CREATED |
| GH-A02 | Test Content Publisher App | `phase4-test-publisher` | GitHub App installed on GH-T01 only | Contents read/write; PR read/write only if required; Metadata read | NOT CREATED |
| GH-A03 | Application Source Reader App | `phase4-source-reader` | Application repository only, if private source requires authentication | Contents read; Metadata read | NOT CREATED / conditional |
| CF-W01 | Test ingress Worker | `phase-4-test-event-ingress` | Cloudflare Workers, workers.dev only | Test D1 binding; Test webhook secret; Test dispatcher credential | NOT CREATED |
| CF-W02 | Test media read proxy | `phase-4-test-media-read` | Cloudflare Workers, workers.dev only | Read-only Test R2 binding | NOT CREATED |
| CF-D01 | Test D1 database | `phase-4-test-event-ledger` | Cloudflare D1 | Worker binding only; no runtime admin token | NOT CREATED |
| CF-R01 | Test R2 bucket | `ustzyix-media-lifecycle-phase4-test` | Cloudflare R2 | Bucket-scoped object reader/writer credentials | NOT CREATED |
| GH-S01 | Test workflow secrets | Test Repository Actions secrets/environment | GitHub Test Repository only | Test-only values, minimal exposure | NOT CREATED |
| CF-S01 | Test Worker secrets | Test ingress Worker only | Cloudflare Worker | Webhook secret and short-lived dispatch credential material | NOT CREATED |
| EV-01 | Test evidence artifacts | `phase4-<scenario>-<run_id>-attempt-<n>` | GitHub Actions artifacts | Workflow-scoped upload; read for reviewers | NOT CREATED |

### 3.2 Dependencies and trust boundaries

- GH-T01 is the root boundary for all Test GitHub events, workflows, PRs, branches, and synthetic Poster files.
- GH-A01 and GH-A02 must be installed only on GH-T01. They must not be installed on `ustzyix/ustzyix.github.io`.
- GH-A03 is a separate conditional identity with read-only access to the Application repository. It is not used for dispatch, publishing, or PR creation.
- CF-W01 binds only to CF-D01 and can dispatch only into GH-T01 using GH-A01.
- CF-W02 binds only to CF-R01 with read-only access.
- Test media generation uses a separate writer identity for CF-R01. The browser does not receive writer credentials.
- Test workflows must not use the existing Production-configured media lifecycle/publication workflows as execution entry points.
- No Test resource has a dependency on Production R2, Production D1, Production Workers, Pages, or Production secrets.

### 3.3 Resource metadata required at provisioning time

For each resource, record:
- Provider resource ID (restricted inventory only)
- Human-readable alias
- Environment marker `test`
- Project marker `media-lifecycle`
- Phase marker `4`
- Owner and operator
- Creation approval reference and timestamp
- Permission scope and binding references
- Secret reference names (never secret values)
- Estimated and actual cost, where applicable
- Retention and review date
- Teardown plan reference
- Last read-only verification timestamp

Provider IDs are deliberately blank until a creation request is approved and the provider returns them. Never infer or fabricate IDs.

## 4. GitHub Permission Proof Plan

### 4.1 Required permission matrix

| Identity | Installation target | Required permission | Negative boundary |
|---|---|---|---|
| GH-A01 Dispatcher | GH-T01 only | Actions: read/write; Metadata: read | Cannot access or dispatch workflows in Application repository |
| GH-A02 Publisher | GH-T01 only | Contents: read/write; PR: read/write only if CMS PR scenario requires it; Metadata: read | Cannot write Application repository; cannot administer repository |
| GH-A03 Source Reader | Application repository only, if needed | Contents: read; Metadata: read | Cannot write contents, create PR, dispatch Actions, read secrets, or administer |
| Workflow `GITHUB_TOKEN` | Individual GH-T01 workflow run | Default contents: read; elevate job-specific permission only | No `write-all`, no Application repository authority, no Production secrets |

If a single Test App must combine dispatcher and publisher permissions, document why separation is not feasible and obtain a new review before creating/installing it. The preferred design remains separate Apps.

### 4.2 Positive proof — after separate credential-creation approval

These checks are not to be run until the relevant App/token is approved and created:

1. Confirm App installation list contains GH-T01 and does not contain the Application repository.
2. Confirm installation token repository selection is limited to GH-T01.
3. From the Test Repository, perform a harmless read operation and a controlled write to a disposable test branch.
4. For Dispatcher, dispatch only the designated no-side-effect test workflow on an approved test ref.
5. Record App slug/installation target, permission manifest, token issuance metadata (never token value), API response status, request ID, and test run ID.
6. Confirm the target ref and workflow identity in the resulting run.

### 4.3 Negative proof — mandatory

Use the approved Test App identity only after creation approval. Test denied operations must not mutate the Application repository.

- Attempt an Application repository metadata/contents write using the Test Publisher identity; expected result: authorization denied.
- Attempt an Application repository workflow dispatch using the Test Dispatcher identity; expected result: authorization denied.
- Attempt to open an Application repository PR using the Test Publisher identity; expected result: authorization denied.
- Verify the App installation is absent from the Application repository.
- Verify Test workflow jobs cannot read Application repository secrets or environments.
- Verify the Source Reader (if required) can fetch the exact locked commit/tree but receives authorization denied for write, PR creation, Actions dispatch, administration, and secrets access.

A denied API request is not sufficient by itself if the App is accidentally installed on the Application repository with partial permissions. Installation scope and permission manifest must also be inspected.

If the connector cannot perform a safe negative request, do not simulate the denial. Record the check as NOT PROVEN and use GitHub's supported UI/API evidence during the separately approved credential validation stage.

### 4.4 Repository protections

Before enabling Test Publisher writes:
- Confirm the Test Repository default branch is protected by a ruleset.
- Require changes to workflow definitions to be reviewed by a trusted maintainer.
- Restrict allowed update paths/actors where supported.
- Disallow force pushes and deletion of the default branch.
- Require the Test Publisher to target a non-default disposable branch.
- Verify the default branch and workflow files cannot be changed by the runtime test identity.
- Do not treat branch naming as an authorization boundary.

The Test Repository must not configure GitHub Pages, Production deployment environments, or Production secrets.

## 5. Cloudflare Permission Proof Plan

### 5.1 R2

Required:
- CF-R01 is a dedicated bucket, not a prefix in a shared bucket.
- Writer credential is scoped to object read/write in CF-R01 only.
- Reader credential is scoped to object read in CF-R01 only.
- Neither credential includes bucket administration or account-wide R2 permissions.
- CF-W02 has a read-only binding to CF-R01.
- Test Worker and Actions runtime have no Production R2 credential or binding.

Proof after separately approved creation:
1. Inspect the R2 credential's exact bucket scope and permission selection in Cloudflare.
2. Verify a harmless PUT/GET/HEAD operation on a run-scoped synthetic object using the writer.
3. Verify GET/HEAD works using the reader.
4. Verify PUT and DELETE are denied using the reader.
5. Verify access to any non-test bucket is denied; do not issue a destructive request.
6. Verify the media proxy can read CF-R01 and cannot write/delete.
7. Record sanitized request IDs, HTTP status, bucket alias, object key, and content hash.

If Cloudflare cannot provide a bucket-scoped credential with the required restrictions, stop and return for a new design review. Do not substitute an account-wide token.

### 5.2 D1 and Workers

Required:
- CF-W01 has one D1 binding: CF-D01.
- CF-W01 has no Production D1 or R2 binding.
- CF-W01 has no custom domain, Production route, Pages binding, or deployment route.
- Runtime Worker credentials do not include Cloudflare account administration.
- Resource provisioning is performed by a human-controlled provisioning identity, not by the Test Worker or GitHub Actions.

Proof after separately approved creation:
1. Inspect deployed Worker bindings and compare binding IDs to the approved inventory.
2. Confirm the D1 binding points to CF-D01 only.
3. Perform a harmless insert/read/delete of a uniquely run-scoped test row, with the delete covered by an approved test fixture cleanup plan.
4. Verify no Production binding or route is present.
5. Inspect Worker routes/domains and confirm only the intended workers.dev endpoint is active.
6. Verify invalid or missing `environment=test` configuration fails closed.
7. Record sanitized deployment version, binding aliases, database alias, request ID, and test run correlation ID.

Do not test access to Production by attempting to read or mutate Production resources. Prove separation by inspecting the exact bindings and credential scope instead.

## 6. Fail-closed safety proof

Before any external integration test is allowed to write, a local/deterministic safety test must prove:

- Missing environment value causes failure.
- Environment value other than `test` causes failure.
- Unknown repository ID causes failure.
- Application repository ID causes failure for any write/dispatch operation.
- Unknown R2 bucket alias causes failure.
- Production bucket alias or hostname causes failure.
- Unknown D1 binding alias causes failure.
- Missing test credentials causes failure without attempting Production fallback.
- Source Commit or Tree mismatch causes failure before external writes.
- Test workflow ref outside allowlist causes failure.
- Cleanup request without approved plan checksum causes failure.

A failed safety check must result in zero external write attempts. Preserve test logs and assertion results.

## 7. Two-Phase Teardown implementation requirements

### Phase A — read-only Deletion Plan

The planner reads the approved Resource Inventory and creates a plan containing exact resource identifiers, run ownership, eligible keys/rows/branches/artifacts, retention status, exclusions, and plan checksum. It performs no deletes.

If any identity, ownership marker, resource alias, run ID, or retention condition is ambiguous, the planner returns BLOCKED.

### Phase B — separately approved execution

Execution requires explicit approval of the exact plan checksum and exact resource list. Re-fetch and revalidate each resource immediately before deletion. Stop on the first mismatch. Never use wildcard deletion.

Infrastructure deletion (Test Repository, Apps, Worker, D1 database, R2 bucket, credentials) is a separate retirement plan and separate approval. Evidence reports and audit records are excluded from run cleanup.

### Retention baseline

| Asset | Retention |
|---|---:|
| Run-scoped Test R2 objects | 14 days after run completion |
| Run-scoped Test D1 records | 30 days after run completion |
| GitHub Actions artifacts | 30 days |
| Test branches and closed PRs | 30 days after scenario acceptance |
| Test Worker, D1 database, R2 bucket | Duration of Phase 4; review at phase closure |
| GitHub App installation and credentials | Only while required; review at phase closure |
| Final evidence reports and audit records | 90 days after Phase 4 acceptance |

An active investigation or audit hold suspends expiry. Export and verify required evidence before removing any supporting object or row.

## 8. Cost, retention, and operational estimate

No resource has been provisioned, so actual costs are unknown.

Before provisioning approval, produce a dated estimate using current provider pricing and an explicit usage model:
- Expected Test R2 storage (GB), Class A/B operations, and egress.
- D1 storage and read/write volume.
- Workers requests and CPU duration.
- GitHub Actions minutes, artifact storage, and retention.
- GitHub App has no assumed paid entitlement; verify plan/organization constraints.
- Expected test frequency, maximum parallelism, and test duration.
- Monthly low/expected/high estimate and budget alert/stop threshold, if supported.

If cost cannot be bounded or a spending control cannot be set, disclose that before requesting provisioning approval. Do not invent a price estimate.

## 9. Phase 4B exit criteria

- [x] Proposed resource inventory and trust boundaries documented.
- [x] GitHub Test Repository separation specified.
- [x] GitHub positive and negative permission proof steps specified.
- [x] Cloudflare R2/D1/Worker permission proof steps specified.
- [x] Fail-closed safety proof defined.
- [x] Two-phase teardown and retention requirements documented.
- [ ] User reviews and accepts this Phase 4B plan.
- [ ] Test Repository creation separately approved and completed.
- [ ] GitHub App creation/installation separately approved and verified.
- [ ] Cloudflare resource provisioning separately approved and completed.
- [ ] Credential scopes and negative proofs pass with provider evidence.
- [ ] Cost estimate and operational stop thresholds approved.

## 10. Explicitly not performed

As of this revision:
- No Test Repository was created.
- No GitHub App, installation, token, PAT, or credential was created.
- No Cloudflare Worker, D1 database, R2 bucket, route, binding, or secret was created or changed.
- No webhook was configured or redelivered.
- No workflow was dispatched.
- No Production credential or resource was accessed.
- No Application repository file, workflow, Source Lock, or `main` branch was changed.
- No PR was merged.
- No Production deployment or R2 mutation occurred.

## 11. Next approval gate

After reviewing this plan, the next request should be limited to one separately approved action set:

**Provisioning Step 1 proposal:** create the independent GitHub Test Repository only, configure its default-branch ruleset, and verify its isolation. Do not create GitHub Apps, Cloudflare resources, secrets, or credentials in that step.

Only after Step 1 passes should a separate proposal request approval for GitHub App creation and installation. Cloudflare resources and credentials remain a later, separately approved step.

No provisioning is authorized by this document.
