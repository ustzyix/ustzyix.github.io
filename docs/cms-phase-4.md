# Content Management Dashboard — Phase 4: Video Manager

## Scope

Phase 4 adds authenticated R2 video inventory and additive streaming uploads to the existing dedicated `ustzyix-content-studio` Worker.

- Dashboard: `/admin/` → Media Library → Video Storage
- Inventory API: `GET /api/media/videos`
- Upload API: `POST /api/media/videos`
- R2 binding: existing `MEDIA_BUCKET` → `ustzyix-media`
- Object prefix: `videos/`
- Public media origin: existing `CMS_R2_PUBLIC_ORIGIN`

The CMS Worker remains separate from `ustzyix-github-io` telemetry. No new R2 bucket, credential, D1 database, or Worker binding is required.

## Inventory

The authenticated endpoint lists only direct video objects under `videos/`. It excludes nested paths such as `videos/preview/` and `videos/posters/`, which are generated derivative assets managed by the repository media pipeline.

The API returns object key, display filename, size, upload timestamp, content type, public URL, and a boolean indicating whether the object was uploaded by this CMS account. It does not expose object bodies or raw custom metadata. Pagination uses R2 cursors and stops if the cursor repeats.

## Upload policy

- Supported formats: MP4 and WebM.
- Maximum file size: 100 MB per upload.
- The browser sends the file as a request body; the Worker reads only the initial signature bytes before streaming the remaining body to R2. The complete video is not buffered in Worker memory.
- The Worker requires a valid Content-Length, wraps the validated stream in Cloudflare's FixedLengthStream for the R2 binding, and enforces that the streamed byte count matches it.
- MP4 `ftyp` and WebM EBML signatures are checked against the declared MIME type.
- The filename extension must match the declared format.
- Filenames are sanitized and stored under `videos/<original-filename>`.
- Conditional `If-None-Match: *` writes prevent overwrites. If the key already exists, the API returns HTTP 409 and asks the user to choose another filename. Existing objects are never replaced.
- Custom metadata records `source=content-studio`, the authenticated uploader, and the original filename.
- Cache metadata is immutable for one year.
- Upload requires the single-account session, exact Worker Origin, and `X-CMS-Request: 1`.
- No S3 access key or secret is exposed to browser code.

## Derivatives and publishing boundary

Video upload is storage-only. It does not:

- transcode or compress the source video;
- generate a preview MP4 or poster WebP;
- add the video to `data/videos-01.js` or `data/thumbs.js`;
- modify `videos/.preview-manifest.json`;
- publish or update website content.

The existing repository media pipeline remains responsible for generated previews and posters. The user must complete that workflow and the planned Phase 5 PR-based publishing process before a newly uploaded video becomes part of the public project registry.

Phase 4.1 adds a guarded delete action for CMS-managed videos only. Existing R2 objects and objects uploaded by another account remain protected. Video rename and overwrite are not supported.

## Validation and deployment boundary

Tests cover MP4/WebM signature detection, authenticated inventory, exclusion of nested derivatives, streaming upload, content-length enforcement, filename collision protection, and guarded video deletion with mocked R2 ownership checks.

The Phase 4 Video Manager implementation was merged through PR #49. The guarded deletion follow-up is documented in [Phase 4.1](cms-phase-4-1.md) and is reviewed separately. Automated tests use mock R2 bindings; they do not deploy the Worker, upload a real video, alter any R2 object, generate derivatives, or publish a project entry. Production testing requires separate explicit approval. Do not use an existing production video as a destructive test.
