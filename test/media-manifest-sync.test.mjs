import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { syncMediaManifest } from "../scripts/sync-media-manifest.mjs";

const VERSION = "0123456789abcdef0123456789abcdef01234567";

async function fixture() {
  const root = await mkdtemp(path.join(os.tmpdir(), "media-manifest-sync-"));
  await mkdir(path.join(root, "data"), { recursive: true });
  await writeFile(path.join(root, "data/projects.json"), JSON.stringify({
    projects: [{ id: "videos-01", type: "gallery" }, { id: "archive-01", type: "gallery" }]
  }));
  await writeFile(path.join(root, "data/videos-01.json"), JSON.stringify({
    folder: "videos",
    photos: [{ file: "1000175719.mp4" }, { file: "007.END.mp4" }, { file: "008.END_1.mp4" }]
  }));
  await writeFile(path.join(root, "data/archive-01.json"), JSON.stringify({
    folder: "images",
    photos: [{ file: "still.jpg" }]
  }));
  await writeFile(path.join(root, "data/thumbs.js"),
    'export const MEDIA_MANIFEST_VERSION = "' + "a".repeat(40) + '";\n' +
    'export const THUMBS_MAP = {"still.jpg":"thumbs/still.webp"};\n' +
    'export const MEDIA_MANIFEST = {"images":["still.jpg"],"videos":["007.END.mp4","008.END_1.mp4"],"audio":["track.mp3"]};\n'
  );
  await writeFile(path.join(root, "index.html"),
    '<meta name="media-manifest-version" content="' + "a".repeat(40) + '"/>\n' +
    '<link rel="modulepreload" href="data/thumbs.js?v=' + "a".repeat(40) + '"/>\n'
  );
  return root;
}

test("derives the video manifest from Gallery JSON and preserves other manifest categories", async () => {
  const root = await fixture();
  try {
    const result = await syncMediaManifest({ root, version: VERSION });
    assert.deepEqual(result.videos, ["007.END.mp4", "008.END_1.mp4", "1000175719.mp4"]);
    const source = await readFile(path.join(root, "data/thumbs.js"), "utf8");
    assert.match(source, /"audio": \[\s*"track.mp3"/);
    assert.match(source, /"images": \[\s*"still.jpg"/);
    assert.match(source, new RegExp('MEDIA_MANIFEST_VERSION = "' + VERSION + '"'));
    const html = await readFile(path.join(root, "index.html"), "utf8");
    assert.ok(html.includes('content="' + VERSION + '"'));
    assert.ok(html.includes("data/thumbs.js?v=" + VERSION));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("rejects duplicate Gallery video references instead of silently deduplicating", async () => {
  const root = await fixture();
  try {
    await writeFile(path.join(root, "data/videos-01.json"), JSON.stringify({
      folder: "videos", photos: [{ file: "same.mp4" }, { file: "same.mp4" }]
    }));
    await assert.rejects(() => syncMediaManifest({ root, version: VERSION }), /Duplicate Gallery video reference/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("rejects unsafe or unsupported media filenames", async () => {
  const root = await fixture();
  try {
    await writeFile(path.join(root, "data/videos-01.json"), JSON.stringify({
      folder: "videos", photos: [{ file: "../outside.mp4" }]
    }));
    await assert.rejects(() => syncMediaManifest({ root, version: VERSION }), /unsafe or unsupported/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
