import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, mkdir, writeFile, readFile, rm } from "node:fs/promises";
import { readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  validatePublicationBundle,
  stageGitPosters,
  uploadR2Previews
} from "../scripts/media-publication-preparation.mjs";

const digest = value => createHash("sha256").update(value).digest("hex");
const config = {
  configured: true, bucket: "media-assets",
  endpoint: "https://" + "a".repeat(32) + ".r2.cloudflarestorage.com",
  accessKeyId: "write-key", secretAccessKey: "write-secret"
};
async function fixture() {
  const root = await mkdtemp(path.join(os.tmpdir(), "media-publication-prep-"));
  const bundle = path.join(root, ".media-lifecycle-bundle");
  await mkdir(path.join(bundle, "previews"), { recursive: true });
  await mkdir(path.join(bundle, "posters"), { recursive: true });
  const preview = Buffer.from("verified preview bytes");
  const poster = Buffer.from("verified poster bytes");
  const item = {
    id: "videos-01:clip.mp4",
    originalKey: "videos/clip.mp4",
    originalSha256: digest(Buffer.from("original")),
    previewKey: "videos/preview/clip.preview.mp4",
    posterPath: "videos/posters/clip.webp"
  };
  const output = {
    ...item,
    previewSha256: digest(preview), previewSize: preview.length,
    posterSha256: digest(poster), posterSize: poster.length
  };
  const plan = {
    schemaVersion: 1,
    source: { commit: "a".repeat(40), repository: "owner/repo" },
    pipeline: { version: "1.0.0" },
    items: [item]
  };
  const outputs = {
    schemaVersion: 1, sourceCommit: plan.source.commit,
    pipelineVersion: plan.pipeline.version, items: [output]
  };
  await writeFile(path.join(bundle, "media-plan.json"), JSON.stringify(plan));
  await writeFile(path.join(bundle, "preview-manifest.json"), JSON.stringify(outputs));
  await writeFile(path.join(bundle, "previews/clip.preview.mp4"), preview);
  await writeFile(path.join(bundle, "posters/clip.webp"), poster);
  return { root, bundle, preview, poster, item, output };
}

test("Publication bundle verifies exact Preview and Poster hashes and sizes", async () => {
  const f = await fixture();
  try {
    const result = await validatePublicationBundle({ root: f.root });
    assert.equal(result.plan.items.length, 1);
    await writeFile(path.join(f.bundle, "previews/clip.preview.mp4"), "tampered");
    await assert.rejects(() => validatePublicationBundle({ root: f.root }), /hash or size mismatch/);
  } finally { await rm(f.root, { recursive: true, force: true }); }
});

test("Git Poster staging copies only missing verified Posters and never overwrites conflicts", async () => {
  const f = await fixture();
  try {
    const result = await stageGitPosters({ root: f.root });
    assert.deepEqual(result, { checked: 1, staged: 1 });
    assert.deepEqual(await readFile(path.join(f.root, f.item.posterPath)), f.poster);
    assert.deepEqual(await stageGitPosters({ root: f.root }), { checked: 1, staged: 0 });
    await writeFile(path.join(f.root, f.item.posterPath), "different existing poster");
    await assert.rejects(() => stageGitPosters({ root: f.root }), /refusing to overwrite/);
  } finally { await rm(f.root, { recursive: true, force: true }); }
});

test("R2 Preview publication uploads only missing Preview and verifies its remote hash", async () => {
  const f = await fixture();
  const objects = new Map();
  const uploadedKeys = [];
  const runner = args => {
    if (args[0] === "s3api" && args[1] === "head-object") {
      const key = args[args.indexOf("--key") + 1];
      const object = objects.get(key);
      if (!object) {
        const error = new Error("404 Not Found");
        error.status = 254;
        error.stderr = error.message;
        throw error;
      }
      return JSON.stringify({
        ContentLength: object.bytes.length,
        ContentType: "video/mp4",
        Metadata: { sha256: object.sha256 }
      });
    }
    if (args[0] === "s3" && args[1] === "cp") {
      const local = args[2];
      const destination = args[3];
      const key = destination.split("media-assets/")[1];
      const bytes = readFileSync(local);
      const hash = args[args.indexOf("--metadata") + 1].replace("sha256=", "");
      objects.set(key, { bytes, sha256: hash });
      uploadedKeys.push(key);
      return "";
    }
    throw new Error("Unexpected AWS command: " + args.join(" "));
  };
  try {
    const result = await uploadR2Previews({ root: f.root, config, runner });
    assert.deepEqual(result, { checked: 1, uploaded: 1, reused: 0 });
    assert.deepEqual(uploadedKeys, ["videos/preview/clip.preview.mp4"]);
    assert.equal(objects.has("videos/clip.mp4"), false);
    const second = await uploadR2Previews({ root: f.root, config, runner });
    assert.deepEqual(second, { checked: 1, uploaded: 0, reused: 1 });
  } finally { await rm(f.root, { recursive: true, force: true }); }
});

test("R2 Preview publication refuses to overwrite an existing object with different bytes", async () => {
  const f = await fixture();
  const objects = new Map([["videos/preview/clip.preview.mp4", {
    bytes: Buffer.from("different bytes"), sha256: digest(Buffer.from("different bytes"))
  }]]);
  const runner = args => {
    if (args[0] === "s3api" && args[1] === "head-object") {
      const key = args[args.indexOf("--key") + 1];
      const object = objects.get(key);
      return JSON.stringify({ ContentLength: object.bytes.length, ContentType: "video/mp4", Metadata: { sha256: object.sha256 } });
    }
    throw new Error("Upload must not be attempted for an existing conflicting key.");
  };
  try {
    await assert.rejects(() => uploadR2Previews({ root: f.root, config, runner }), /refusing overwrite/);
  } finally { await rm(f.root, { recursive: true, force: true }); }
});

test("Publication Preparation workflow is manual, candidate-only, attested, and dispatches the read-only gate", async () => {
  const workflow = await readFile(new URL("../.github/workflows/media-publication-preparation.yml", import.meta.url), "utf8");
  for (const fragment of [
    "workflow_dispatch:", "refs/heads/phase-3d/publication-preparation",
    "actions/download-artifact@", "gh attestation verify",
    "node scripts/media-publication-preparation.mjs stage-posters",
    "node scripts/media-publication-preparation.mjs upload-previews",
    "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY",
    "verify_published_assets=true", "gh run watch"
  ]) assert.ok(workflow.includes(fragment), "workflow missing " + fragment);
  assert.ok(!workflow.includes("upload-all"));
  assert.ok(!workflow.includes("wrangler deploy"));
  assert.ok(!workflow.includes("deploy-pages"));
});

test("Publishing Gate verifies the actual GitHub Pages workflow build type and fails closed", async () => {
  const workflow = await readFile(new URL("../.github/workflows/media-lifecycle.yml", import.meta.url), "utf8");
  assert.ok(workflow.includes("pages: read"));
  assert.ok(workflow.includes("gh api \"repos/$GITHUB_REPOSITORY/pages\" --jq '.build_type'"));
  assert.ok(workflow.includes('[[ "$PAGES_BUILD_TYPE" != "workflow" ]]'));
  assert.ok(!workflow.includes("vars.PAGES_DEPLOYMENT_MODE"));
});
