# External media storage

The archive currently serves originals and generated previews from the repository. The optional `MEDIA_STORAGE_BASE_URL` in `data/media-storage.js` allows relative original and preview paths to resolve against an HTTPS media origin (for example, a custom domain in front of object storage).

## Migration boundary

- Keep the setting empty for the current GitHub Pages deployment.
- For a future R2/S3-compatible bucket, upload source files under the same relative layout (`images/`, `videos/`) and generated video previews under `videos/preview/`.
- Set `MEDIA_STORAGE_BASE_URL` to the bucket's **public HTTPS custom domain**, ending with a slash. Do not put access keys, signed credentials, or private tokens in this repository.
- Explicit absolute URLs in project data continue to take precedence.
- Thumbnail files and generated poster candidates are currently repository-local. This is a staged migration, not a complete offload of every asset.

## Content Security Policy

Before enabling an external origin, add its exact origin to the relevant `img-src` and/or `media-src` directives in `index.html`. Do not use a broad `https:` wildcard. If the external origin serves interactive embeds, separately add it to `frame-src` and the iframe hostname allowlist in `assets/js/renderers.js`.

## Operations

1. Upload objects with stable, case-sensitive paths and correct MIME types.
2. Verify originals and generated preview URLs over HTTPS.
3. Set the base URL and narrowly update CSP.
4. Run `node --test test/*.test.mjs` and `node scripts/validate-media.mjs`.
5. Test media loading on the deployed site before removing repository copies.

No bucket, CDN, credentials, or upload workflow is provisioned by this change. This avoids introducing an unconfigured external dependency into the live archive.
