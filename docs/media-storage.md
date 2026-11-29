# Media storage architecture

This document is the short architecture overview. Operational instructions and the current bucket configuration are maintained in [cloudflare-r2-storage.md](cloudflare-r2-storage.md).

## Current deployment

The live site uses the public Cloudflare R2 development origin configured in `data/media-storage.js`.

- Image originals resolve from R2; copies of the five current source images are also retained in Git.
- Original video files are stored in R2 and are not present in the current `main` tree.
- Generated video previews and WebP posters remain in Git so the Motion gallery can render its lightweight media assets.
- Image thumbnails remain in Git.
- The static media manifest in `data/thumbs.js` retains the original image/video names needed to construct R2 object paths.
- R2 uploads are additive. The repository workflows do not delete remote objects.

The active `r2.dev` URL is an interim delivery origin. Cloudflare documents it as a development endpoint with rate limits and without the normal custom-domain cache/WAF feature set. A user-owned domain is required before moving to a production custom-domain configuration.

## Runtime resolution

`MEDIA_STORAGE_BASE_URL` is the base for relative original and preview paths. Gallery cards use generated video previews; Lightbox uses the original video source. Thumbnails and posters remain repository-local.

Explicit absolute URLs remain unchanged. Relative project media paths are resolved against the configured media origin unless the data explicitly uses a root-relative or dot-relative local path.

## Safe rollback

Do not clear `MEDIA_STORAGE_BASE_URL` while original videos are absent from Git. That would make the runtime fall back to repository-relative video paths that do not exist.

To return video playback to GitHub Pages-hosted originals:

1. Restore the missing video sources from R2 with the read-only credentials using `node scripts/r2-storage.mjs download-videos`.
2. Review and commit the restored source files in a separate change.
3. Verify the source files and generated assets with `node scripts/validate-media.mjs --strict-generated`.
4. Only then set `MEDIA_STORAGE_BASE_URL` to an empty string and run the browser E2E suite.
5. Keep the R2 objects until the rollback has been verified.

Deleting video files in a normal Git commit removes them from the current tree but does not erase their blobs from earlier Git history. Reclaiming that historical repository size requires a separate history rewrite and explicit approval.
