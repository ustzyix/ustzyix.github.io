import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  VIDEO_FORMATS, isPipelineVideo, normalizeMediaBaseUrl,
  resolveMediaSource, resolveVideoPreview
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

test("GitHub Actions source filters cover the runtime video format set", async () => {
  const workflow = await readFile(new URL("../.github/workflows/video-preview.yml", import.meta.url), "utf8");
  for (const ext of VIDEO_FORMATS) {
    const short = ext.slice(1);
    assert.ok(workflow.includes(`-iname '*.${short}'`), `find filter missing ${ext}`);
    assert.ok(workflow.includes(`"${ext}"`), `manifest filter missing ${ext}`);
  }
  assert.ok(workflow.includes('".preview.mp4"'), "preview output should be normalized to MP4");
});
