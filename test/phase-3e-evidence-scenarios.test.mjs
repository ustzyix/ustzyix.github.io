import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtemp, mkdir, writeFile, readFile, chmod, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { generateMedia } from "../scripts/media-lifecycle-generate.mjs";
import { validateSourceLock } from "../scripts/validate-media-lifecycle.mjs";
import { verifyR2Media, verifyGitPosters } from "../scripts/media-publishing-gate.mjs";
import { resolveVideoPreview } from "../assets/js/media-source.mjs";

const digest = value => createHash("sha256").update(value).digest("hex");
const readOnlyConfig = {
  configured: true,
  bucket: "phase-3e-fixture",
  endpoint: "https://" + "a".repeat(32) + ".r2.cloudflarestorage.com",
  accessKeyId: "read-only-fixture",
  secretAccessKey: "read-only-fixture-secret"
};

async function makeGeneratorFixture(failFirst = false) {
  const root = await mkdtemp(path.join(os.tmpdir(), "phase-3e-generator-"));
  const bin = path.join(root, "bin");
  await mkdir(bin, { recursive: true });
  await mkdir(path.join(root, "videos"), { recursive: true });
  const original = Buffer.from("synthetic-original-video");
  await writeFile(path.join(root, "videos/clip.mp4"), original);
  const marker = path.join(root, "first-failure.marker");
  const log = path.join(root, "ffmpeg.log");
  const failure = failFirst
    ? 'if (!fs.existsSync(' + JSON.stringify(marker) + ')) { fs.writeFileSync(' + JSON.stringify(marker) + ', "failed"); process.exit(23); }'
    : "";
  const script = [
    "#!/usr/bin/env node",
    'const fs = require("node:fs");',
    'const args = process.argv.slice(2);',
    'fs.appendFileSync(process.env.FFMPEG_TEST_LOG, JSON.stringify(args) + "\\n");',
    failure,
    'const output = args[args.length - 1];',
    'if (output !== "-") fs.writeFileSync(output, Buffer.from("fixture-output:" + output));'
  ].filter(Boolean).join("\n") + "\n";
  const ffmpeg = path.join(bin, "ffmpeg");
  await writeFile(ffmpeg, script);
  await chmod(ffmpeg, 0o755);
  const plan = {
    source: { commit: "b".repeat(40) },
    pipeline: { version: "1.0.0", profile: "phase-3e-fixture" },
    items: [{
      id: "videos-01:clip.mp4",
      originalKey: "videos/clip.mp4",
      originalSha256: digest(original),
      idempotencyKey: "a".repeat(64),
      previewKey: "videos/preview/clip.preview.mp4",
      posterPath: "videos/posters/clip.webp"
    }]
  };
  await writeFile(path.join(root, "media-plan.json"), JSON.stringify(plan));
  return { root, bin, log, marker };
}

async function withPath(bin, log, callback) {
  const oldPath = process.env.PATH;
  const oldLog = process.env.FFMPEG_TEST_LOG;
  process.env.PATH = bin + path.delimiter + (oldPath || "");
  process.env.FFMPEG_TEST_LOG = log;
  try { return await callback(); }
  finally {
    if (oldPath === undefined) delete process.env.PATH; else process.env.PATH = oldPath;
    if (oldLog === undefined) delete process.env.FFMPEG_TEST_LOG; else process.env.FFMPEG_TEST_LOG = oldLog;
  }
}

test("Phase 3E scenario 3: duplicate execution reuses the same idempotent outputs", async () => {
  const fixture = await makeGeneratorFixture();
  try {
    await withPath(fixture.bin, fixture.log, async () => {
      const first = await generateMedia({ root: fixture.root, planPath: "media-plan.json", cacheDir: ".cache", outputDir: "bundle" });
      const firstCalls = (await readFile(fixture.log, "utf8")).trim().split("\n").length;
      const duplicate = await generateMedia({ root: fixture.root, planPath: "media-plan.json", cacheDir: ".cache", outputDir: "bundle" });
      const allCalls = (await readFile(fixture.log, "utf8")).trim().split("\n").length;
      assert.equal(first.items[0].reused, false);
      assert.equal(duplicate.items[0].reused, true);
      assert.equal(allCalls - firstCalls, 2, "duplicate execution should only decode/validate cached Preview and Poster");
      assert.equal(duplicate.items[0].idempotencyKey, first.items[0].idempotencyKey);
    });
  } finally { await rm(fixture.root, { recursive: true, force: true }); }
});

test("Phase 3E scenario 4: failed generation can be retried without corrupting the cache", async () => {
  const fixture = await makeGeneratorFixture(true);
  try {
    await withPath(fixture.bin, fixture.log, async () => {
      await assert.rejects(
        () => generateMedia({ root: fixture.root, planPath: "media-plan.json", cacheDir: ".cache", outputDir: "bundle" }),
        /ffmpeg failed with exit code 23/
      );
      const retried = await generateMedia({ root: fixture.root, planPath: "media-plan.json", cacheDir: ".cache", outputDir: "bundle" });
      assert.equal(retried.items.length, 1);
      assert.equal(retried.items[0].reused, false);
      assert.ok(retried.items[0].previewSize > 0);
      assert.ok(retried.items[0].posterSize > 0);
    });
  } finally { await rm(fixture.root, { recursive: true, force: true }); }
});

test("Phase 3E scenario 5: Source Commit and Tree mismatches fail closed", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "phase-3e-source-lock-"));
  try {
    await mkdir(path.join(root, "data"), { recursive: true });
    const registry = JSON.stringify({ projects: [{ id: "videos-01", type: "gallery" }] });
    const detail = JSON.stringify({ folder: "videos", photos: [] });
    const manifest = 'export const MEDIA_MANIFEST = {"videos":[]};\n';
    await writeFile(path.join(root, "data/projects.json"), registry);
    await writeFile(path.join(root, "data/videos-01.json"), detail);
    await writeFile(path.join(root, "data/thumbs.js"), manifest);
    execFileSync("git", ["init", "-q"], { cwd: root });
    execFileSync("git", ["config", "user.email", "phase3e@example.invalid"], { cwd: root });
    execFileSync("git", ["config", "user.name", "Phase 3E Fixture"], { cwd: root });
    execFileSync("git", ["add", "data"], { cwd: root });
    execFileSync("git", ["commit", "-qm", "Source Lock fixture"], { cwd: root });
    const commit = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
    const tree = execFileSync("git", ["rev-parse", "HEAD^{tree}"], { cwd: root, encoding: "utf8" }).trim();
    const plan = {
      schemaVersion: 1,
      source: {
        repository: "fixture/repository",
        commit,
        tree,
        projectJsonSha256: digest(await readFile(path.join(root, "data/projects.json"))),
        manifestSha256: digest(await readFile(path.join(root, "data/thumbs.js"))),
        detailJsonSha256: { "videos-01": digest(await readFile(path.join(root, "data/videos-01.json"))) }
      },
      pipeline: { version: "1.0.0" },
      run: { id: 1, attempt: 1 }
    };
    await writeFile(path.join(root, "media-plan.json"), JSON.stringify(plan));
    const commitMismatch = structuredClone(plan);
    commitMismatch.source.commit = "f".repeat(40);
    await writeFile(path.join(root, "media-plan.json"), JSON.stringify(commitMismatch));
    const badCommit = await validateSourceLock({ root, env: { SOURCE_COMMIT: commit } });
    assert.ok(badCommit.errors.some(value => value.includes("source.commit differs from checked-out HEAD")));
    const treeMismatch = structuredClone(plan);
    treeMismatch.source.tree = "e".repeat(40);
    await writeFile(path.join(root, "media-plan.json"), JSON.stringify(treeMismatch));
    const badTree = await validateSourceLock({ root, env: { SOURCE_COMMIT: commit } });
    assert.ok(badTree.errors.some(value => value.includes("source.tree differs from checked-out tree")));
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("Phase 3E scenario 6: isolated Missing Preview blocks the R2 gate while Original remains present", async () => {
  const original = Buffer.from("locked original");
  const preview = Buffer.from("expected preview");
  const calls = [];
  const runner = args => {
    const key = args[args.indexOf("--key") + 1];
    calls.push(key);
    if (key === "videos/clip.mp4") {
      return JSON.stringify({
        ContentLength: original.length,
        ContentType: "video/mp4",
        Metadata: { sha256: digest(original) }
      });
    }
    const error = new Error("An error occurred (404) when calling the HeadObject operation: Not Found");
    error.status = 254;
    error.stderr = error.message;
    throw error;
  };
  await assert.rejects(() => verifyR2Media({
    config: readOnlyConfig,
    runner,
    plan: {
      source: { commit: "c".repeat(40) },
      pipeline: { version: "1.0.0" },
      items: [{
        id: "videos-01:clip.mp4",
        originalKey: "videos/clip.mp4",
        originalSha256: digest(original),
        r2Integrity: {
          contentLength: original.length,
          sha256: digest(original),
          remoteSha256: digest(original),
          verification: "remote-metadata-sha256-matched"
        },
        previewKey: "videos/preview/clip.preview.mp4"
      }]
    },
    outputs: {
      sourceCommit: "c".repeat(40),
      pipelineVersion: "1.0.0",
      items: [{ id: "videos-01:clip.mp4", previewSha256: digest(preview), previewSize: preview.length }]
    }
  }), error => {
    assert.match(error.message, /role=Preview/);
    assert.match(error.message, /videos\/preview\/clip\.preview\.mp4/);
    assert.doesNotMatch(error.message, /role=Original/);
    return true;
  });
  assert.deepEqual(calls, ["videos/clip.mp4", "videos/preview/clip.preview.mp4"]);
});

test("Phase 3E scenario 7: isolated Missing Poster blocks Git Poster verification", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "phase-3e-missing-poster-"));
  try {
    const plan = { items: [{
      id: "videos-01:clip.mp4",
      posterPath: "videos/posters/missing.webp"
    }] };
    const outputs = { items: [{
      id: "videos-01:clip.mp4",
      posterPath: "videos/posters/missing.webp",
      posterSha256: "d".repeat(64)
    }] };
    await assert.rejects(
      () => verifyGitPosters({ root, plan, outputs }),
      /videos\/posters\/missing\.webp/
    );
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("Phase 3E scenario 8: missing Preview remains a Preview error and never retries Original", async () => {
  const previewUrl = resolveVideoPreview("clip.mp4", "videos", "https://media.example.test/");
  assert.equal(previewUrl, "https://media.example.test/videos/preview/clip.preview.mp4");
  const loader = await readFile(new URL("../assets/js/loader.js", import.meta.url), "utf8");
  const renderer = await readFile(new URL("../assets/js/renderers.js", import.meta.url), "utf8");
  assert.match(loader, /resolveVideoPreview\(file, fDir, MEDIA_STORAGE_BASE_URL\)/);
  const errorHandlerStart = renderer.indexOf("mediaEl.onerror = () => {", renderer.indexOf("// Preview must not fall back to Original."));
  const errorHandlerEnd = renderer.indexOf("\n    };", errorHandlerStart);
  assert.ok(errorHandlerStart >= 0 && errorHandlerEnd > errorHandlerStart, "video Preview error handler must exist");
  const handler = renderer.slice(errorHandlerStart, errorHandlerEnd);
  assert.match(handler, /retrySrc/);
  assert.match(handler, /mediaEl\.dataset\.src/);
  assert.match(handler, /el\.dataset\.videoError = "preview"/);
  assert.doesNotMatch(handler, /it\.src|originalSrc|resolveMediaSource/);
  assert.match(renderer, /const previewSrc = it\.previewSrc \|\| it\.src/);
});
