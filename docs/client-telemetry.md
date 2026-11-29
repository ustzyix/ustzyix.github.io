# Client Telemetry and Runtime Diagnostics

## Deployment and readiness

Client collection remains **disabled by default** in `index.html`. Do not change the meta value to `enabled` until Phase 4 has passed its browser/API checks and the privacy review is approved.

The public site is hosted at `https://ustzyix.github.io`. The telemetry API uses the Worker origin `https://ustzyix-github-io.nearzaaaaaa007.workers.dev`; the site calls it cross-origin. No custom domain is required for this API design.

The Phase 3 configuration is present on the default branch. A read-only Cloudflare Worker Settings inspection confirmed:
- `TELEMETRY_DB` bound to D1 database `ustzyix-telemetry` (`64a53c28-ee14-4d53-934a-7f8d71349ae0`).
- `RATE_LIMITER` bound with a limit of 60 per 60 seconds and namespace ID `2026112901`.
- `TELEMETRY_ADMIN_TOKEN` remains a secret binding; its value is never read or displayed.

A read-only D1 `sqlite_master` query confirmed the `telemetry_daily` table and `telemetry_daily_day_idx` index exist. The query returned zero database writes. This verifies the schema objects, not end-to-end event ingestion.

## Cross-origin API contract

The browser API origin is `https://ustzyix-github-io.nearzaaaaaa007.workers.dev`. Both the client collector and Diagnostics dashboard use this fixed origin.

The Worker allows only the exact browser origin `https://ustzyix.github.io`. It supports preflight `OPTIONS` for:
- `POST /__telemetry/v1/events` with `Content-Type`.
- `GET /__telemetry/v1/summary` with `Authorization`.

Allowed request headers are `Authorization` and `Content-Type`. Credentials are omitted; wildcard origins are not used. Requests carrying a different Origin are rejected. The site's CSP `connect-src` allowlists only its own origin and the specific Worker API origin.

The Worker API origin must remain HTTPS. If the Worker hostname changes, update the client endpoint, dashboard endpoint, and CSP together in one reviewed change.

## Data contract

The client may emit only:
- `runtime_error`
- `unhandled_rejection`
- `media_error`
- `project_load_error`
- sampled `web_vital` values (LCP, CLS, INP)

Each event contains a project ID from a fixed allowlist, event type, optional metric name, and numeric metric value. It does not include full URLs, query strings, fragments, filenames, exception messages, stack traces, referrers, cookies, visitor IDs, IP addresses, or user-agent strings. The queue is memory-only, bounded, and dropped if delivery fails. Web Vitals are sampled at 25%.

The Worker validates the event schema and writes daily aggregates only. The request IP is used transiently to derive a rate-limit key and is not stored in D1. Configure Cloudflare platform logging and retention separately; application code cannot control provider-level operational logs.

## Collector and binding setup

The Cloudflare Worker is `ustzyix-github-io`.

1. D1 database `ustzyix-telemetry` is bound as `TELEMETRY_DB`; its table and index were confirmed by read-only inspection.
2. Rate Limiting is bound as `RATE_LIMITER`, configured for 60 requests per 60 seconds per derived client key.
3. Worker secret `TELEMETRY_ADMIN_TOKEN` must remain configured with a long random value. Never put it in source control.
4. The collector endpoint is `/__telemetry/v1/events` on the Worker API origin.
5. Verify browser preflight, accepted event aggregation, protected summary access, and scheduled retention before enabling the client meta flag.

If a required binding is absent, the collector fails closed with HTTP 503. It does not fall back to storing raw events.

## Diagnostics dashboard

Open `https://ustzyix.github.io/diagnostics/`. Enter the admin token to request the last 30 days of aggregate rows from the Worker API. The dashboard omits ambient credentials, does not persist the token, and clears the field after the request. The summary endpoint requires `Authorization: Bearer …`. The API returns aggregate rows only, never raw event payloads.

## Retention

The application retention policy is **90 days**. The Cloudflare Cron Trigger runs daily at **03:23 UTC** (10:23 Thailand time) and executes:

```sql
DELETE FROM telemetry_daily WHERE day < ?;
```

The parameter is the UTC calendar date 90 days before the scheduled run. Rows on the cutoff date remain; older rows are deleted. The job logs only the cutoff date and number of deleted aggregate rows. It does not log event payloads, tokens, or client identifiers. No manual cleanup should be used as a test.

The Diagnostics dashboard's 30-day query window is separate from the 90-day storage-retention policy. Cloudflare platform logs and account-level retention are separate controls.

## Validation

```sh
node --test test/telemetry.test.mjs
node scripts/validate-telemetry.mjs
```

These tests validate application behavior. They do not deploy the Worker, change production data, enable client collection, or prove the next scheduled Cron invocation has completed.
