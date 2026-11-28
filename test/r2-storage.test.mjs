import test from "node:test";
import assert from "node:assert/strict";
import {
  R2_CACHE_CONTROL,
  getR2ContentType,
  getR2ObjectKey,
  readR2Config,
  collectR2UploadFiles
} from "../scripts/r2-storage.mjs";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

test("R2 cache metadata is immutable for versioned media objects", () => {
  assert.equal(R2_CACHE_CONTROL, "public, max-age=31536000, immutable");
});

test("R2 object keys preserve nested paths and reject traversal", () => {
  assert.equal(getR2ObjectKey("videos/preview/clip.preview.mp4"), "videos/preview/clip.preview.mp4");
  assert.equal(getR2ObjectKey("images/a photo (1).jpg"), "images/a photo (1).jpg");
  for (const key of ["../secret", "/absolute/file", "images/../secret", "C:/secret"]) {
    assert.throws(() => getR2ObjectKey(key), /relative path|escape/);
  }
});

test("R2 content types cover image, video, and audio formats", () => {
  assert.equal(getR2ContentType("photo.avif"), "image/avif");
  assert.equal(getR2ContentType("clip.mp4"), "video/mp4");
  assert.equal(getR2ContentType("sound.m4a"), "audio/mp4");
  assert.equal(getR2ContentType("unknown.bin"), "application/octet-stream");
});

test("R2 configuration requires all scoped credentials and validates bucket identity", () => {
  assert.deepEqual(readR2Config({}), { configured: false });
  const config = readR2Config({
    R2_ACCOUNT_ID: "a".repeat(32),
    R2_BUCKET: "media-assets",
    R2_ACCESS_KEY_ID: "access",
    R2_SECRET_ACCESS_KEY: "secret"
  });
  assert.equal(config.configured, true);
  assert.equal(config.endpoint, `https://${"a".repeat(32)}.r2.cloudflarestorage.com`);
  assert.throws(() => readR2Config({
    R2_ACCOUNT_ID: "bad",
    R2_BUCKET: "media-assets",
    R2_ACCESS_KEY_ID: "access",
    R2_SECRET_ACCESS_KEY: "secret"
  }), /account ID/);
  assert.throws(() => readR2Config({
    R2_ACCOUNT_ID: "a".repeat(32),
    R2_BUCKET: "Bad_Bucket",
    R2_ACCESS_KEY_ID: "access",
    R2_SECRET_ACCESS_KEY: "secret"
  }), /bucket name/);
});

test("source upload includes originals but excludes generated video derivatives", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "r2-media-"));
  try {
    await mkdir(path.join(root, "images"), { recursive: true });
    await mkdir(path.join(root, "videos", "preview"), { recursive: true });
    await mkdir(path.join(root, "videos", "posters"), { recursive: true });
    await mkdir(path.join(root, "audio"), { recursive: true });
    await writeFile(path.join(root, "images", "photo.jpg"), "image");
    await writeFile(path.join(root, "videos", "original.mp4"), "video");
    await writeFile(path.join(root, "videos", "preview", "original.preview.mp4"), "preview");
    await writeFile(path.join(root, "videos", "posters", "original.webp"), "poster");
    await writeFile(path.join(root, "audio", "track.mp3"), "audio");

    const sources = await collectR2UploadFiles("upload-sources", root);
    assert.deepEqual(sources.map((file) => path.relative(root, file).split(path.sep).join("/")), [
      "audio/track.mp3",
      "images/photo.jpg",
      "videos/original.mp4"
    ]);
    const previews = await collectR2UploadFiles("upload-previews", root);
    assert.deepEqual(previews.map((file) => path.relative(root, file).split(path.sep).join("/")), [
      "videos/preview/original.preview.mp4"
    ]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
