import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import {
  R2_CACHE_CONTROL,
  getR2ContentType,
  getR2ObjectKey,
  readR2Config,
  collectR2UploadFiles,
  collectR2DownloadFiles,
  uploadR2Files,
  downloadR2Files
} from "../scripts/r2-storage.mjs";
import { mkdtemp, mkdir, writeFile, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const accountId = "a".repeat(32);
const uploadConfig = {
  bucket: "media-assets",
  endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
  accessKeyId: "access",
  secretAccessKey: "secret"
};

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

test("R2 configuration supports separate write and read-only credentials", () => {
  assert.deepEqual(readR2Config({}), { configured: false });
  const config = readR2Config({
    R2_ACCOUNT_ID: accountId,
    R2_BUCKET: "media-assets",
    R2_ACCESS_KEY_ID: "access",
    R2_SECRET_ACCESS_KEY: "secret"
  });
  assert.equal(config.configured, true);
  assert.equal(config.endpoint, `https://${accountId}.r2.cloudflarestorage.com`);
  const readConfig = readR2Config({
    R2_ACCOUNT_ID: accountId,
    R2_BUCKET: "media-assets",
    R2_READ_ACCESS_KEY_ID: "read-access",
    R2_READ_SECRET_ACCESS_KEY: "read-secret"
  }, "R2_READ");
  assert.equal(readConfig.accessKeyId, "read-access");
  assert.throws(() => readR2Config({
    R2_ACCOUNT_ID: "bad",
    R2_BUCKET: "media-assets",
    R2_ACCESS_KEY_ID: "access",
    R2_SECRET_ACCESS_KEY: "secret"
  }), /account ID/);
  assert.throws(() => readR2Config({
    R2_ACCOUNT_ID: accountId,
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
    const all = await collectR2UploadFiles("upload-all", root);
    assert.equal(all.length, 4);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("download planning restores only missing files listed in the generated manifest", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "r2-download-plan-"));
  try {
    await mkdir(path.join(root, "data"), { recursive: true });
    await mkdir(path.join(root, "images"), { recursive: true });
    await writeFile(path.join(root, "data", "thumbs.js"),
      'export const MEDIA_MANIFEST = {"images":["kept.jpg","remote.jpg"],"videos":["clip.mp4"],"audio":[]};');
    await writeFile(path.join(root, "images", "kept.jpg"), "already local");
    const files = await collectR2DownloadFiles("download-sources", root);
    assert.deepEqual(files.map((item) => item.key), ["images/remote.jpg", "videos/clip.mp4"]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("upload sets immutable metadata and verifies the remote SHA-256", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "r2-upload-"));
  try {
    const file = path.join(root, "clip.mp4");
    const data = Buffer.from("video payload");
    await writeFile(file, data);
    const sha256 = createHash("sha256").update(data).digest("hex");
    const calls = [];
    const runner = (args) => {
      calls.push(args);
      return args[0] === "s3api"
        ? JSON.stringify({ ContentLength: data.length, Metadata: { sha256 } })
        : "";
    };
    assert.equal(await uploadR2Files([file], uploadConfig, root, runner), 1);
    assert.ok(calls[0].includes("--cache-control"));
    assert.ok(calls[0].includes(R2_CACHE_CONTROL));
    assert.ok(calls[0].includes(`sha256=${sha256}`));
    assert.equal(calls[1][0], "s3api");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("download verifies remote size and SHA-256 before exposing the file", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "r2-download-"));
  try {
    const target = path.join(root, "videos", "clip.mp4");
    const data = Buffer.from("verified video payload");
    const sha256 = createHash("sha256").update(data).digest("hex");
    const runner = (args) => {
      if (args[0] === "s3api") {
        return JSON.stringify({ ContentLength: data.length, Metadata: { sha256 } });
      }
      writeFileSync(args[3], data);
      return "";
    };
    assert.equal(await downloadR2Files([{ key: "videos/clip.mp4", target }], uploadConfig, root, runner), 1);
    assert.deepEqual(await readFile(target), data);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("read-only download can compute a local SHA-256 when remote metadata is absent", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "r2-download-audit-"));
  try {
    const target = path.join(root, "videos", "legacy.mp4");
    const data = Buffer.from("legacy object without sha metadata");
    const calls = [];
    const runner = (args) => {
      calls.push(args);
      if (args[0] === "s3api") {
        return JSON.stringify({ ContentLength: data.length, Metadata: {} });
      }
      writeFileSync(args[3], data);
      return "";
    };
    await assert.rejects(
      () => downloadR2Files([{ key: "videos/legacy.mp4", target }], uploadConfig, root, runner),
      /missing SHA-256 metadata/
    );
    assert.equal(calls.length, 1, "default mode must stop before downloading unverified bytes");

    calls.length = 0;
    assert.equal(await downloadR2Files(
      [{ key: "videos/legacy.mp4", target }], uploadConfig, root, runner,
      { allowMissingSha256: true, writeIntegrityManifest: true }
    ), 1);
    assert.deepEqual(await readFile(target), data);
    const manifest = JSON.parse(await readFile(path.join(root, ".r2-source-integrity.json"), "utf8"));
    assert.equal(manifest.objects[0].verification, "downloaded-bytes-sha256");
    assert.equal(manifest.objects[0].contentLength, data.length);
    assert.equal(manifest.objects[0].sha256, createHash("sha256").update(data).digest("hex"));
    assert.equal(manifest.objects[0].remoteSha256, null);
    assert.ok(calls.some(args => args[0] === "s3"));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("read-only fallback never ignores a malformed or mismatching remote SHA-256", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "r2-download-bad-sha-"));
  try {
    const target = path.join(root, "videos", "clip.mp4");
    const data = Buffer.from("payload");
    const runner = (args) => {
      if (args[0] === "s3api") {
        return JSON.stringify({ ContentLength: data.length, Metadata: { sha256: "not-a-sha256" } });
      }
      writeFileSync(args[3], data);
      return "";
    };
    await assert.rejects(
      () => downloadR2Files([{ key: "videos/clip.mp4", target }], uploadConfig, root, runner,
        { allowMissingSha256: true, writeIntegrityManifest: true }),
      /malformed SHA-256 metadata/
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
