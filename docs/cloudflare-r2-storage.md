# Cloudflare R2 media storage

This repository has an optional R2 storage origin. The integration is deliberately staged: uploading media does not delete repository files or change the live site's origin. Do not remove Git-tracked originals until the public R2 URL has been configured and every object has been verified.

## Current behavior

- `data/media-storage.js` exports `MEDIA_STORAGE_BASE_URL`. An empty string keeps the current GitHub Pages paths.
- Gallery image originals, video originals, and generated video previews resolve against this base URL when it is configured.
- Gallery thumbnails and generated video posters remain in Git so the initial gallery can render without fetching full-size originals.
- Audio source URLs also resolve against the configured media origin.
- The uploader sets `Cache-Control: public, max-age=31536000, immutable`, records a SHA-256 object metadata value, and verifies object size plus SHA-256 metadata after upload.
- Upload is additive only. The workflow never deletes objects from R2.

## Cloudflare setup

1. Create an R2 bucket, for example `ustzyix-media`.
2. Create an R2 S3 API token scoped to this bucket with Object Read & Write permissions. Do not put the token in source files or browser JavaScript.
3. In GitHub repository Settings → Secrets and variables → Actions, add these repository secrets:
   - `R2_ACCOUNT_ID`: the Cloudflare account ID (32 hexadecimal characters).
   - `R2_BUCKET`: the exact bucket name.
   - `R2_ACCESS_KEY_ID`: the R2 S3 Access Key ID.
   - `R2_SECRET_ACCESS_KEY`: the R2 S3 Secret Access Key.
   - `R2_READ_ACCESS_KEY_ID`: a separate R2 Object Read Only key for CI jobs that restore missing originals before regenerating thumbnails/previews.
   - `R2_READ_SECRET_ACCESS_KEY`: the matching read-only secret key.
4. The media workflows upload originals from `images/`, root-level video files in `videos/`, and `audio/`. The video workflow separately uploads generated files in `videos/preview/`.
5. Review the workflow logs. Each object must pass the S3 `HeadObject` size and SHA-256 metadata verification before the upload job succeeds.

The workflows use the AWS CLI S3 interface against the account-specific R2 endpoint. The AWS CLI handles multipart transfers for large files. The GitHub Actions upload jobs receive the read/write token; media-generation jobs receive only the separate read-only token. Credentials are not exposed to browser code. Missing source files are restored from the existing `MEDIA_MANIFEST` before regeneration, and downloads are verified against the SHA-256 metadata written during upload.

## Public delivery URL and CSP

R2 buckets are private by default. For a temporary development test, enable the bucket's Public Development URL (`r2.dev`) in R2 → bucket → Settings. Then set `MEDIA_STORAGE_BASE_URL` in `data/media-storage.js` to the exact public URL, including its trailing slash, for example:

```js
export const MEDIA_STORAGE_BASE_URL = "https://pub-xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx.r2.dev/";
```

The current CSP permits `https://*.r2.dev` only for `img-src` and `media-src`; it does not permit R2 to load scripts, styles, frames, or make API connections.

**Important:** Cloudflare documents `r2.dev` as a development endpoint. It is rate-limited and does not support Cloudflare Cache, WAF, or bot-management features. It is therefore suitable for a connectivity test, not the final production configuration. Cloudflare Cache and its access-control features require a Custom Domain attached to the bucket. Hotlink Protection must be configured at the Cloudflare zone/custom-domain layer; it is not enabled by this repository uploader. Cloudflare's built-in Hotlink Protection checks the Referer and supports image extensions (GIF, ICO, JPG, JPEG, PNG); it does not protect video or audio objects, and it is not a replacement for access control.

Because there is currently no user-owned domain, production cache and hotlink protection cannot yet be enabled. Keep `MEDIA_STORAGE_BASE_URL` empty until the R2 public URL has been tested. Do not point the live site at an unverified bucket.

## R2 CORS policy

The video elements use anonymous cross-origin media requests. Configure a bucket CORS policy so the GitHub Pages origin can read media and byte-range response headers. In R2 → bucket → Settings → CORS Policy, add:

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

This policy grants browser read access only from the current site origin. It does not make a private bucket public, and it is not hotlink protection or authentication. If the site is later served from another hostname, add that exact origin rather than using `*`.

## Browser verification

After setting the URL, test representative objects:

- An original image: `https://<public-r2-origin>/images/<filename>`
- An original video: `https://<public-r2-origin>/videos/<filename>`
- A generated video preview: `https://<public-r2-origin>/videos/preview/<filename>.preview.mp4`
- An audio file: `https://<public-r2-origin>/audio/<filename>`

Check that image GET requests return 200, video requests support byte ranges (206 for a valid Range request), and the response Content-Type matches the file type. Then open an image in Lightbox and play an original video. Do not delete any Git source until all these checks pass.\n\nFor an automated public-origin check, configure the exact URL in `data/media-storage.js` and run:\n\n```sh\nnode scripts/validate-media.mjs --strict-generated --verify-remote\n```\n\nThe optional `--verify-remote` mode sends bounded-concurrency HTTP `HEAD` requests for every manifest original and each expected video preview. It requires HTTP 200, the expected `Content-Type`, and an `immutable` Cache-Control directive. It does not replace browser testing of CORS, video byte-range playback, or Lightbox behavior.

## Migration sequence

1. Configure the R2 bucket and GitHub Actions secrets.
2. Run the media workflows and confirm every source and preview upload is verified.
3. Test the exact public R2 URL using the browser checks above.
4. Set `MEDIA_STORAGE_BASE_URL` and add the exact production media hostname to `img-src` and `media-src` when a custom domain is available.
5. Run Browser E2E and media validation against the configured origin.
6. Only then prepare a separate migration change that removes large originals and previews from Git while retaining code, `data/thumbs.js`, `thumbs/`, and small poster assets.

Deleting binaries in a normal Git commit does not erase those files from earlier Git history. It prevents future commits from carrying the binaries, but repository history size is reclaimed only by a separate history rewrite, which changes commit IDs and should be treated as a distinct, explicitly approved operation.

## Rollback

Set `MEDIA_STORAGE_BASE_URL` back to an empty string and redeploy the site while the original files are still present in Git. This returns media resolution to the repository-relative paths. Do not remove R2 objects during rollback.
