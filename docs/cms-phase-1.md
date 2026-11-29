# Content Management Dashboard — Phase 1

## Scope

Phase 1 adds a read-only Content Studio at `/admin/` that consumes the existing project registry and project data modules. It does not change the public gallery runtime, content files, R2 objects, Worker configuration, or production telemetry.

## Current capabilities

- Overview counts registered projects and declared media entries.
- Projects view lists the records from `data/projects.js`.
- Project detail loads each project's declared data module.
- Media Library lists image and video entries declared by those modules.
- Search filters projects and media locally.
- The interface is responsive and uses same-origin static assets.

## Security boundary

GitHub Pages is public hosting. A static page cannot enforce a single-GitHub-account restriction or securely authenticate a user. Therefore this Phase 1 dashboard is intentionally read-only and displays only content already public on the website.

**Single-account access control is not implemented in Phase 1.** Phase 2 must add a server-verified GitHub OAuth/App flow and a dedicated CMS Worker before any write operation, upload authorization, repository mutation, or private administrative data is introduced. Never place GitHub tokens, OAuth client secrets, R2 credentials, or private keys in browser JavaScript.

## Deferred capabilities

- Authentication and single-account allowlist: Phase 2.
- Server-side GitHub branch/commit/Pull Request operations: Phase 2 and Phase 5.
- R2 upload authorization and media writes: Phase 3 and Phase 4.
- Publishing workflow and CI status: Phase 5.

## Validation

The dashboard is covered by `test/admin-dashboard.test.mjs`, which checks its static entry point, data-module integration, read-only boundary, and absence of credential or mutation primitives.
