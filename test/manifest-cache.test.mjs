import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { appendCacheVersion } from "../assets/js/media-source.mjs";

const VERSION = "0123456789abcdef0123456789abcdef01234567";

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

test("thumbnail workflow derives the manifest revision from the source commit", async () => {
  const workflow = await readFile(new URL("../.github/workflows/make-thumbs.yml", import.meta.url), "utf8");
  assert.match(workflow, /MEDIA_MANIFEST_VERSION:\s*\$\{\{\s*github\.sha\s*\}\}/);
  assert.match(workflow, /export const MEDIA_MANIFEST_VERSION =/);
});
