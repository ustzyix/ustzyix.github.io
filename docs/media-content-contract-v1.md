# Media Content Contract v1 — Compatibility Specification

**Status:** Phase 3A proposal; additive and non-migrating  
**Baseline:** \`main\` commit \`584553684991af9e09c483db2a7eebd041739f77\`  
**Scope:** Project registry, gallery detail JSON, current Runtime readers, and a read-only validator

## 1. Contract boundaries

The current canonical content files are JSON:

- \`data/projects.json\` — project registry
- \`data/<project-id>.json\` — project detail data

The existing JavaScript files are compatibility entry points and remain part of the Runtime contract:

- \`data/projects.js\` imports \`projects.json\` and exports \`GALLERY\`
- \`data/<project-id>.js\` imports the matching JSON and exports its default value

**Do not change registry \`data\` values from \`.js\` to \`.json\` in this phase.** The Loader dynamically imports the path supplied by the registry.

## 2. Registry contract

Root shape:

\`\`\`json
{
  "projects": [
    {
      "id": "videos-01",
      "type": "gallery",
      "code": "MT",
      "title": "Motion",
      "sub": "Video Editor",
      "year": "2023 — 2026",
      "data": "data/videos-01.js",
      "share": {
        "description": "...",
        "image": "/og/videos-01.jpg",
        "imageSource": "/videos/posters/008.END_1.webp",
        "imageAlt": "..."
      }
    }
  ]
}
\`\`\`

Required registry fields are \`id\`, \`type\`, \`code\`, \`title\`, \`sub\`, \`year\`, and \`data\`. The detail path must remain exactly \`data/<id>.js\`. Optional and unrecognized metadata is preserved; the schema intentionally permits additional properties.

Runtime modes currently represented by the Loader are \`gallery\`, \`interactive\`, and \`playlist\`. The current registry entries use \`gallery\`.

## 3. Gallery detail contract

The Gallery schema applies to projects whose registry \`type\` is \`gallery\`. Interactive and playlist modes require their own detail schemas before the validator should enforce their internal structures.

Root fields consumed by the Loader include:

- \`folder\` — media source folder (currently \`images\` or \`videos\`)
- \`discover\` — whether the Runtime discovers extra entries from the generated manifest
- \`photos\` — ordered media entries
- Optional thumbnail configuration: \`thumbFolder\`, \`thumbs\`, \`thumbExt\`, \`videoThumbs\`

A media entry may be a filename string or an object. Object fields currently consumed include:

| Field | Runtime meaning |
|---|---|
| \`file\` | Canonical filename used to identify the media item |
| \`src\` | Explicit original source; otherwise derived from \`file\` and \`folder\` |
| \`title\` | Card caption |
| \`sub\` | Secondary caption |
| \`ratio\` | Optional positive aspect ratio |
| \`app\` | Application metadata |
| \`preview\` / \`previewSrc\` | Explicit video preview source |
| \`poster\` / \`thumb\` | Explicit poster/thumbnail candidate |
| \`exif\` | Image metadata |
| \`auto\` | Runtime discovery marker |

Unknown item metadata is retained. This is deliberate: the schema must not discard fields that may be used by other Runtime modes or future compatible modules.

The Runtime accepts string entries, but the current CMS editing path expects object entries with \`file\` and \`title\`. Existing project records already use objects. Do not treat string-entry support as proof that the CMS editor can round-trip those records yet.

## 4. Media storage contract

For a pipeline video such as \`clip.mp4\` in the \`videos\` folder:

| Asset | Canonical location | Storage |
|---|---|---|
| Original | \`videos/clip.mp4\` | Cloudflare R2 |
| Preview | \`videos/preview/clip.preview.mp4\` | Cloudflare R2 |
| Poster | \`videos/posters/clip.webp\` | Git repository |

The Runtime derives the preview convention when \`preview\` and \`previewSrc\` are empty. This is URL construction only; it does not prove that the remote object exists. Gallery cards use the preview and do not fall back to the original. The original is reserved for the Lightbox.

Poster candidates are resolved from explicit \`poster\` / \`thumb\`, the thumbnail map, or the generated poster convention. Posters remain Git-hosted; they must not be added to the R2 upload contract by this specification.

## 5. Manifest contract and current known drift

\`data/thumbs.js\` is a generated JavaScript module exposing:

- \`MEDIA_MANIFEST_VERSION\`
- \`THUMBS_MAP\`
- \`MEDIA_MANIFEST.images\`
- \`MEDIA_MANIFEST.videos\`
- \`MEDIA_MANIFEST.audio\`

The manifest is currently consumed by Runtime discovery and by media generation/validation scripts. It is not yet derived from project detail JSON.

At the baseline commit, \`data/videos-01.json\` contains four video entries while \`MEDIA_MANIFEST.videos\` contains three filenames. The fourth entry, \`1000175719.mp4\`, is absent from the manifest. The Phase 3A validator reports this as a warning by default and as an error with \`--strict-manifest\`. This preserves current CI behavior while making the known drift visible. Phase 3C/3D must remove the drift by making the manifest a generated derivative of the project data and processing results.

## 6. Validation layers

### JSON Schema documents

- \`schemas/project-registry.schema.json\` documents the \`data/projects.json\` structure.
- \`schemas/gallery-detail.schema.json\` documents the current Gallery detail structure.
- Both use JSON Schema Draft 2020-12.
- Additional properties are allowed to preserve backward compatibility.

### In-repository validator

\`scripts/validate-content-schema.mjs\` evaluates the JSON Schema keywords currently used by these two schema files (\`type\`, \`required\`, \`properties\`, \`additionalProperties\`, \`enum\`, string/number/array bounds, \`pattern\`, \`oneOf\`, and \`anyOf\`). It is a deliberately small, dependency-free evaluator for these repository contracts, **not a general-purpose implementation of every JSON Schema Draft 2020-12 keyword**. If the schemas begin using additional keywords, extend the evaluator and tests or adopt a full JSON Schema implementation before relying on them.

The validator additionally checks:

- JSON parsing and schema constraints
- Unique project IDs
- Registry-to-detail path mapping and existence of both JSON and compatibility JS files
- Unique media filenames within Gallery projects
- Media filename extension matches the Gallery project's folder
- Manifest structure and duplicate entries
- Gallery media references are present in the corresponding manifest category

Manifest reference drift is a warning by default. Use \`--strict-manifest\` when the manifest is expected to be fully synchronized.

### Not checked in Phase 3A

This validator does not call R2, mutate media, generate previews/posters, or claim that media is publishable. It does not verify R2 Original/Preview existence or Git Poster existence. Those are separate readiness checks for the later Publishing Gate.

## 7. Compatibility decisions and migration guardrails

1. Keep current field names; do not introduce \`media.original\`, \`media.preview\`, \`media.poster\`, or \`enabled\` yet.
2. Do not rename \`photos\` to \`items\`.
3. Do not change \`.js\` compatibility entry points or registry \`data\` paths.
4. Do not require a non-empty \`preview\`; the Runtime has a convention-based resolver.
5. Do not treat a derived Preview URL as proof of readiness.
6. Do not move Poster storage to R2.
7. Do not remove unknown fields during validation.
8. The validator is read-only and never contacts or writes to R2.

A future normalized media object can be introduced only through a separately reviewed migration that updates the CMS serializer, Runtime readers, tests, and all existing project data atomically.

## 8. Commands

\`\`\`sh
node scripts/validate-content-schema.mjs
node scripts/validate-content-schema.mjs --strict-manifest
node --test test/content-schema.test.mjs
\`\`\`

The strict manifest mode is intentionally expected to fail on the current baseline until the Media Lifecycle Orchestrator generates a synchronized manifest.
