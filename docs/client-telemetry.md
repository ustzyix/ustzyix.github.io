# Client Telemetry and Runtime Diagnostics

## Current deployment state

Client collection is **disabled by default** in `index.html`. The browser module returns before installing listeners unless the `client-telemetry` meta content is explicitly changed from `disabled` to `enabled`. Keep it disabled until the live API, dashboard, privacy notice, and operational controls have passed acceptance.

The public website is hosted by GitHub Pages at `https://ustzyix.github.io/`. The telemetry API is a separate Cloudflare Worker service; it does not proxy the public website.

### Phase 3 and Phase 4 deployment evidence

PR #36 introduced the D1 and Rate Limiting bindings. Read-only inspection of the live Worker confirmed:

- Worker: `ustzyix-github-io`
- D1 binding: `TELEMETRY_DB`
- Rate Limiting binding: `RATE_LIMITER`
- D1 database: `ustzyix-telemetry`
- D1 table: `telemetry_daily`
- Rate limit configuration: namespace `2026112901`, 60 requests per 60 seconds
- Secret binding: `TELEMETRY_ADMIN_TOKEN` (the secret value is not documented)

PR #38 was merged to `main` with merge commit `8e4b5f97246daa3827c2f75b992cad63f4b27c34`. A subsequent read-only inspection found Worker Version 23 receiving 100% traffic:

- Deployment ID: `c707ffe1-07fc-4405-92c9-73e140b9c1b4`
- Version ID: `8f970f29-5f32-492b-bb72-7865b4594fea`
- Created: `2026-11-29T05:18:43Z`

The deployment appeared shortly after the PR merge, but its trigger was not established by this audit. The assistant did not deploy it. The deployed version source was inspected and contained the Phase 4 API routes and exact-origin CORS implementation.

The live D1 aggregate query returned zero rows at the time of inspection. This is consistent with no test event having been submitted during the verification; it is not proof of successful ingestion.

## API endpoints and security model

The Worker API origin is:

`https://ustzyix-github-io.nearzaaaaaa007.workers.dev`

- Event ingestion: `POST /__telemetry/v1/events`
- Aggregate summary: `GET /__telemetry/v1/summary`

The browser client and Diagnostics dashboard call the Worker origin directly.

### CORS

The deployed source implements exact-origin CORS for `https://ustzyix.github.io`. The preflight policy is intentionally narrow:

- Events endpoint: POST with the Content-Type request header.
- Summary endpoint: GET with the Authorization request header.
- Credentialed CORS is not enabled.
- The Worker API origin is explicitly allowed by the site's and dashboard's CSP.

CORS is a browser cross-origin policy, **not authentication**. A permitted Origin does not prove the caller is trusted. The Summary API separately requires a Bearer token.

The source and deployed Worker version have been inspected, but real browser OPTIONS preflight requests have not yet been confirmed successfully.

### Summary authentication

The Summary endpoint requires:

`Authorization: Bearer <TELEMETRY_ADMIN_TOKEN>`

The dashboard sends the token in the Authorization header and clears the token input after the request. It does not persist the token. Never place the token in source control, URLs, screenshots, or this documentation.

The expected unauthorized behavior for a request without a token and the successful authenticated response have not yet been confirmed by a live HTTP test.

## Data contract and privacy

The client may emit only:

- `runtime_error`
- `unhandled_rejection`
- `media_error`
- `project_load_error`
- sampled `web_vital` values (LCP, CLS, INP)

Each event contains a project ID from a fixed allowlist, event type, optional metric name, and numeric metric value. It does not include full URLs, query strings, fragments, filenames, exception messages, stack traces, referrers, cookies, visitor IDs, IP addresses, or user-agent strings. The queue is memory-only, bounded, and dropped if delivery fails. Web Vitals are sampled at 25%.

The Worker validates the event schema and writes daily aggregates only. The request IP is used transiently to derive a rate-limit key and is not stored in D1. The Diagnostics endpoint returns aggregate rows only; it does not expose raw event payloads.

Cloudflare platform logs and account-level retention are separate from application-level D1 retention and must be reviewed independently.

## Collector configuration

The production Worker has the following bindings/configuration confirmed by read-only inspection:

- `ORIGIN_URL`: `https://ustzyix.github.io`
- `TELEMETRY_DB`: D1 binding to `ustzyix-telemetry`
- `RATE_LIMITER`: Rate Limiting binding, namespace `2026112901`
- `TELEMETRY_ADMIN_TOKEN`: secret binding present; value intentionally omitted

The D1 `telemetry_daily` table was confirmed through read-only schema inspection. No D1 write was performed during the verification described here.

If a required binding is unavailable at runtime, the collector is designed to fail closed rather than silently storing raw event payloads.

## Diagnostics dashboard

Open `https://ustzyix.github.io/diagnostics/`.

The dashboard requests the aggregate summary from the Worker API using the Bearer token. It does not persist the token and clears the input after the request. The dashboard source is implemented, but a complete live authenticated dashboard request has not yet been verified. Do not interpret the presence of the page or its source code as proof that the production API round trip works.

## Retention and Cron

**Retention period: 90 days. Scheduled cleanup: daily at 03:23 UTC (Cron expression: `23 3 * * *`).**

The application retention policy is **90 days**. The live Worker has the Cron expression:

- Cron: `23 3 * * *`
- UTC: 03:23 daily
- Thailand: 10:23 daily

The scheduled handler invokes the retention routine, which deletes aggregate rows older than the cutoff using a parameterized statement:

```sql
DELETE FROM telemetry_daily WHERE day < ?;
```

Rows on the cutoff date remain; rows earlier than the cutoff date are eligible for deletion. The success log is designed to include the cutoff date and deleted-row count, not event payloads, tokens, or client identifiers.

The Cron schedule and handler are confirmed. However, read-only Observability queries over the inspected windows returned zero matching events, including an unfiltered query. A successful Cron execution log is therefore **not yet confirmed**. Lack of a matching log is not proof that the job failed.

Do not manually invoke retention cleanup against production as a test. Do not delete production rows to manufacture a verification result.

The Diagnostics dashboard's 30-day query window is separate from the 90-day storage-retention policy.

## Verification status and remaining acceptance work

| Check | Current evidence | Status |
|---|---|---|
| Worker Phase 4 source deployed | Version 23 source inspected; 100% traffic | Confirmed |
| Exact-origin CORS implementation | Source and deployed version inspected | Implemented; live preflight pending |
| D1 binding and table | Live binding and `telemetry_daily` table inspected | Confirmed |
| Rate Limiting binding | Live binding inspected | Confirmed |
| Summary Bearer authentication | Source implementation inspected | Implemented; live unauthorized/authenticated requests pending |
| Diagnostics dashboard | Source and page exist | Live API round trip pending |
| Cron schedule and handler | Schedule and source handler inspected | Confirmed |
| Cron successful execution log | No matching events in queried Observability windows | Unconfirmed |
| End-to-end event ingestion | No test POST submitted; aggregate query had zero rows | Not tested |

No test event POST, D1 write, manual retention execution, destructive operation, or Worker deployment was performed during the verification described here.

## Local validation

```sh
node --test test/telemetry.test.mjs
node scripts/validate-telemetry.mjs
```

These tests validate application behavior and repository policy. They do not prove live browser CORS behavior, successful API authentication, a working dashboard round trip, Cron execution, or provider-side logging and retention.

Keep client collection disabled until the outstanding production checks have been completed and explicitly accepted.
