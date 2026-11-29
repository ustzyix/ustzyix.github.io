# Client Telemetry and Runtime Diagnostics

## Deployment state

Client collection is **disabled by default** in `index.html`. The browser module returns before installing listeners unless the `client-telemetry` meta content is explicitly changed from `disabled` to `enabled`. Do not enable it until the Worker route, D1 database, rate-limit binding, admin secret, privacy notice, and retention policy are configured and reviewed.

The current production host is GitHub Pages. It cannot run the collector on `ustzyix.github.io`. The existing optional Cloudflare edge Worker requires a domain you control and a matching route. Until that prerequisite is met, telemetry POSTs have no production endpoint.

## Data contract

The client may emit only:
- `runtime_error`
- `unhandled_rejection`
- `media_error`
- `project_load_error`
- sampled `web_vital` values (LCP, CLS, INP)

Each event contains a project ID from a fixed allowlist, event type, optional metric name, and numeric metric value. It does not include full URLs, query strings, fragments, filenames, exception messages, stack traces, referrers, cookies, visitor IDs, IP addresses, or user-agent strings. The queue is memory-only, bounded, and dropped if delivery fails. Web Vitals are sampled at 25%.

The Worker validates the event schema and writes daily aggregates only. The request IP is used transiently to derive a rate-limit key and is not stored in D1. Configure Cloudflare platform logging and retention separately; application code cannot control provider-level operational logs.

## Collector setup (not deployed)

1. Create a D1 database in the Cloudflare account.
2. Apply `edge/telemetry-schema.sql`.
3. Bind the D1 database as `TELEMETRY_DB` to the existing `ustzyix-edge-proxy` Worker.
4. Configure a Cloudflare Rate Limiting binding named `RATE_LIMITER` (recommended starting policy: 60 requests per minute per derived client key).
5. Add Worker secret `TELEMETRY_ADMIN_TOKEN` with a long random value. Never put it in source control.
6. Route the custom domain you control through the existing Worker. The collector endpoint is same-origin: `/__telemetry/v1/events`.
7. Verify POST, rate limits, D1 aggregation, and protected summary access on staging before enabling the meta flag.

If any required binding is absent, the collector fails closed with HTTP 503. It never silently falls back to storing raw events.

## Diagnostics dashboard

Open `/diagnostics/` on the configured custom domain. Enter the admin token to request the last 30 days of aggregate rows. The dashboard does not persist the token; it clears the field after the request. The summary endpoint requires `Authorization: Bearer …`.

## Retention and deletion

The schema stores daily aggregates, not individual event records. Choose and document a retention period before production enablement. A scheduled D1 cleanup job should delete rows older than the approved period; do not enable collection until that operational policy exists. The 30-day dashboard query window is not a storage-retention policy.

## Validation

```sh
node --test test/telemetry.test.mjs
node scripts/validate-telemetry.mjs
```

These tests validate application behavior only. They do not create Cloudflare resources, deploy the Worker, configure a custom domain, or verify provider-side logging and retention.
