# Client Telemetry and Runtime Diagnostics

## Deployment state

Client collection is **disabled by default** in `index.html`. The browser module returns before installing listeners unless the `client-telemetry` meta content is explicitly changed from `disabled` to `enabled`. Do not enable it until the Worker route, D1 database, rate-limit binding, admin secret, privacy notice, and retention policy are configured and reviewed.

The public site is hosted on GitHub Pages. The Cloudflare Worker `ustzyix-github-io` is deployed, but a read-only inspection of its live settings found `ORIGIN_URL` and `TELEMETRY_ADMIN_TOKEN` only; the `TELEMETRY_DB` and `RATE_LIMITER` bindings were absent at the time of inspection. The D1 database `ustzyix-telemetry` exists at account level. Its schema-application state has not yet been verified.

The Phase 3 branch now declares both bindings in `edge/wrangler.toml`. This is a proposed repository configuration, not proof that the live Worker has received those bindings. Do not treat the configuration as active until the PR is reviewed, the Rate Limiting namespace ID is confirmed unique in the Cloudflare account, and a separately authorized deployment is completed.

The API uses the Worker origin `https://ustzyix-github-io.nearzaaaaaa007.workers.dev`. The browser client and Diagnostics dashboard call this origin directly; the Worker accepts browser requests only from the exact origin `https://ustzyix.github.io`. CORS preflight is limited to POST with Content-Type for event ingestion and GET with Authorization for the aggregate summary. Credentials are not enabled, and the API origin is explicitly allowlisted by the site and dashboard Content Security Policies. This is an API-only cross-origin connection; it does not route or proxy the public website through Cloudflare.

## Data contract

The client may emit only:
- `runtime_error`
- `unhandled_rejection`
- `media_error`
- `project_load_error`
- sampled `web_vital` values (LCP, CLS, INP)

Each event contains a project ID from a fixed allowlist, event type, optional metric name, and numeric metric value. It does not include full URLs, query strings, fragments, filenames, exception messages, stack traces, referrers, cookies, visitor IDs, IP addresses, or user-agent strings. The queue is memory-only, bounded, and dropped if delivery fails. Web Vitals are sampled at 25%.

The Worker validates the event schema and writes daily aggregates only. The request IP is used transiently to derive a rate-limit key and is not stored in D1. Configure Cloudflare platform logging and retention separately; application code cannot control provider-level operational logs.

## Collector setup

The Cloudflare Worker is configured as `ustzyix-github-io`.

1. The D1 database `ustzyix-telemetry` exists. Confirm whether `edge/telemetry-schema.sql` has been applied before enabling collection or relying on retention cleanup.
2. Bind the D1 database as `TELEMETRY_DB` to the Worker. The Phase 3 branch declares this binding using the existing database ID.
3. Configure a Cloudflare Rate Limiting binding named `RATE_LIMITER` (proposed starting policy: 60 requests per 60 seconds per derived client key). The proposed namespace ID in the branch must be confirmed unique within the Cloudflare account before merge/deployment.
4. Keep Worker secret `TELEMETRY_ADMIN_TOKEN` configured with a long random value. Never put it in source control.
5. Keep the API reachable at the configured Worker origin. The collector endpoint is `https://ustzyix-github-io.nearzaaaaaa007.workers.dev/__telemetry/v1/events`; the summary endpoint is `https://ustzyix-github-io.nearzaaaaaa007.workers.dev/__telemetry/v1/summary`. Do not assume the GitHub Pages hostname is routed through the Worker.
6. Verify POST, rate limits, D1 aggregation, protected summary access, and scheduled retention on staging before enabling the meta flag.

If any required binding is absent, the collector fails closed with HTTP 503. It never silently falls back to storing raw events.

## Diagnostics dashboard

Open `https://ustzyix.github.io/diagnostics/`. The page sends the summary request to the Worker API origin using `Authorization: Bearer …`. The dashboard does not persist the token and clears the field after the request. The summary endpoint returns aggregate rows only. The Worker CORS policy allows the exact GitHub Pages origin and the Authorization header; it does not enable credentialed requests.

## Retention and deletion

The database stores daily aggregate rows, not individual event records. The application retention policy is **90 days**. A Cloudflare Cron Trigger runs every day at **03:23 UTC** (10:23 Thailand time) and executes a parameterized D1 deletion:

```sql
DELETE FROM telemetry_daily WHERE day < ?;
```

The parameter is the UTC calendar date 90 days before the scheduled run. Rows on the cutoff date remain; rows with an earlier date are deleted. The job logs only the cutoff date and number of deleted aggregate rows. It does not log event payloads, tokens, or client identifiers. If D1 is unavailable, the scheduled invocation fails and Cloudflare records the invocation error; it does not change collection behavior.

The Diagnostics dashboard's 30-day query window is separate from the 90-day storage-retention policy. Cloudflare platform logs and account-level retention are separate controls and must be reviewed in Cloudflare settings.

## Validation

```sh
node --test test/telemetry.test.mjs
node scripts/validate-telemetry.mjs
```

These tests validate application behavior and CORS policy only. They do not create Cloudflare resources, deploy the Worker, apply the D1 schema, verify live cross-origin requests, or verify provider-side logging and retention. Keep client collection disabled until the updated Worker is separately deployed and its API endpoints are verified.
