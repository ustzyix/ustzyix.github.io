import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { validateJsonManifest, verifyR2OriginalPreview, validateGitPosters } from "../scripts/validate-media-lifecycle.mjs";

test("JSON to Manifest detects missing, duplicate and orphan references", () => {
  const result = validateJsonManifest({
    registry: { projects: [{ id: "v", type: "gallery" }] },
    details: { v: { folder: "videos", photos: [{ file: "clip.mp4" }, { file: "clip.mp4" }] } },
    manifest: { videos: ["other.mp4"] }
  });
  assert.ok(result.errors.some(value => value.includes("Duplicate project video")));
  assert.ok(result.errors.some(value => value.includes("Manifest missing project video")));
  assert.ok(result.warnings.some(value => value.includes("no Gallery reference")));
});

test("R2 verifier uses HEAD only for Original and Preview", async () => {
  const methods = [];
  const result = await verifyR2OriginalPreview({
    baseUrl: "https://media.example.test/",
    filenames: ["clip.mp4"],
    fetcher: async (_url, options) => {
      methods.push(options.method);
      return new Response(null, { status: 200, headers: { "content-type": "video/mp4" } });
    }
  });
  assert.equal(result.checked, 2);
  assert.deepEqual(result.errors, []);
  assert.deepEqual(methods, ["HEAD", "HEAD"]);
});

test("R2 verifier reports unavailable objects and still performs no writes", async () => {
  const methods = [];
  const result = await verifyR2OriginalPreview({
    baseUrl: "https://media.example.test/",
    filenames: ["clip.mp4"],
    fetcher: async (_url, options) => {
      methods.push(options.method);
      return new Response(null, { status: 404 });
    }
  });
  assert.equal(result.errors.length, 2);
  assert.ok(methods.every(value => value === "HEAD"));
});

test("Git Poster verifier checks non-empty repository files and hashes", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "media-poster-"));
  try {
    await mkdir(path.join(root, "videos/posters"), { recursive: true });
    await writeFile(path.join(root, "videos/posters/clip.webp"), Buffer.from("poster"));
    const valid = await validateGitPosters({ root, videos: [{ filename: "clip.mp4", item: {} }] });
    assert.equal(valid.errors.length, 0);
    assert.equal(valid.checked[0].path, "videos/posters/clip.webp");
    const missing = await validateGitPosters({ root, videos: [{ filename: "absent.mp4", item: {} }] });
    assert.equal(missing.errors.length, 1);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("pre-generation validation defers missing Git Posters until generated outputs exist", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "media-pre-generation-"));
  try {
    await mkdir(path.join(root, "data"), { recursive: true });
    await mkdir(path.join(root, "videos/posters"), { recursive: true });
    await writeFile(path.join(root, "data/projects.json"), JSON.stringify({
      projects: [{ id: "videos-01", type: "gallery" }]
    }));
    await writeFile(path.join(root, "data/videos-01.json"), JSON.stringify({
      folder: "videos", photos: [{ file: "clip.mp4" }]
    }));
    await writeFile(path.join(root, "data/thumbs.js"),
      'export const MEDIA_MANIFEST = {"videos":["clip.mp4"]};\\n'
    );
    const { validateMediaLifecycle } = await import("../scripts/validate-media-lifecycle.mjs");
    const result = await validateMediaLifecycle({ root, requirePosters: false });
    assert.deepEqual(result.errors, []);
    assert.ok(result.warnings.some(value => value.includes("Poster verification deferred")));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
