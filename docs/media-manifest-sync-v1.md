# Media Manifest Synchronization v1

**Status:** reviewed implementation proposal on a non-production branch.

## Source of truth

- `data/projects.json` selects Gallery projects.
- Each Gallery detail JSON whose `folder` is `videos` supplies the canonical video filenames through `photos[].file` (or a legacy string entry).
- `data/thumbs.js` remains a generated Runtime module. Its `MEDIA_MANIFEST.videos` list is derived from those JSON references, not from a stale prior manifest or a local scan of the R2-only Original directory.
- Existing image and audio manifest entries and `THUMBS_MAP` are preserved by the synchronizer.

## Synchronization behavior

`scripts/sync-media-manifest.mjs`:
1. Reads the project registry and each Gallery detail JSON.
2. Rejects unsafe project IDs, unsafe/unsupported filenames, and duplicate Gallery references.
3. Replaces only `MEDIA_MANIFEST.videos` with the deterministic sorted JSON-derived list.
4. Updates `MEDIA_MANIFEST_VERSION` and the matching HTML meta/preload cache revision.
5. Writes only the checked-out working tree. It has no Git, R2, or deployment client.

The thumbnail workflow invokes this synchronizer after its existing image-thumbnail generation step and now watches the canonical project/detail JSON inputs. Its existing publish and R2-upload jobs remain restricted to `main`; the synchronization test workflow is read-only.

## Readiness ordering

A generated Poster is an output of the media pipeline. It cannot be required before the pipeline has run. The Orchestrator's pre-generation validation therefore checks Schema and JSON ↔ Manifest parity while explicitly deferring Git Poster verification. The generated Artifact is then checked for Preview and Poster hashes. Phase 3D's Publishing Gate must require the final Poster file in the candidate Git commit before publication can be considered ready.

## Commands

```sh
MEDIA_MANIFEST_VERSION="$(git rev-parse HEAD)" node scripts/sync-media-manifest.mjs
node --test test/media-manifest-sync.test.mjs
node --test test/media-lifecycle-validator.test.mjs test/media-lifecycle-orchestrator.test.mjs
```

This synchronization does not upload, overwrite, or delete R2 objects and does not publish or deploy the site.
