import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, rm, readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createMediaPlan } from "../scripts/media-plan.mjs";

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
    "ref: ${{ needs.resolve-source.outputs.source_sha }}"
  ]) assert.ok(source.includes(fragment), "workflow missing " + fragment);
  assert.ok(!source.includes("upload-all"));
  assert.ok(!source.includes("git push"));
  assert.ok(!source.includes("wrangler deploy"));
});
