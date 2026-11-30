import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, mkdir, writeFile, readFile, stat, chmod, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { generateMedia } from "../scripts/media-lifecycle-generate.mjs";

const sha256 = bytes => createHash("sha256").update(bytes).digest("hex");

test("Media Generator creates isolated Preview and Poster outputs and reuses valid cache", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "media-generator-"));
  const bin = path.join(root, "bin");
  const originalPath = process.env.PATH;
  const originalLog = process.env.FFMPEG_TEST_LOG;
  const logPath = path.join(root, "ffmpeg.log");
  try {
    await mkdir(bin, { recursive: true });
    await mkdir(path.join(root, "videos"), { recursive: true });
    const fakeFfmpeg = path.join(bin, "ffmpeg");
    await writeFile(fakeFfmpeg, [
      "#!/usr/bin/env node",
      'const fs = require("node:fs");',
      'const path = require("node:path");',
      "const args = process.argv.slice(2);",
      'fs.appendFileSync(process.env.FFMPEG_TEST_LOG, JSON.stringify(args) + "\\n");',
      'const output = args[args.length - 1];',
      'if (output !== "-") fs.writeFileSync(output, Buffer.from("synthetic-ffmpeg:" + path.basename(output)));',
      ""
    ].join("\n"));
    await chmod(fakeFfmpeg, 0o755);
    process.env.PATH = bin + path.delimiter + (originalPath || "");
    process.env.FFMPEG_TEST_LOG = logPath;

    const original = Buffer.from("synthetic source video");
    await writeFile(path.join(root, "videos/source.mp4"), original);
    const plan = {
      source: { commit: "b".repeat(40) }, pipeline: { version: "1.0.0", profile: "fixture" },
      items: [{
        id: "videos-01:source.mp4", originalKey: "videos/source.mp4",
        originalSha256: sha256(original), idempotencyKey: "a".repeat(64),
        previewKey: "videos/preview/source.preview.mp4", posterPath: "videos/posters/source.webp"
      }]
    };
    await writeFile(path.join(root, "media-plan.json"), JSON.stringify(plan));
    const first = await generateMedia({ root, planPath: "media-plan.json", cacheDir: ".cache", outputDir: "bundle" });
    assert.equal(first.items.length, 1);
    assert.equal(first.items[0].reused, false);
    assert.match(first.items[0].previewSha256, /^[a-f0-9]{64}$/);
    assert.match(first.items[0].posterSha256, /^[a-f0-9]{64}$/);
    assert.ok((await stat(path.join(root, "bundle/previews/source.preview.mp4"))).size > 0);
    assert.ok((await stat(path.join(root, "bundle/posters/source.webp"))).size > 0);
    const callsAfterGenerate = (await readFile(logPath, "utf8")).trim().split("\n").length;
    assert.equal(callsAfterGenerate, 3);

    const second = await generateMedia({ root, planPath: "media-plan.json", cacheDir: ".cache", outputDir: "bundle" });
    assert.equal(second.items[0].reused, true);
    const callsAfterReuse = (await readFile(logPath, "utf8")).trim().split("\n").length;
    assert.equal(callsAfterReuse - callsAfterGenerate, 2);

    await writeFile(path.join(root, "videos/source.mp4"), "changed source bytes");
    await assert.rejects(
      () => generateMedia({ root, planPath: "media-plan.json", cacheDir: ".cache", outputDir: "bundle" }),
      /Source hash changed after lock/
    );
  } finally {
    if (originalPath === undefined) delete process.env.PATH; else process.env.PATH = originalPath;
    if (originalLog === undefined) delete process.env.FFMPEG_TEST_LOG; else process.env.FFMPEG_TEST_LOG = originalLog;
    await rm(root, { recursive: true, force: true });
  }
});
