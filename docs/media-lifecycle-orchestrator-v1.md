# Phase 3C — Media Lifecycle Orchestrator

**Status:** additive orchestration proposal. The workflow is PR/manual-triggered and is deliberately excluded from `main`. It stops at an attested artifact; it has no Git publish, R2 write, or deployment job.

## Job DAG

```text
resolve-source
  └─ validate-source
       └─ prepare-media
            └─ generate-media
                 └─ verify-artifact
                      └─ attest-artifact
                           └─ artifact-ready
```

Every downstream checkout uses the immutable `resolve-source.outputs.source_sha`. No job checks out a moving branch head. The lock covers the registry JSON, each referenced Gallery detail JSON, and `data/thumbs.js` by SHA-256.

## Concurrency

One workflow-wide group serializes lifecycle runs for this repository with `cancel-in-progress: false`. GitHub Actions concurrency is a run scheduler, not a distributed lock or FIFO queue; the idempotency key and Source Lock remain authoritative.

## Idempotency

Per-media key:

`SHA256(originalSha256 + ":" + pipelineVersion + ":" + profile)`

The aggregate cache key is derived from sorted per-media keys. The Source Lock also records and rechecks every referenced detail JSON digest. A restored cache is reused only when both output files exist and the Preview passes FFmpeg decode validation. Changed source bytes, pipeline version, or profile produce a different per-media key. A forced rebuild bypasses cache restore/save.

## Artifact and provenance

The input artifact contains the locked Media Plan and restored Original files with a SHA-256 manifest. The output artifact `media-lifecycle-bundle` contains:

- `media-plan.json`
- `provenance.json`
- `preview-manifest.json`
- `previews/*.preview.mp4`
- `posters/*.webp`

The output manifest records each file's path, size, and SHA-256. A separate artifact-attestation job attests the manifest. Verification checks artifact hashes and source commit/tree before attestation.

## Read-only and rollout controls

- R2 is accessed only by the existing `download-videos` read-only mode, using read-only credentials.
- No `upload-all`, `upload-previews`, R2 write credentials, Git push, or Pages deployment step exists.
- The workflow refuses to run on `main`; pull-request runs from forks are skipped.
- The JSON/Manifest mismatch is repaired by the reviewed JSON-derived manifest synchronizer before `prepare-media` can pass. The pre-generation validator defers Git Poster checks because Posters are generated outputs; Artifact verification checks their hashes, and Phase 3D must require the final Poster in the candidate Git commit.
- Existing `video-preview.yml` and `make-thumbs.yml` remain unchanged until the new orchestration path is proven and a later migration is approved.

## Rollout boundary

This Phase 3C workflow creates and verifies the processing artifact only. Publishing gates and controlled deployment are Phase 3D. The current workflow does not claim to make website publishing atomic or block GitHub Pages branch publishing.
