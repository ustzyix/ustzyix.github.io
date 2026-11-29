import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  applyContentUpdate,
  parseDataModule,
  serializeDataModule,
  validateNewMediaReferences
} from "../cms/worker/src/content-editor.mjs";

const registrySource = await readFile(new URL("../data/projects.json", import.meta.url), "utf8");
const archiveSource = await readFile(new URL("../data/archive-01.json", import.meta.url), "utf8");
const videoSource = await readFile(new URL("../data/videos-01.json", import.meta.url), "utf8");

test("content parser reads the current project registry and project data modules", () => {
  const registry = parseDataModule(registrySource);
  const archive = parseDataModule(archiveSource);
  const videos = parseDataModule(videoSource);
  assert.equal(registry.mode, "gallery");
  assert.ok(Array.isArray(registry.value.projects));
  assert.ok(registry.value.projects.length > 0);
  assert.equal(archive.mode, "default");
  assert.ok(Array.isArray(archive.value.photos));
  assert.ok(archive.value.photos.length > 0);
  assert.ok(archive.value.photos.every((photo) => typeof photo.file === "string" && photo.file.length > 0));
  assert.equal(videos.mode, "default");
  assert.equal(videos.value.folder, "videos");
  assert.ok(Array.isArray(videos.value.photos));
  assert.ok(videos.value.photos.length > 0);
  assert.ok(videos.value.photos.every((photo) => typeof photo.file === "string" && photo.file.length > 0));
});

test("content serializer produces round-trippable JavaScript data modules", () => {
  const parsed = parseDataModule(archiveSource);
  const serialized = serializeDataModule(parsed.value, "default");
  const roundTrip = parseDataModule(serialized);
  assert.deepEqual(roundTrip.value, parsed.value);
  assert.equal(roundTrip.mode, "default");
});

test("content update changes only selected project metadata and media records", () => {
  const registry = parseDataModule(registrySource).value;
  const detail = parseDataModule(archiveSource).value;
  const photos = detail.photos.map((photo) => ({ ...photo }));
  photos[0].title = "Updated title";
  const result = applyContentUpdate(registry, detail, {
    projectId: "archive-01",
    title: "Archive Updated",
    sub: "Color Studies",
    year: "2025 — 2027",
    photos
  }, "archive-01");
  assert.equal(result.registry.projects[0].title, "Archive Updated");
  assert.equal(result.registry.projects[1].title, "Motion");
  assert.equal(result.detail.photos[0].title, "Updated title");
  assert.equal(result.detail.photos[0].exif.camera, detail.photos[0].exif.camera);
  assert.equal(detail.photos[0].title, "Crimson — 01");
});

test("content update rejects unregistered projects, paths, and media type mismatches", () => {
  const registry = parseDataModule(registrySource).value;
  const archive = parseDataModule(archiveSource).value;
  const base = {
    projectId: "archive-01",
    title: "Archive",
    sub: "Color Grading",
    year: "2024 — 2026",
    photos: archive.photos
  };
  assert.throws(() => applyContentUpdate(registry, archive, { ...base, projectId: "unknown" }, "unknown"));
  assert.throws(() => applyContentUpdate(registry, archive, {
    ...base,
    photos: [{ file: "../escape.jpg", title: "Bad" }]
  }, "archive-01"));
  assert.throws(() => applyContentUpdate(registry, archive, {
    ...base,
    photos: [{ file: "clip.mp4", title: "Wrong type" }]
  }, "archive-01"));
});

test("content parser rejects executable expressions and unsafe object keys", () => {
  assert.throws(() => parseDataModule("export default { value: () => 1 };"));
  assert.throws(() => parseDataModule('export default {"__proto__": {"admin": true}};'));
});


test("new media references must exist in the matching R2 folder", async () => {
  const checked = [];
  const bucket = {
    async head(key) {
      checked.push(key);
      return key === "images/new-upload.jpg" ? { key } : null;
    }
  };
  const existing = [{ file: "existing.jpg", title: "Existing" }];
  const next = [
    { file: "existing.jpg", title: "Existing" },
    { file: "new-upload.jpg", title: "New upload" }
  ];
  assert.equal(await validateNewMediaReferences(existing, next, "images", bucket), true);
  assert.deepEqual(checked, ["images/new-upload.jpg"]);
  await assert.rejects(
    validateNewMediaReferences(existing, [...next, { file: "missing.jpg", title: "Missing" }], "images", bucket),
    /R2 media object not found/
  );
});

test("new media reference validation rejects paths and mismatched folders", async () => {
  const bucket = { async head() { return { key: "unused" }; } };
  await assert.rejects(
    validateNewMediaReferences([], [{ file: "../escape.jpg", title: "Bad" }], "images", bucket),
    /invalid filename/
  );
  await assert.rejects(
    validateNewMediaReferences([], [{ file: "clip.mp4", title: "Wrong type" }], "images", bucket),
    /invalid filename/
  );
});


test("Content Studio exposes the structured editor, R2 media picker, and publishing workflow", async () => {
  const html = await readFile(new URL("../.github/cms/public/admin/index.html", import.meta.url), "utf8");
  const js = await readFile(new URL("../.github/cms/public/admin/admin.js", import.meta.url), "utf8");
  assert.match(html, /data-view="content"/);
  assert.match(html, /data-view="publishing"/);
  assert.match(html, /id="content-project-select"/);
  assert.match(html, /id="content-photos-json"/);
  assert.match(html, /id="content-media-select"/);
  assert.match(html, /id="add-content-media-button"/);
  assert.match(html, /id="content-media-list"/);
  assert.match(html, /Advanced JSON/);
  assert.match(js, /async function loadContentProjects/);
  assert.match(js, /async function createContentPullRequest/);
  assert.match(js, /function addSelectedContentMedia/);
  assert.match(html, /id="add-blank-content-media-button"/);
  assert.match(js, /function addBlankContentMedia/);
  assert.match(js, /data-media-field="file"/);
  assert.match(js, /function renderContentMediaEntries/);
  assert.match(js, /data-exif-field/);
  assert.match(js, /data-media-action="up"/);
  assert.match(js, /data-media-action="down"/);
  assert.match(js, /function applyContentJson/);
  assert.match(js, /structuredClone\(state\.contentDraftPhotos\)/);
  assert.match(js, /\/api\/content\/publish/);
});
