# Cloudflare R2 media storage

## Current deployment state

Cloudflare R2 is the active media origin for the live GitHub Pages site. This is no longer a planned or optional migration.

- Bucket: `ustzyix-media`
- Active public origin: `https://pub-136d21b0407849eb8991fe8b9088aebe.r2.dev/`
- Runtime setting: `data/media-storage.js`
- Current object layout: `images/`, `videos/`, and `videos/preview/`
- Git retains image originals, generated image thumbnails, video previews, video posters, and application code.
- Original video sources are stored in R2 and are absent from the current `main` tree. The Motion data module and media manifest retain their original filenames so the runtime can resolve the R2 URLs.
- No R2 objects are deleted by the repository workflows.

The public `r2.dev` endpoint has been tested for image access and video playback/seeking. It remains an interim endpoint: Cloudflare documents it as rate-limited and not equivalent to a custom domain with Cloudflare Cache, WAF, or bot-management features. A user-owned domain is not currently configured.

## Runtime behavior

- `data/media-storage.js` exports `MEDIA_STORAGE_BASE_URL`; the trailing slash is required.
- Image originals, video originals, and generated video previews resolve against this base URL.
- Gallery video cards use the lightweight MP4 preview from `videos/preview/`.
- Lightbox uses the original video from `videos/`.
- Image thumbnails and generated video posters remain in Git.
- Audio source URLs are supported by the resolver, but the current project registry has no active audio playlist and the audio manifest is empty.
- Explicit absolute URLs in project data take precedence. Relative media paths are resolved against the configured origin; explicit `./` and root-relative paths remain local paths.

## Cloudflare and GitHub credentials

The workflows use the AWS CLI S3 interface against the account-specific R2 endpoint. Credentials are stored only as GitHub Actions secrets; never put them in source files, project data, browser JavaScript, or chat messages.

Required repository secrets:

- `R2_ACCOUNT_ID`
- `R2_BUCKET`
- `R2_ACCESS_KEY_ID`
- `R2_SECRET_ACCESS_KEY`
- `R2_READ_ACCESS_KEY_ID`
- `R2_READ_SECRET_ACCESS_KEY`

Use two bucket-scoped tokens:

1. Upload token: Object Read & Write, restricted to `ustzyix-media`. Used only by upload jobs.
2. Read token: Object Read Only, restricted to `ustzyix-media`. Used by generation jobs that restore missing sources.

The uploader sets `Cache-Control: public, max-age=31536000, immutable`, records a SHA-256 metadata value, and verifies object size plus the metadata digest after upload. Downloads verify the remote size and SHA-256 digest before replacing a local file. Upload is additive only; no script or workflow deletes R2 objects.

## Workflow behavior after video-source removal

### Thumbnail workflow

`.github/workflows/make-thumbs.yml` downloads missing image originals when needed, regenerates image thumbnails, and updates `data/thumbs.js` plus the matching manifest-version metadata in `index.html`. Existing manifest entries for remote-only originals are retained.

### Video preview workflow

`.github/workflows/video-preview.yml`:

1. Reads the original video names from the media manifest.
2. Restores missing original video files from R2 into the temporary GitHub Actions workspace using the read-only token.
3. Generates lightweight MP4 previews and WebP posters.
4. Validates generated outputs and creates an integrity manifest.
5. Attests the generated artifact in a separate job.
6. Publishes only `videos/preview/`, `videos/posters/`, and `videos/.preview-manifest.json` to Git. It must not stage restored root-level source videos.
7. Uploads/verifies media in R2 without deleting existing objects.

The original source files restored in the generation workspace are temporary build inputs. They are not meant to be committed back into the repository.

## Public delivery and CORS

The current bucket uses its public development URL for browser delivery. This means the objects are publicly readable; the R2 URL is not authentication and does not provide private-media access.

The bucket CORS policy configured for the current site is:

```json
[
  {
    "AllowedOrigins": ["https://ustzyix.github.io"],
    "AllowedMethods": ["GET", "HEAD"],
    "AllowedHeaders": ["Range", "If-Range", "If-None-Match"],
    "ExposeHeaders": ["Accept-Ranges", "Content-Length", "Content-Range", "ETag", "Cache-Control"],
    "MaxAgeSeconds": 3600
  }
]
```

This policy permits browser read access from the current site origin. It is not hotlink protection or authentication. If the site moves to another hostname, add that exact origin. Do not replace it with a wildcard.

Cloudflare Hotlink Protection is a zone/custom-domain feature and is not enabled by the repository uploader. Its built-in extension checks do not protect video or audio objects, so it is not a substitute for access control.

## Verification

The current Runtime Tests workflow verifies all 11 manifest objects using bounded-concurrency HTTP HEAD requests. It checks HTTP 200, expected Content-Type, and immutable Cache-Control metadata.

The Browser E2E suite separately verifies that:

- The Motion gallery preview loads and plays from R2.
- Lightbox loads the original R2 video.
- Playback time advances.
- Seeking changes the playback position.

The browser test does not replace a production-origin CORS audit or a full cross-browser/mobile matrix. The direct R2 URL tests and the user's live-site playback test provide additional operational evidence.

Run the repository checks with Node.js 22:

```sh
node --test test/*.test.mjs
node scripts/validate-media.mjs --strict-generated --verify-remote
node scripts/validate-security.mjs
npx playwright test
```

## Safe rollback

Because original video files are no longer present in the current Git tree, setting `MEDIA_STORAGE_BASE_URL` to an empty string is not a safe standalone rollback. The runtime would construct same-origin URLs for video sources that are absent from Git.

To roll back to repository-hosted original videos:

1. Keep the R2 origin configured while restoring files.
2. Use the read-only R2 credentials to download the missing originals with `node scripts/r2-storage.mjs download-videos`.
3. Review and commit the restored source files in a separate PR.
4. Verify local media with `node scripts/validate-media.mjs --strict-generated`.
5. Set `MEDIA_STORAGE_BASE_URL` to an empty string only after the original files are present in the target branch.
6. Run the Browser E2E suite and verify playback before considering the rollback complete.

Do not delete R2 objects during rollback.

## Git history note

A normal Git deletion removes a file from the current tree but leaves the binary blob in earlier commits. The current repository tree no longer contains the original video sources, but the historical blobs remain in Git history. A history rewrite would change commit IDs and require a separate, explicitly approved maintenance operation.

## Future production-domain migration

When a user-owned domain becomes available:

1. Attach the custom domain to the R2 bucket.
2. Verify TLS and the exact object paths.
3. Update `MEDIA_STORAGE_BASE_URL` to the custom HTTPS origin.
4. Update CSP `img-src` and `media-src` to allow only that exact origin.
5. Update CORS to allow only the production site hostname.
6. Run remote object validation and browser playback/seek tests.
7. Keep the current R2 objects until the new origin has been verified.

Do not assume that enabling a custom domain automatically configures CORS, cache policy, hotlink controls, or private access.
