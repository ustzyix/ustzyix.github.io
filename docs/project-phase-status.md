# Project Phase Status

Last reviewed: 2026-11-29

This record separates **implementation**, **repository merge**, **production deployment**, and **production verification**. A merged PR or deployed Worker version does not by itself prove that every live API path, scheduled task, or dashboard workflow passed acceptance.

## Phase status

| Phase | Scope | Repository / production evidence | Current status |
|---|---|---|---|
| 1 | Privacy-first client telemetry instrumentation | `assets/js/telemetry.js`, `index.html`, `docs/client-telemetry.md` | Implementation exists. Client collection remains explicitly disabled in `index.html`. Historical phase-specific acceptance evidence is not established by this audit. |
| 2 | Collector, aggregate storage contract, diagnostics dashboard, retention logic | `edge/telemetry.mjs`, `edge/telemetry-schema.sql`, `edge/worker.mjs`, `diagnostics/`, telemetry tests | Implementation exists. D1 table and live bindings are present; operational acceptance remains incomplete. |
| 3 | Cloudflare D1 and Rate Limiting bindings | `edge/wrangler.toml`, `scripts/validate-telemetry.mjs`, live Worker settings | PR #36 was merged. Read-only inspection confirmed `TELEMETRY_DB`, `RATE_LIMITER`, and the `telemetry_daily` table. |
| 4 | Production API connectivity, CORS/origin design, authentication, and Worker deployment | PR #38, merge commit `8e4b5f97246daa3827c2f75b992cad63f4b27c34`; deployed Worker Version 23 | Implementation merged and deployed source verified. Live browser/API acceptance is still partial; keep client collection disabled. |
| 5 | Deployment evidence, Cron execution, Observability, retention, and operational acceptance | Worker Version 23, Cron schedule `23 3 * * *`, `edge/worker.mjs` scheduled handler | In progress / not accepted. Cron is configured, but successful execution log and end-to-end retention evidence are not confirmed. |

## Phase 3 — bindings and storage

- PR #36 merged the D1 and Rate Limiting binding configuration.
- Read-only inspection of the live Worker confirmed:
  - D1 binding: `TELEMETRY_DB`
  - Rate Limiting binding: `RATE_LIMITER` (namespace `2026112901`, configured at 60 requests per 60 seconds)
  - D1 database: `ustzyix-telemetry`
  - Table: `telemetry_daily`
- The live D1 aggregate query returned zero rows at the time of inspection. No telemetry test event was submitted during that check.
- These checks establish that the bindings and table exist; they do not establish successful end-to-end event ingestion.

## Phase 4 — merged and deployed implementation

### Repository delivery

- PR #38: [feat(telemetry): connect GitHub Pages to secured Worker API](https://github.com/ustzyix/ustzyix.github.io/pull/38)
- Merge commit: `8e4b5f97246daa3827c2f75b992cad63f4b27c34`
- The PR's Runtime Tests workflow completed successfully on the PR head commit. Do not interpret that run as a separate CI run on the merge commit.

### Production Worker evidence

A read-only Cloudflare inspection after the merge found:

- Worker: `ustzyix-github-io`
- Deployment ID: `c707ffe1-07fc-4405-92c9-73e140b9c1b4`
- Version ID: `8f970f29-5f32-492b-bb72-7865b4594fea`
- Version number: `23`
- Traffic allocation: `100%`
- Created: `2026-11-29T05:18:43Z`
- Source label: `wrangler`

The deployment appeared approximately 37 seconds after PR #38 was merged. Its trigger was not established by this audit, and the assistant did not deploy it. The deployed version's source was inspected read-only and contained the Phase 4 API routes and exact-origin CORS implementation.

The deployed Worker settings also showed `ORIGIN_URL`, the `TELEMETRY_ADMIN_TOKEN` secret binding, `TELEMETRY_DB`, and `RATE_LIMITER`. Secret values are intentionally not recorded here.

### Phase 4 verification still outstanding

The following live checks have **not** been completed successfully:

- Real browser OPTIONS preflight for the events endpoint.
- Real browser OPTIONS preflight for the summary endpoint.
- Live Summary API request without a Bearer token returning the expected unauthorized response.
- Live authenticated Summary API request using a valid token.
- Successful Diagnostics dashboard query against the live API.

Attempts to perform direct HTTP checks through the available integration did not provide a usable network response. Therefore, source-level CORS and authentication behavior plus deployed source inspection are confirmed, but live HTTP behavior remains unverified.

Client telemetry remains disabled. No test POST was sent and no D1 write was performed.

## Phase 5 — operational verification

The live Worker has the Cron expression `23 3 * * *` (03:23 UTC / 10:23 Thailand time). The scheduled handler invokes the 90-day retention routine and logs the cutoff date and deleted-row count on success.

Read-only Observability queries for the relevant time windows returned zero matching events, including an unfiltered query. This means the queried log evidence was unavailable; it does **not** prove that Cron failed or that the handler did not run.

Phase 5 acceptance requires:

- [ ] Obtain a confirmed Cron invocation or successful retention log.
- [ ] Verify the expected cutoff calculation and logged result without manually triggering cleanup against production.
- [ ] Complete the real browser CORS preflight checks.
- [ ] Verify Summary API authentication and a valid authenticated summary request.
- [ ] Verify the Diagnostics dashboard end to end.
- [ ] Review Observability availability, retention, and alerting.
- [ ] Record evidence and update this document only after each check is observed.

Do not submit a production test event, manually run retention cleanup, mutate D1, change Worker settings, or deploy Worker code as part of verification without separate explicit authorization.

## GitHub delivery and production safety policy

- Deliver repository changes through a feature branch and Pull Request.
- Review CI and the exact diff before merging.
- Treat merging to `main`, GitHub Pages publication, and Cloudflare Worker deployment as distinct events.
- A merge does not authorize a Worker deployment.
- Production data/schema mutations and destructive operations require separate explicit authorization.
- Never use production deletion or retention cleanup as a test.
- Do not enable client telemetry until live API behavior, privacy messaging, and operational controls are accepted.

## Historical phase clarification

Phase 1 and Phase 2 implementation files are present in the repository. Their historical delivery as separate phase PRs and their formal acceptance records have not been established by this status audit. This document therefore distinguishes implementation presence from formal phase acceptance rather than retroactively claiming completion.
