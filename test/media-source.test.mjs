import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  VIDEO_FORMATS, isPipelineVideo, normalizeMediaBaseUrl,
  resolveExplicitMediaSource, resolveMediaSource, resolveVideoPreview
} from "../assets/js/media-source.mjs";

test("pipeline formats match the supported video container set", () => {
  for (const ext of VIDEO_FORMATS) assert.equal(isPipelineVideo("clip" + ext), true);
  for (const ext of [".avi", ".mkv", ".gif", ".jpg"]) assert.equal(isPipelineVideo("clip" + ext), false);
  assert.equal(isPipelineVideo("CLIP.MOV"), true);
});

test("local media paths preserve repository-relative convention", () => {
  assert.equal(resolveMediaSource("clip.jpg", "images"), "./images/clip.jpg");
  assert.equal(resolveMediaSource("preview/clip.preview.mp4", "videos"), "./videos/preview/clip.preview.mp4");
});

test("explicit relative media sources resolve through external storage", () => {
  const base = "https://cdn.example.net/archive/";
  assert.equal(
    resolveExplicitMediaSource("clip.mp4", "videos", base),
    "https://cdn.example.net/archive/videos/clip.mp4"
  );
  assert.equal(
    resolveExplicitMediaSource("preview/clip.preview.mp4", "videos", base),
    "https://cdn.example.net/archive/videos/preview/clip.preview.mp4"
  );
  assert.equal(
    resolveExplicitMediaSource("./local/clip.mp4", "videos", base),
    "./local/clip.mp4"
  );
  assert.equal(
    resolveExplicitMediaSource("https://media.example.org/clip.mp4", "videos", base),
    "https://media.example.org/clip.mp4"
  );
});

test("external storage base resolves relative source and preview paths", () => {
  const base = "https://cdn.example.net/archive/";
  assert.equal(resolveMediaSource("clip.jpg", "images", base), "https://cdn.example.net/archive/images/clip.jpg");
  assert.equal(resolveVideoPreview("clip.webm", "videos", base), "https://cdn.example.net/archive/videos/preview/clip.preview.mp4");
});

test("explicit absolute sources remain unchanged", () => {
  assert.equal(resolveMediaSource("https://media.example.org/a.mp4", "videos", "https://cdn.example.net/"), "https://media.example.org/a.mp4");
});

test("rejects insecure or credential-bearing external storage URLs", () => {
  assert.throws(() => normalizeMediaBaseUrl("http://cdn.example.net/"), /HTTPS/);
  assert.throws(() => normalizeMediaBaseUrl("https://user:pass@cdn.example.net/"), /credentials/);
  assert.throws(() => normalizeMediaBaseUrl("https://cdn.example.net/?token=x"), /query/);
});

test("non-pipeline video formats have no generated preview convention", () => {
  assert.equal(resolveVideoPreview("movie.avi", "videos"), "");
});

test("GitHub Actions source discovery matches the runtime video format set", async () => {
  const workflow = await readFile(new URL("../.github/workflows/video-preview.yml", import.meta.url), "utf8");

  // Python is the single source-discovery implementation; do not reintroduce
  // the previous find/process-substitution path that left Bash's list empty.
  const sourceFilter = workflow.match(/path\.suffix\.lower\(\) in \{([^}]+)\}/);
  assert.ok(sourceFilter, "Python source-extension filter missing");

  const workflowFormats = [...sourceFilter[1].matchAll(/"([^"]+)"/g)].map((match) => match[1]);
  assert.deepEqual([...workflowFormats].sort(), [...VIDEO_FORMATS].sort(), "workflow and runtime video formats must match");

  assert.ok(workflow.includes("source_list.write_bytes"), "Python should write the shared source list");
  assert.ok(workflow.includes(String.raw`b"\0"`), "source lists must use actual NUL delimiters");
  assert.ok(workflow.includes("SOURCE_LIST MANIFEST_TEMP"), "SOURCE_LIST must be exported to Python");
  assert.ok(workflow.includes('mapfile -d \'\' -t source_files < "$SOURCE_LIST"'), "Bash should read the shared source list");
  assert.ok(workflow.includes("No source videos discovered; refusing to clean generated assets."), "empty source list must abort before cleanup");
  assert.ok(!workflow.includes('find "$VIDEO_DIR"'), "source discovery must not use the broken find path");
  assert.ok(workflow.includes(".preview.mp4"), "preview output should be normalized to MP4");
});

test("media generation workflows use independent concurrency groups and preserve remote-only sources", async () => {
  const thumbnailsWorkflow = await readFile(new URL("../.github/workflows/make-thumbs.yml", import.meta.url), "utf8");
  const videoWorkflow = await readFile(new URL("../.github/workflows/video-preview.yml", import.meta.url), "utf8");
  const concurrencyGroup = (source) => source.match(/^  group:\s*(.+)$/m)?.[1]?.trim();

  const thumbnailGroup = concurrencyGroup(thumbnailsWorkflow);
  const videoGroup = concurrencyGroup(videoWorkflow);
  assert.ok(thumbnailGroup, "thumbnail workflow concurrency group missing");
  assert.ok(videoGroup, "video workflow concurrency group missing");
  assert.notEqual(thumbnailGroup, videoGroup, "independent media workflows must not cancel each other's pending runs");

  assert.ok(
    videoWorkflow.includes("git add -A -- videos/preview videos/posters videos/.preview-manifest.json"),
    "video publishing must stage generated derivatives only"
  );
  assert.ok(
    !/^\\s*git add -A -- videos\\s*$/m.test(videoWorkflow),
    "video publishing must never stage restored original source videos"
  );
});
