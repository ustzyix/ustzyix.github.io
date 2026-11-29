# Phase 3D — Media Publishing Gate v1

**Status:** Draft implementation; verification-only. No publish or deployment action is enabled.

## Gate DAG

```text
resolve-source
  ├─ validate-source
  │    └─ prepare-media (R2 read-only)
  │         └─ generate-media
  │              └─ verify-artifact
  │                   └─ attest-artifact
  │                        └─ validate-runtime

workflow_dispatch (verify_published_assets=true, after publication)
  ├─ verify-r2 (read-only)
  ├─ verify-git (read-only)
  └─ deployment-gate
```

## R2 Verification

For each Media Plan item, the gate checks the R2 Original and generated Preview:
- Object exists and has a positive ContentLength.
- Content-Type matches the media contract.
- ContentLength matches the locked Original or generated Preview size when available.
- If `Metadata.sha256` exists, it must be valid and match the locked hash.
- If SHA-256 metadata is absent, the gate downloads the object with read-only credentials and computes SHA-256 locally; the bytes must match the Media Plan/Artifact hash.
- Malformed or mismatching metadata fails closed.

Only `head-object` and read-only `s3 cp` downloads are used. No R2 upload, delete, or metadata update is permitted.

## Git Verification

The candidate source commit must contain each generated Poster at the exact Git path declared by the Media Plan. The file must be non-empty and its SHA-256 must match the attested output manifest. Poster remains Git-hosted; it is not part of the R2 upload contract.

## Runtime Reference Validation

The validator checks:
- Project Registry → Gallery detail JSON and compatibility JS wrapper.
- Gallery video filenames ↔ `MEDIA_MANIFEST.videos` ↔ Media Plan.
- Original, convention-derived Preview, and Git Poster paths.
- Empty `preview` fields resolve through the existing Runtime convention to `videos/preview/<stem>.preview.mp4`.
- A Gallery Preview must never resolve to the Original object.
- No schema migration or field rename is introduced.

## Deployment Gate

The R2 and Git publication checks are deliberately opt-in through `workflow_dispatch` input `verify_published_assets=true`. Normal PR runs stop at attested Artifact Ready and Runtime Reference Validation; they do not fail by checking remote Preview/Poster objects that this verification-only phase is not allowed to publish.

After Preview is already present in R2 and Poster is already committed to the candidate Git tree, manually dispatch the workflow with `verify_published_assets=true`. The workflow then runs read-only R2/Git checks and the Deployment Gate. The gate requires all three verification jobs to succeed and repository variable `PAGES_DEPLOYMENT_MODE=actions`. It reports readiness only.

**There is intentionally no deploy job.** GitHub Pages deployment mode has not yet been verified. If Pages is configured for branch-based deployment, GitHub Pages may publish from the configured branch independently of this workflow; this gate cannot intercept that mechanism. Do not merge a publishing change to `main` until the Pages source is confirmed as GitHub Actions and the eventual deployment job is explicitly wired to `needs: deployment-gate`.

## Current known blockers

- `1000175719.mp4` previously had no remote SHA-256 metadata. The Orchestrator records a locally computed digest after a read-only download; the Phase 3D R2 gate independently re-reads and compares the remote bytes.
- `videos/preview/1000175719.preview.mp4` is absent from R2 (confirmed 404 by the read-only gate).
- `videos/posters/1000175719.webp` is absent from the candidate Git tree (confirmed ENOENT by the Git gate).
- These are publication prerequisites, not Orchestrator generation failures. The PR workflow must not run the post-publication gate before those assets are published.
- The gate remains fail-closed when explicitly dispatched; it must not auto-repair or publish these assets.

## Safety boundary

- No R2 write credentials are referenced.
- No Git push or commit step exists.
- No Pages deployment, Worker deployment, or Production publish job exists.
- All verification is bound to the immutable Source Commit and attested Artifact.
