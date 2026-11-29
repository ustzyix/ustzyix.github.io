# Content Management Dashboard — Phase 3: Image Manager

## Scope

Phase 3 adds authenticated inventory and additive image uploads to the dedicated `ustzyix-content-studio` Worker. It uses the existing Cloudflare R2 bucket `ustzyix-media` and its current public development origin.

- Dashboard: `/admin/`
- Inventory API: `GET /api/media/images`
- Upload API: `POST /api/media/images`
- Delete API: `DELETE /api/media/images?key=<object-key>` (CMS-owned objects only)
- R2 binding: `MEDIA_BUCKET`
- Object prefix: `images/`
- Public origin: `https://pub-136d21b0407849eb8991fe8b9088aebe.r2.dev/`

The CMS Worker remains separate from the existing `ustzyix-github-io` telemetry Worker. No telemetry Worker, D1 database, Cron trigger, GitHub repository media file, or existing R2 object is changed by this code change.

## Image inventory

The authenticated inventory endpoint lists R2 objects under `images/` in pages of up to 100. It returns only image key, display name, size, upload timestamp, public URL, and a boolean indicating whether the object is eligible for CMS deletion. It does not expose object bodies or raw custom metadata.

## Upload policy

- Allowed formats: JPEG, PNG, WebP, GIF, and AVIF.
- Maximum file size: 10 MB.
- The Worker validates the declared MIME type against file signature bytes.
- SVG and unknown formats are rejected.
- The Worker uses the sanitized original filename as the R2 object key under `images/`; the browser cannot choose an arbitrary object key.
- If the filename already exists, the Worker appends a numeric suffix (for example, `1000041493-2.jpg`) instead of overwriting.
- The original filename is also retained in custom metadata for display and audit purposes.
- Filename sanitization removes path components and control characters, preserves Unicode letters and numbers, and uses the verified file signature to choose the stored extension.
- R2 conditional writes use `If-None-Match: *` so concurrent uploads cannot overwrite an existing object.
- Cache metadata is set to `public, max-age=31536000, immutable`.
- The API requires the signed single-account session, exact Worker Origin, and `X-CMS-Request: 1`.
- The Worker uses the R2 binding; no S3 credentials or R2 secrets are placed in browser code.

## Delete policy (Phase 3.2)

Deletion is restricted to objects created by Content Studio. The Worker requires all of the following before calling R2 `delete()`:

- An authenticated session for the allowlisted GitHub account.
- Exact `Origin` match with `CMS_WORKER_ORIGIN` and `X-CMS-Request: 1`.
- A single image filename under the `images/` prefix with a supported image extension.
- Existing R2 object metadata with `source=content-studio` and `uploadedBy` matching the authenticated account.
- Legacy CMS UUID-named objects remain eligible when their ownership metadata matches.

The Gallery shows a Delete button only when the inventory metadata meets these checks. The policy is based on CMS ownership metadata rather than a UUID-only filename pattern, so both legacy CMS keys and new original-name keys are supported. The user must confirm in the browser before the DELETE request. Existing images, imported images, and objects without matching ownership metadata remain protected. The Worker never accepts an arbitrary bucket key for deletion.

Deletion is permanent from this dashboard. The UI reloads the inventory after success. This phase does not rename, move, overwrite, or scan website content references; do not delete an image if its public URL is used by published content.

An uploaded image is stored in R2 but is not automatically added to a public project or media manifest. Website publication and project metadata changes remain a separate GitHub Pull Request workflow planned for Phase 5. Existing thumbnail generation remains in the repository workflow and is not invoked by the CMS upload endpoint.

## Cloudflare configuration

`cms/worker/wrangler.toml` declares:

```toml
CMS_R2_PUBLIC_ORIGIN = "https://pub-136d21b0407849eb8991fe8b9088aebe.r2.dev"

[[r2_buckets]]
binding = "MEDIA_BUCKET"
bucket_name = "ustzyix-media"
```

Wrangler provisions the binding when this dedicated CMS Worker is deployed. No new R2 access key or secret is required by the Worker code. Do not add R2 S3 credentials to Worker variables or browser assets.

## Validation

The CMS Worker tests cover:
- single-account session enforcement for inventory and upload;
- image signature detection and rejection of SVG or mismatched MIME types;
- exact-origin upload checks;
- additive unique object creation and metadata;
- missing R2 binding behavior;
- deletion origin checks, supported image-key validation, ownership metadata checks, and protection of unmanaged objects;
- original filename preservation, Unicode-safe sanitization, and numeric collision suffixes.

The dashboard tests verify the upload controls, inventory UI, explicit delete confirmation, and same-origin DELETE request.

## Deployment boundary

This phase is prepared on a feature branch and Draft Pull Request. It does not deploy the Worker, upload a test image, change or delete any R2 object, or publish a new website entry. After review and merge authorization, deploy the CMS Worker separately and perform an explicitly approved upload test using a new, non-production test image. Keep the existing Telemetry Worker untouched.
