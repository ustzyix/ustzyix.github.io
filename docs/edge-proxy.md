# Edge Proxy and HTTP Security Headers

## Current deployment boundary

The production site is currently served at `https://ustzyix.github.io/` by GitHub Pages. The `github.io` hostname belongs to GitHub; this repository cannot change its DNS records or place a Cloudflare Worker Route in front of that hostname.

This repository includes an optional Cloudflare Worker that proxies a separately owned hostname to the fixed GitHub Pages origin. It does not change the current GitHub Pages deployment. A domain that you control (for example, `gallery.example.com`) and a Cloudflare account are required before the Worker can receive production traffic.

The Worker is deliberately not an open proxy: its upstream is restricted to `https://ustzyix.github.io`. It accepts only GET and HEAD, preserves query strings and byte-range request headers, and does not forward browser cookies or authorization credentials.

## What the Worker adds

- `Content-Security-Policy` matching the repository's current CSP and adding response-header-only `frame-ancestors 'none'`.
- `X-Frame-Options: DENY`.
- `X-Content-Type-Options: nosniff`.
- `Referrer-Policy: strict-origin-when-cross-origin`.
- A restrictive `Permissions-Policy` for device and location capabilities not used by this static gallery.
- `Strict-Transport-Security: max-age=31536000` on HTTPS requests. `includeSubDomains` and `preload` are intentionally omitted until every relevant subdomain and operational requirement has been reviewed.

Existing origin response status, content type, cache policy, ETag, Last-Modified, and range metadata are preserved. The Worker does not globally disable caching because the gallery is a public static media archive.

The existing CSP meta element remains in place as defense in depth and for the direct GitHub Pages hostname. The response CSP is an additional, intersecting policy; it is not a replacement for testing the deployed site.

## 1. Deploy a staging Worker

1. Create or sign in to a Cloudflare account.
2. Install a current Node.js LTS release on your development machine.
3. Clone this repository and check out the branch containing this feature.
4. From the repository root, run:

   ```sh
   npx wrangler deploy --config edge/wrangler.toml
   ```

   To create a branch Preview instead of deploying the production Worker, run:

   ```sh
   npx wrangler preview --config edge/wrangler.toml
   ```

   The Wrangler config defines a separate Preview `ORIGIN_URL`; Worker Previews do not inherit production variables automatically.

5. Authenticate Wrangler when prompted and deploy the Worker.
6. Open the generated `workers.dev` URL. Verify the homepage, gallery images, video previews, and lightbox. This staging URL is for testing only; the production domain is not routed yet.

The Worker configuration uses the fixed origin `https://ustzyix.github.io`. Do not change it to a user-controlled request hostname.

## Cloudflare Workers Builds settings

If this repository is connected through **Workers & Pages → Workers Builds**, configure:

- **Root directory:** `edge`
- **Build command:** leave empty (this Worker has no compile step)
- **Deploy command:** `npx wrangler deploy`
- **Preview builds:** enabled if branch Previews are wanted
- **Preview command:** `npx wrangler preview`
- **Production branch:** `main`

If the root directory is left at the repository root instead, include `--config edge/wrangler.toml` in both Wrangler commands. Do not use `npx wrangler preview` as the production Deploy command: it creates a branch Preview, not a production deployment.

## 2. Connect a domain you own

Do not attempt to edit DNS for `ustzyix.github.io`. Use a domain or subdomain that you own, such as `gallery.example.com`.

1. Add your domain to Cloudflare and complete the registrar nameserver setup if Cloudflare asks for it.
2. In Cloudflare DNS, create a CNAME record for the chosen subdomain pointing to `ustzyix.github.io`.
3. Initially leave the record DNS-only while validating the domain and certificate path. Do not remove or change the existing GitHub Pages hostname.
4. In the GitHub repository, open **Settings → Pages** and review the custom-domain requirements before adding the hostname. Follow GitHub's domain verification guidance and wait until HTTPS is available.
5. After the hostname is configured and DNS/certificate status is healthy, enable the Cloudflare proxy for the CNAME record.
6. In Cloudflare, open **Workers & Pages → ustzyix-edge-proxy → Settings / Domains & Routes** and add a Route for the exact hostname, for example `gallery.example.com/*`, in the matching zone.
7. Keep `ustzyix.github.io` as the fixed Worker origin. Do not configure a route for `ustzyix.github.io/*`.

Cloudflare Workers Routes require a proxied DNS record in the zone. A route is not active merely because the Worker was deployed. Review Cloudflare's current route setup documentation before changing DNS.

## 3. Verify the production response

Replace the example hostname with the domain you own:

```sh
curl -sSI https://gallery.example.com/
curl -sSI https://gallery.example.com/assets/js/main.js
curl -sSI https://gallery.example.com/videos/preview/007.END.preview.mp4
```

Confirm the responses include:

- `content-security-policy` with `frame-ancestors 'none'`
- `x-frame-options: DENY`
- `x-content-type-options: nosniff`
- `referrer-policy: strict-origin-when-cross-origin`
- `strict-transport-security: max-age=31536000`

Also verify that the HTML, CSS, ES modules, images, and video byte-range requests work through the custom hostname. Check that cache headers and ETags remain present. Compare the custom hostname with `https://ustzyix.github.io/` during rollout.

## Rollback

If the custom hostname fails, remove or disable the Worker Route first, then turn the DNS record back to DNS-only while diagnosing the issue. The original `https://ustzyix.github.io/` GitHub Pages URL remains the fallback and is not modified by this feature.

Do not enable `includeSubDomains` or HSTS preload as a quick fix. Those settings can affect other hostnames and require a separate domain-wide review.

## Validation

The Worker logic is dependency-free and covered by Node's built-in test runner:

```sh
node --test test/edge-proxy.test.mjs
node --test test/*.test.mjs
```

These tests validate proxy routing, request-header filtering, status/range preservation, origin restrictions, and response headers. They do not deploy Cloudflare resources or prove the live DNS, TLS, WAF, cache, or Worker Route configuration. Those checks must be performed after the domain owner completes the dashboard setup.
