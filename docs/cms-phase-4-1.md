# Content Management Dashboard — Phase 4.1: Guarded Video Deletion

## Scope

Adds a guarded delete action to the existing authenticated Video Manager.

- API: `DELETE /api/media/videos?key=<object-key>`
- R2 binding: existing `MEDIA_BUCKET` → `ustzyix-media`
- Object prefix: `videos/`
- No new bucket, binding, secret, database, or Worker.

## Authorization and ownership

The Worker requires a valid CMS session, an exact `Origin` match against `CMS_WORKER_ORIGIN`, and `X-CMS-Request: 1`.

The object key must be a direct child of `videos/` and have an allowed MP4 or WebM extension. Before deletion, the Worker performs an R2 `head()` and requires both:

- `customMetadata.source === "content-studio"`
- `customMetadata.uploadedBy` matches the authenticated session login (case-insensitive)

The inventory uses the same ownership predicate to set `managedByCms`. The dashboard only renders the Delete video control for objects marked as CMS-managed. Objects without matching metadata remain protected.

## User confirmation and behavior

The dashboard displays a permanent-deletion confirmation warning, including that public URLs and website references may stop working. On success it removes the item from the displayed inventory and reloads the R2 list. Errors leave the item visible and report the failure.

## Validation

Automated tests use a mock R2 bucket only. They cover unauthenticated requests, missing Origin, invalid/nested keys, unmanaged objects, objects uploaded by another account, and successful deletion after ownership verification.

No real R2 object is created, changed, or deleted by these tests. No Worker deployment, Production R2 mutation, merge, or publishing action is part of this change.
