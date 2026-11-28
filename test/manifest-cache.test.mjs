import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { appendCacheVersion, isExternalMediaUrl } from "../assets/js/media-source.mjs";

const VERSION = "0123456789abcdef0123456789abcdef01234567";

test("distinguishes external media URLs from repository-relative paths", () => {
  for (const value of [
    "https://cdn.example.test/image.webp",
    "http://localhost:4173/image.webp",
    "data:image/png;base64,AAAA",
    "blob:https://example.test/id",
    "//cdn.example.test/image.webp"
  ]) {
    assert.equal(isExternalMediaUrl(value), true);
  }
  for (const value of ["./images/image.webp", "../images/image.webp", "/images/image.webp"]) {
    assert.equal(isExternalMediaUrl(value), false);
  }
});

test("adds the manifest revision to generated relative asset URLs", () => {
  assert.equal(
    appendCacheVersion("./images/photo.webp", VERSION),
    `./images/photo.webp?v=${VERSION}`
  );
});

test("preserves existing query parameters and URL fragments", () => {
  assert.equal(
    appendCacheVersion("./media/file.mp4?download=1#preview", VERSION),
    `./media/file.mp4?download=1&v=${VERSION}#preview`
  );
  assert.equal(
    appendCacheVersion("./media/file.mp4?v=old&download=1", VERSION),
    `./media/file.mp4?download=1&v=${VERSION}`
  );
});

test("does not alter data/blob URLs or accept malformed revisions", () => {
  assert.equal(appendCacheVersion("data:image/png;base64,AAAA", VERSION), "data:image/png;base64,AAAA");
  assert.equal(appendCacheVersion("blob:https://example.test/id", VERSION), "blob:https://example.test/id");
  assert.equal(appendCacheVersion("./images/photo.webp", "latest"), "./images/photo.webp");
  assert.equal(appendCacheVersion("./images/photo.webp", ""), "./images/photo.webp");
});

test("generated manifest exports a full commit-SHA cache version", async () => {
  const source = await readFile(new URL("../data/thumbs.js", import.meta.url), "utf8");
  const match = source.match(/export const MEDIA_MANIFEST_VERSION = "([a-f0-9]{40})";/i);
  assert.ok(match, "MEDIA_MANIFEST_VERSION must be a 40-character commit SHA");
});

test("thumbnail workflow derives and publishes the manifest revision", async () => {
  const workflow = await readFile(new URL("../.github/workflows/make-thumbs.yml", import.meta.url), "utf8");
  assert.match(workflow, /MEDIA_MANIFEST_VERSION:\s*\$\{\{\s*github\.sha\s*\}\}/);
  assert.match(workflow, /export const MEDIA_MANIFEST_VERSION =/);
  assert.ok(workflow.includes("git add thumbs data/thumbs.js index.html"));
  assert.ok(workflow.includes("artifact-manifest.mjs create .ci-thumb-artifact-manifest.json thumbs data/thumbs.js index.html build-environment.json"));
  assert.ok(workflow.includes("artifact-manifest.mjs verify .ci-thumb-artifact-manifest.json thumbs data/thumbs.js index.html build-environment.json"));
});

test("HTML bootstrap and module preload use the generated manifest revision", async () => {
  const manifest = await readFile(new URL("../data/thumbs.js", import.meta.url), "utf8");
  const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
  const version = manifest.match(/export const MEDIA_MANIFEST_VERSION = "([a-f0-9]{40})";/i)?.[1];
  assert.ok(version);
  assert.ok(html.includes(`<meta name="media-manifest-version" content="${version}"`));
  assert.ok(html.includes(`href="data/thumbs.js?v=${version}"`));
});
