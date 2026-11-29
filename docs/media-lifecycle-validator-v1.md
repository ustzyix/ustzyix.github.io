# Phase 3B — Media Readiness Validators

**Status:** additive and read-only. No R2 writes, source-media mutation, publishing, or deployment.

## Validation layers

1. **JSON ↔ Manifest:** compares video filenames referenced by Gallery detail JSON with `MEDIA_MANIFEST.videos`. Missing project references and duplicates are errors. Orphan manifest entries are warnings during compatibility rollout.
2. **R2 Original/Preview:** optional `--verify-r2` performs HTTPS `HEAD` requests only. It checks Original and convention-derived Preview paths and their Content-Type. It never uploads, overwrites, deletes, or downloads an object. Set `MEDIA_STORAGE_BASE_URL` to the public R2 origin.
3. **Git Poster:** checks the explicit `poster`/`thumb` path or convention `videos/posters/<stem>.webp` as a non-empty repository file. SHA-256 is recorded for audit.
4. **Source Lock:** checks a supplied `media-plan.json` against checked-out Git HEAD/tree and SHA-256 of `data/projects.json`, every Gallery detail JSON, and `data/thumbs.js`.

## Media Plan v1

```json
{
  "schemaVersion": 1,
  "source": {
    "repository": "owner/repository",
    "commit": "<40-character commit SHA>",
    "tree": "<40-character tree SHA>",
    "projectJsonSha256": "<64-character SHA-256>",
    "manifestSha256": "<64-character SHA-256>",
    "detailJsonSha256": { "videos-01": "<64-character SHA-256>" }
  },
  "pipeline": { "version": "media-pipeline-v1" },
  "run": { "id": 1, "attempt": 1 }
}
```

Source Lock is warning-only if the plan is absent. Set `REQUIRE_MEDIA_SOURCE_LOCK=1` only after the Orchestrator begins emitting this contract.

## Commands

- `node scripts/validate-media-lifecycle.mjs` — JSON/Manifest and Git Poster checks; absent Source Lock is a warning.
- `MEDIA_STORAGE_BASE_URL=https://<public-r2-origin>/ node scripts/validate-media-lifecycle.mjs --verify-r2` — adds read-only Original/Preview HEAD checks.
- `node --test test/media-lifecycle-validator.test.mjs` — isolated unit tests with temporary files and mocked HTTP responses.

## Guardrails

- R2 verifier uses HEAD only; it does not use AWS credentials or write APIs.
- Poster remains Git-hosted and is never added to the R2 upload contract.
- The validator does not create a Media Plan, generate assets, update JSON/Manifest, commit generated files, or deploy.
- Source Lock is not enforced until the Orchestrator produces a valid plan.
