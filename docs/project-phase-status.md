# Project Phase Status

Last reviewed: 2026-11-29

This file tracks implementation, repository delivery, and live verification separately. A source file existing in GitHub does not by itself prove production readiness.

| Phase | Scope | GitHub delivery | Current status |
|---|---|---|---|
| 1 | Client Telemetry architecture and privacy-first client instrumentation | Implementation files present on default branch | Implemented; client remains opt-in and disabled |
| 2 | Edge collector, aggregate storage contract, diagnostics dashboard, retention logic | Implementation and tests present on default branch | Implemented; production end-to-end ingestion still requires Phase 4 verification |
| 3 | Cloudflare D1 and Rate Limiting bindings | PR #36 changes are present on default branch | Merged per project owner confirmation; live Worker settings and D1 schema objects independently verified read-only |
| 4 | Production API connectivity, CORS/origin design, security and browser verification | Branch `phase-4/telemetry-worker-api-connectivity` | In progress; cross-origin API integration proposed; collection remains disabled |
| 5 | Deployment, Cron, Observability and retention verification | Cron handler and deployment-audit workflow exist | Pending next scheduled Cron log and end-to-end evidence |

## GitHub delivery policy

- Deliver every phase through its own feature branch and Pull Request.
- Include implementation, tests, validation updates, and documentation.
- Merge only after review and passing checks.
- Production deployment and production data/schema mutation require separate explicit authorization.
- Phase 5 records evidence and closes acceptance; it is not a catch-up upload for Phases 1–4.

## Phase 1 and Phase 2 evidence

The implementation files for Phases 1 and 2 already exist on the default branch. Their original historical phase-specific PRs and formal acceptance records were not established by the recent audit. Do not fabricate historical PR references or retroactive test results. This status records their repository presence and the remaining production acceptance separately.

## Phase 3 verification

Read-only Cloudflare inspection confirmed:
- Worker settings include `TELEMETRY_DB` and `RATE_LIMITER`.
- The D1 database contains `telemetry_daily` and `telemetry_daily_day_idx`.
- The schema inspection query made no database changes.

The proposed Rate Limiting policy is 60 requests per 60 seconds. Client collection remains disabled until Phase 4 review and browser checks are complete.

## Phase 4 exit criteria

- [ ] Confirm the Worker API origin responds correctly.
- [ ] Verify preflight for collector POST and dashboard GET.
- [ ] Verify exact-origin CORS policy and rejection of other origins.
- [ ] Verify CSP permits only the intended Worker API origin.
- [ ] Run automated telemetry tests and repository validation.
- [ ] Merge the Phase 4 PR after passing checks.
- [ ] Obtain separate authorization before deploying any Worker changes.
- [ ] Keep client collection disabled until a reviewed end-to-end test is complete.

## Phase 5 exit criteria

- [ ] Verify a scheduled Cron invocation log after its due time.
- [ ] Confirm cleanup completion or record a failure without manually invoking cleanup.
- [ ] Verify deployment version corresponds to the intended merged source.
- [ ] Record aggregate-only dashboard verification without exposing raw payloads.
