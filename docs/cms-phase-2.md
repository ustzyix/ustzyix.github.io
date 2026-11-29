# Content Management Dashboard — Phase 2

## Architecture

Phase 2 moves the dashboard UI behind a dedicated Cloudflare Worker named `ustzyix-content-studio`. It is separate from the existing `ustzyix-github-io` telemetry Worker.

- Dashboard URL: `https://ustzyix-content-studio.nearzaaaaaa007.workers.dev/admin/`
- GitHub Pages `/admin/` becomes a simple link to the protected Worker dashboard.
- The Worker serves its private dashboard assets from the `.github/cms/public/` asset directory.
- The Worker proxies only public project data and thumbnail paths from the fixed GitHub Pages origin.
- The existing Telemetry Worker, D1 database, R2 bucket, and Cron configuration are not modified.

## Authentication

The Worker uses the GitHub OAuth web application flow with the minimum `read:user` scope.

1. The Worker creates a cryptographically random OAuth `state` and PKCE verifier, derives an S256 challenge, and signs the state/verifier tuple with HMAC.
2. The state cookie is `Secure`, `HttpOnly`, `SameSite=Lax`, host-only, and expires after 10 minutes.
3. The callback validates the state cookie and exchanges the authorization code plus PKCE verifier server-side, then requests `GET https://api.github.com/user`.
4. The Worker checks the verified GitHub login against the single `CMS_ALLOWED_GITHUB_LOGIN` allowlist value.
5. Only the allowlisted account receives an HMAC-signed, eight-hour, `Secure`, `HttpOnly`, `SameSite=Lax` session cookie.
6. The GitHub OAuth access token is never returned to the browser or stored in the session.
7. Every dashboard asset request and session request revalidates the signed session and current allowlist.
8. Logout clears the session cookie.

The login and immutable numeric user ID are both checked on every request. This prevents a renamed or reassigned username from inheriting access. Changing either allowlist value invalidates sessions for the previous account. The Worker has no repository write, R2 upload, or delete endpoint in this phase.

## Required Cloudflare configuration

Set these values as Worker secrets after creating a GitHub OAuth App:

- `CMS_GITHUB_CLIENT_ID`
- `CMS_GITHUB_CLIENT_SECRET`
- `CMS_ALLOWED_GITHUB_LOGIN` — the exact GitHub login authorized to access the dashboard
- `CMS_ALLOWED_GITHUB_USER_ID` — the immutable numeric GitHub user ID for that same account
- `CMS_SESSION_SECRET` — at least 32 random bytes

The OAuth App callback URL must exactly equal:

`https://ustzyix-content-studio.nearzaaaaaa007.workers.dev/auth/callback`

Use the `read:user` scope only. Do not add repository scopes in Phase 2.

The Worker is not deploy-ready until the OAuth App exists and all four values are configured. Do not put credentials in Git, HTML, browser JavaScript, or GitHub Pages.

## Deployment boundary

This change is code and configuration only. It does not deploy the Worker, set Cloudflare secrets, merge the PR, change production R2 objects, modify telemetry, or run cleanup. Deploy the dedicated CMS Worker and verify login, rejected-account behavior, cookie flags, and protected asset responses before merging the GitHub Pages redirect.

## Validation

`test/cms-worker.test.mjs` covers session signing, expiry, tamper rejection, allowlist matching, and the read-only route boundary. `test/admin-dashboard.test.mjs` verifies that GitHub Pages no longer serves the dashboard implementation directly and that the protected Worker assets retain the existing read-only dashboard.
