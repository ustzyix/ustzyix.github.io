# Content Studio — Phase 5: Content Management and Publishing

## Scope

Phase 5 adds structured editing for the registered project data modules and a GitHub-backed publishing workflow.

- Authenticated Content Editor reads the current main snapshot.
- The editor supports project title, subtitle, year, and the project's photos records.
- Media records are edited as JSON data, not executable JavaScript.
- The editor can select an existing uploaded object from the Image Manager or Video Manager and inserts the exact R2 key filename into the project record.
- Before publishing, the Worker checks that every newly added media reference exists in the matching R2 folder (`images/` or `videos/`). Existing references are retained without requiring a new upload.
- The Worker parses a restricted JavaScript data-module format and validates project paths, filenames, media extensions, field sizes, and list limits.
- Publishing creates a dedicated branch, one commit containing the updated data/projects.js and selected data/<project-id>.js, and a Draft Pull Request against main.
- No direct write to main, no automatic merge, no automatic Worker deployment, and no R2 object mutation are part of this phase.

## GitHub App requirement

The existing GitHub OAuth application only authenticates the administrator and requests read:user. It is not used for repository writes.

Create a separate GitHub App for Content Studio and install it on only ustzyix/ustzyix.github.io.

Required repository permissions:

| Permission | Access |
|---|---|
| Metadata | Read-only (required by GitHub) |
| Contents | Read and write |
| Pull requests | Read and write |

Do not grant Actions, Administration, Secrets, Deployments, or other permissions for this workflow.

Configure these values on the ustzyix-content-studio Worker:

| Variable | Type | Purpose |
|---|---|---|
| CMS_GITHUB_APP_ID | Plain variable | GitHub App ID |
| CMS_GITHUB_INSTALLATION_ID | Plain variable | Installation ID for the repository installation |
| CMS_GITHUB_APP_PRIVATE_KEY | Secret | Private key downloaded from the GitHub App settings |

The Worker accepts an RSA private key PEM (BEGIN RSA PRIVATE KEY) or PKCS#8 PEM (BEGIN PRIVATE KEY). Store the private key only as a Cloudflare Worker secret. Never put it in this repository, dashboard HTML/JavaScript, browser storage, or chat.

The App installation token is created server-side for each publishing operation and is never returned to the browser. The requested token permissions are limited to contents: write and pull_requests: write.

## Publishing transaction

1. The authenticated editor reads the main branch SHA and project data.
2. On submit, the Worker checks that main still matches the editor's base SHA. A stale editor receives HTTP 409 and must reload.
3. The Worker validates the submitted JSON records and confirms that the project is registered and its data path is exactly data/<project-id>.js.
4. The Worker obtains a short-lived installation token from the GitHub App.
5. It reads the current project registry and selected data module at the verified base SHA.
6. It creates new Git blobs, a Git tree, and a commit whose parent is the verified main commit.
7. It creates a new branch pointing to that commit and opens a Draft Pull Request against main.
8. GitHub Actions and a human review remain required. Merge is a separate authorized action and GitHub Pages deployment is a separate outcome to verify.

If a failure occurs after the branch is created but before the Pull Request is opened, an orphan branch may remain for manual inspection. The Worker never falls back to writing main.

## Data-module parser and validation

The parser accepts only object/array literals, strings, finite numbers, booleans, null, comments, and trailing commas in the existing export forms:

- export const GALLERY = { ... };
- export default { ... };

Function calls, expressions, imports, templates, duplicate keys, prototype-related keys, and unsupported syntax are rejected. The serializer writes JSON-compatible values back as a JavaScript data module.

The editor currently targets the existing registered projects whose data paths follow data/<project-id>.js. It edits project metadata and photos entries while preserving other top-level project detail fields. Newly added media filenames must resolve to existing R2 objects, so a CMS upload can be attached to a project before the content change is proposed. It does not edit arbitrary repository files, generated manifests, generated thumbnails, video derivatives, or site templates.

## Validation and safety

- Unit tests cover the current projects.js, archive-01.js, and videos-01.js formats, round-trip serialization, scoped updates, and invalid data rejection.
- Worker endpoints require the existing authenticated session, exact Worker Origin, and X-CMS-Request: 1 for publishing.
- Request size is capped.
- The editor disables repeat submission after creating a Draft PR until it reloads the current main snapshot.
- No test uploads, R2 deletes, D1 writes, telemetry changes, merges, or deployments are part of this phase.

## Operational setup status

The GitHub App variables are not committed to wrangler.toml. They must be configured as Cloudflare Worker variables/secrets by the account owner before the publishing endpoint can create Draft PRs. Until then, the endpoint returns HTTP 503 and no repository write is attempted.
