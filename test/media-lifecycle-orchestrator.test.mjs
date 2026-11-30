import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, rm, readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createMediaPlan } from "../scripts/media-plan.mjs";
import { validateSourceLock } from "../scripts/validate-media-lifecycle.mjs";

test("Media Plan locks JSON and Manifest inputs and derives stable per-media idempotency", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "media-plan-"));
  try {
    await mkdir(path.join(root, "data"), { recursive: true });
    await mkdir(path.join(root, "videos"), { recursive: true });
    await writeFile(path.join(root, "data/projects.json"), JSON.stringify({ projects: [{ id: "videos-01", type: "gallery" }] }));
    await writeFile(path.join(root, "data/videos-01.json"), JSON.stringify({ folder: "videos", photos: [{ file: "clip.mp4" }] }));
    await writeFile(path.join(root, "data/thumbs.js"), 'export const MEDIA_MANIFEST = {"videos":["clip.mp4"]};\n');
    await writeFile(path.join(root, "videos/clip.mp4"), Buffer.from("original-video-bytes"));
    const env = {
      SOURCE_COMMIT: "a".repeat(40), SOURCE_TREE: "b".repeat(40),
      GITHUB_REPOSITORY: "owner/repo", GITHUB_RUN_ID: "12", GITHUB_RUN_ATTEMPT: "1"
    };
    const first = await createMediaPlan({ root, env });
    const second = await createMediaPlan({ root, env });
    assert.equal(first.plan.items[0].idempotencyKey, second.plan.items[0].idempotencyKey);
    assert.equal(first.plan.source.commit, env.SOURCE_COMMIT);
    assert.match(first.plan.source.detailJsonSha256["videos-01"], /^[a-f0-9]{64}$/);
    assert.match(first.plan.items[0].originalSha256, /^[a-f0-9]{64}$/);
    assert.match(first.cacheKey, /^[a-f0-9]{64}$/);
    const saved = JSON.parse(await readFile(path.join(root, "media-plan.json"), "utf8"));
    assert.equal(saved.items.length, 1);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("Media Plan fails closed when Project JSON is missing from Manifest", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "media-plan-mismatch-"));
  try {
    await mkdir(path.join(root, "data"), { recursive: true });
    await mkdir(path.join(root, "videos"), { recursive: true });
    await writeFile(path.join(root, "data/projects.json"), JSON.stringify({ projects: [{ id: "videos-01", type: "gallery" }] }));
    await writeFile(path.join(root, "data/videos-01.json"), JSON.stringify({ folder: "videos", photos: [{ file: "missing.mp4" }] }));
    await writeFile(path.join(root, "data/thumbs.js"), 'export const MEDIA_MANIFEST = {"videos":[]};\n');
    await assert.rejects(() => createMediaPlan({
      root, env: { SOURCE_COMMIT: "a".repeat(40), SOURCE_TREE: "b".repeat(40), GITHUB_RUN_ID: "1", GITHUB_RUN_ATTEMPT: "1" }
    }), /missing from MEDIA_MANIFEST/);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("Orchestrator workflow declares source-locked DAG, concurrency, cache and artifact attestation", async () => {
  const source = await readFile(new URL("../.github/workflows/media-lifecycle.yml", import.meta.url), "utf8");
  for (const fragment of [
    "concurrency:", "cancel-in-progress: false", "resolve-source:", "validate-source:",
    "prepare-media:", "generate-media:", "verify-artifact:", "attest-artifact:",
    "artifact-ready:", "media-lifecycle-bundle", "actions/attest@", "actions/cache/restore@",
    "node scripts/validate-media-lifecycle.mjs --pre-generation",
    "SOURCE_COMMIT: ${{ needs.resolve-source.outputs.source_sha }}",
    "ref: ${{ needs.resolve-source.outputs.source_sha }}"
  ]) assert.ok(source.includes(fragment), "workflow missing " + fragment);
  assert.ok(source.includes("push:\n    branches:\n      - phase-3d/publication-preparation"));
  assert.ok(source.includes("'.github/workflows/media-lifecycle.yml'"));
  const pushSection = source.split("  push:")[1]?.split("  pull_request:")[0] || "";
  assert.ok(pushSection.includes("'data/projects.json'"));
  assert.ok(!pushSection.includes("'test/**'"), "test-only commits must not launch media generation");
  const integration = await readFile(new URL("../.github/workflows/media-lifecycle-integration-tests.yml", import.meta.url), "utf8");
  assert.ok(integration.includes("Protected workflow changes differ from the two explicitly reviewed workflow boundaries."));
  assert.ok(integration.includes("exact candidate push-trigger addition"));
  assert.ok(integration.includes("a7dd785fd94190f90f572b9baca7bb8f426906ba"), "Publication Preparation workflow must remain at the reviewed candidate baseline");
  assert.ok(!source.includes("upload-all"));
  assert.ok(!source.includes("git push"));
  assert.ok(!source.includes("wrangler deploy"));
});

test("Source Lock verifies commit, tree, registry, Manifest, and each Gallery detail digest", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "source-lock-"));
  const digest = value => createHash("sha256").update(value).digest("hex");
  try {
    await mkdir(path.join(root, "data"), { recursive: true });
    const registry = JSON.stringify({ projects: [{ id: "videos-01", type: "gallery" }] });
    const detail = JSON.stringify({ folder: "videos", photos: [] });
    const manifest = 'export const MEDIA_MANIFEST = {"videos":[]};\n';
    await writeFile(path.join(root, "data/projects.json"), registry);
    await writeFile(path.join(root, "data/videos-01.json"), detail);
    await writeFile(path.join(root, "data/thumbs.js"), manifest);
    execFileSync("git", ["init", "-q"], { cwd: root });
    execFileSync("git", ["config", "user.email", "test@example.invalid"], { cwd: root });
    execFileSync("git", ["config", "user.name", "Test"], { cwd: root });
    execFileSync("git", ["add", "data"], { cwd: root });
    execFileSync("git", ["commit", "-qm", "fixture"], { cwd: root });
    const commit = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
    const tree = execFileSync("git", ["rev-parse", "HEAD^{tree}"], { cwd: root, encoding: "utf8" }).trim();
    const plan = {
      schemaVersion: 1,
      source: {
        repository: "owner/repo", commit, tree,
        projectJsonSha256: digest(registry), manifestSha256: digest(manifest),
        detailJsonSha256: { "videos-01": digest(detail) }
      },
      pipeline: { version: "1.0.0" }, run: { id: 1, attempt: 1 }
    };
    await writeFile(path.join(root, "media-plan.json"), JSON.stringify(plan));
    const valid = await validateSourceLock({ root, env: { GITHUB_SHA: commit } });
    assert.deepEqual(valid.errors, []);
    const validPullRequestLock = await validateSourceLock({ root, env: { GITHUB_SHA: "f".repeat(40), SOURCE_COMMIT: commit } });
    assert.deepEqual(validPullRequestLock.errors, [], "explicit Source Commit must take precedence over PR merge SHA");
    const lockedPlan = JSON.parse(await readFile(path.join(root, "media-plan.json"), "utf8"));
    lockedPlan.source.commit = "f".repeat(40);
    await writeFile(path.join(root, "media-plan.json"), JSON.stringify(lockedPlan));
    const invalidCommit = await validateSourceLock({ root, env: { SOURCE_COMMIT: commit } });
    assert.ok(invalidCommit.errors.some(value => value.includes("source.commit differs from checked-out HEAD")));
    lockedPlan.source.commit = commit;
    lockedPlan.source.tree = "e".repeat(40);
    await writeFile(path.join(root, "media-plan.json"), JSON.stringify(lockedPlan));
    const invalidTree = await validateSourceLock({ root, env: { SOURCE_COMMIT: commit } });
    assert.ok(invalidTree.errors.some(value => value.includes("source.tree differs from checked-out tree")));
    lockedPlan.source.tree = tree;
    await writeFile(path.join(root, "media-plan.json"), JSON.stringify(lockedPlan));
    await writeFile(path.join(root, "data/videos-01.json"), JSON.stringify({ folder: "videos", photos: [{ file: "changed.mp4" }] }));
    const invalid = await validateSourceLock({ root, env: { GITHUB_SHA: commit } });
    assert.ok(invalid.errors.some(value => value.includes("videos-01.json SHA-256 mismatch")));
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("Media Plan requires and binds read-only R2 integrity evidence when enabled", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "media-plan-r2-integrity-"));
  try {
    await mkdir(path.join(root, "data"), { recursive: true });
    await mkdir(path.join(root, "videos"), { recursive: true });
    const registry = JSON.stringify({ projects: [{ id: "videos-01", type: "gallery" }] });
    const detail = JSON.stringify({ folder: "videos", photos: [{ file: "clip.mp4" }] });
    const manifest = 'export const MEDIA_MANIFEST = {"videos":["clip.mp4"]};\n';
    const bytes = Buffer.from("read-only R2 Original bytes");
    const digest = createHash("sha256").update(bytes).digest("hex");
    await writeFile(path.join(root, "data/projects.json"), registry);
    await writeFile(path.join(root, "data/videos-01.json"), detail);
    await writeFile(path.join(root, "data/thumbs.js"), manifest);
    await writeFile(path.join(root, "videos/clip.mp4"), bytes);
    await writeFile(path.join(root, ".r2-source-integrity.json"), JSON.stringify({
      schemaVersion: 1,
      objects: [{
        key: "videos/clip.mp4", contentLength: bytes.length, sha256: digest,
        remoteSha256: null, verification: "downloaded-bytes-sha256"
      }]
    }));
    const env = {
      SOURCE_COMMIT: "a".repeat(40), SOURCE_TREE: "b".repeat(40),
      GITHUB_REPOSITORY: "owner/repo", GITHUB_RUN_ID: "13", GITHUB_RUN_ATTEMPT: "1",
      REQUIRE_R2_SOURCE_INTEGRITY: "1"
    };
    const result = await createMediaPlan({ root, env });
    assert.equal(result.plan.items[0].originalSha256, digest);
    assert.equal(result.plan.items[0].r2Integrity.sha256, digest);
    assert.equal(result.plan.items[0].r2Integrity.verification, "downloaded-bytes-sha256");
    assert.match(result.plan.source.r2IntegrityManifestSha256, /^[a-f0-9]{64}$/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("Candidate push trigger is limited to media-relevant Candidate Branch commits", async () => {
  const workflow = await readFile(new URL("../.github/workflows/media-lifecycle.yml", import.meta.url), "utf8");
  const push = workflow.split("  push:")[1]?.split("  pull_request:")[0] || "";
  assert.ok(push.includes("phase-3d/publication-preparation"));
  assert.ok(push.includes("'.github/workflows/media-lifecycle.yml'"));
  assert.ok(!push.includes("'test/**'"));
  assert.ok(!push.includes("main"));
});
