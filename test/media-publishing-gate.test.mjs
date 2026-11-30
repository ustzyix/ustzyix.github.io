import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, mkdir, writeFile, readFile, rm } from "node:fs/promises";
import { writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import "./phase-3e-coverage.test.mjs";
import {
  verifyR2Media,
  verifyGitPosters,
  validateRuntimeReferences
} from "../scripts/media-publishing-gate.mjs";

const digest = value => createHash("sha256").update(value).digest("hex");
const config = {
  configured: true,
  bucket: "media-assets",
  endpoint: "https://" + "a".repeat(32) + ".r2.cloudflarestorage.com",
  accessKeyId: "read-only",
  secretAccessKey: "read-only-secret"
};

test("R2 gate verifies Original and Preview using read-only HEAD metadata", async () => {
  const original = Buffer.from("original bytes");
  const preview = Buffer.from("preview bytes");
  const objects = new Map([
    ["videos/clip.mp4", original],
    ["videos/preview/clip.preview.mp4", preview]
  ]);
  const commands = [];
  const runner = (args) => {
    commands.push(args);
    if (args[0] === "s3api") {
      const key = args[args.indexOf("--key") + 1];
      const bytes = objects.get(key);
      return JSON.stringify({
        ContentLength: bytes.length,
        ContentType: "video/mp4",
        Metadata: { sha256: digest(bytes) }
      });
    }
    throw new Error("Unexpected R2 command: " + args.join(" "));
  };
  const result = await verifyR2Media({
    config, runner,
    plan: { source: { commit: "a".repeat(40) }, pipeline: { version: "1.0.0" }, items: [{
      id: "videos-01:clip.mp4", originalKey: "videos/clip.mp4",
      originalSha256: digest(original),
      r2Integrity: { contentLength: original.length, sha256: digest(original), verification: "downloaded-bytes-sha256", remoteSha256: null },
      previewKey: "videos/preview/clip.preview.mp4"
    }] },
    outputs: { sourceCommit: "a".repeat(40), pipelineVersion: "1.0.0", items: [{
      id: "videos-01:clip.mp4", previewSha256: digest(preview),
      previewSize: preview.length
    }] }
  });
  assert.equal(result.checked, 2);
  assert.equal(commands.length, 2);
  assert.ok(commands.every(args => args[0] === "s3api" && args[1] === "head-object"));
});

test("R2 gate reports every missing Object Key with role, operation, and AWS error", async () => {
  const original = Buffer.from("original bytes");
  const preview = Buffer.from("preview bytes");
  const seenKeys = [];
  const runner = (args) => {
    const key = args[args.indexOf("--key") + 1];
    seenKeys.push(key);
    const error = new Error("An error occurred (404) when calling the HeadObject operation: Not Found");
    error.status = 254;
    error.stderr = error.message;
    throw error;
  };
  await assert.rejects(() => verifyR2Media({
    config, runner,
    plan: { source: { commit: "a".repeat(40) }, pipeline: { version: "1.0.0" }, items: [{
      id: "videos-01:clip.mp4", originalKey: "videos/clip.mp4",
      originalSha256: digest(original),
      r2Integrity: { contentLength: original.length, sha256: digest(original), verification: "downloaded-bytes-sha256", remoteSha256: null },
      previewKey: "videos/preview/clip.preview.mp4"
    }] },
    outputs: { sourceCommit: "a".repeat(40), pipelineVersion: "1.0.0", items: [{
      id: "videos-01:clip.mp4", previewSha256: digest(preview), previewSize: preview.length
    }] }
  }), error => {
    assert.match(error.message, /R2 Verification failed for 2 object\(s\)/);
    assert.match(error.message, /role=Original/);
    assert.match(error.message, /key=videos\/clip\.mp4/);
    assert.match(error.message, /role=Preview/);
    assert.match(error.message, /key=videos\/preview\/clip\.preview\.mp4/);
    assert.match(error.message, /operation=HeadObject/);
    assert.match(error.message, /awsExitCode=254/);
    assert.match(error.message, /404/);
    assert.match(error.message, /Not Found/);
    return true;
  });
  assert.deepEqual(seenKeys, ["videos/clip.mp4", "videos/preview/clip.preview.mp4"]);
});

test("R2 gate downloads and hashes read-only when SHA metadata is absent", async () => {
  const original = Buffer.from("original bytes without remote metadata");
  const preview = Buffer.from("preview bytes with remote metadata");
  const objects = new Map([
    ["videos/clip.mp4", original],
    ["videos/preview/clip.preview.mp4", preview]
  ]);
  const commands = [];
  const runner = (args) => {
    commands.push(args);
    if (args[0] === "s3api") {
      const key = args[args.indexOf("--key") + 1];
      const bytes = objects.get(key);
      return JSON.stringify({
        ContentLength: bytes.length,
        ContentType: "video/mp4",
        Metadata: key === "videos/clip.mp4" ? {} : { sha256: digest(bytes) }
      });
    }
    if (args[0] === "s3" && args[1] === "cp") {
      const key = args[2].replace("s3://media-assets/", "");
      writeFileSync(args[3], objects.get(key));
      return "";
    }
    throw new Error("Unexpected R2 command: " + args.join(" "));
  };
  const result = await verifyR2Media({
    config, runner,
    plan: { source: { commit: "a".repeat(40) }, pipeline: { version: "1.0.0" }, items: [{
      id: "videos-01:clip.mp4", originalKey: "videos/clip.mp4",
      originalSha256: digest(original),
      r2Integrity: { contentLength: original.length, sha256: digest(original), verification: "downloaded-bytes-sha256", remoteSha256: null },
      previewKey: "videos/preview/clip.preview.mp4"
    }] },
    outputs: { sourceCommit: "a".repeat(40), pipelineVersion: "1.0.0", items: [{
      id: "videos-01:clip.mp4", previewSha256: digest(preview),
      previewSize: preview.length
    }] }
  });
  assert.equal(result.checked, 2);
  assert.ok(result.objects.some(item => item.verification === "read-only-download-sha256-matched"));
  assert.ok(commands.some(args => args[0] === "s3" && args[1] === "cp"));
  assert.ok(!commands.some(args => args.some(value => /put-object|delete-object|upload/i.test(value))));
});

test("R2 gate fails closed when remote bytes do not match the locked Original hash", async () => {
  const original = Buffer.from("expected original");
  const wrong = Buffer.from("different remote bytes");
  const preview = Buffer.from("preview bytes");
  const objects = new Map([
    ["videos/clip.mp4", wrong],
    ["videos/preview/clip.preview.mp4", preview]
  ]);
  const runner = (args) => {
    if (args[0] === "s3api") {
      const key = args[args.indexOf("--key") + 1];
      const bytes = objects.get(key);
      return JSON.stringify({ ContentLength: bytes.length, ContentType: "video/mp4", Metadata: {} });
    }
    if (args[0] === "s3" && args[1] === "cp") {
      const key = args[2].replace("s3://media-assets/", "");
      writeFileSync(args[3], objects.get(key));
      return "";
    }
    throw new Error("Unexpected command");
  };
  await assert.rejects(() => verifyR2Media({
    config, runner,
    plan: { source: { commit: "a".repeat(40) }, pipeline: { version: "1.0.0" }, items: [{
      id: "videos-01:clip.mp4", originalKey: "videos/clip.mp4",
      originalSha256: digest(original), r2Integrity: { contentLength: wrong.length, sha256: digest(original), verification: "downloaded-bytes-sha256", remoteSha256: null },
      previewKey: "videos/preview/clip.preview.mp4"
    }] },
    outputs: { sourceCommit: "a".repeat(40), pipelineVersion: "1.0.0", items: [{
      id: "videos-01:clip.mp4", previewSha256: digest(preview), previewSize: preview.length
    }] }
  }), /Read-only R2 byte verification failed/);
});

test("Git Poster gate requires the committed Poster hash to match the generated Artifact", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "publishing-git-poster-"));
  try {
    await mkdir(path.join(root, "videos/posters"), { recursive: true });
    const poster = Buffer.from("poster bytes");
    await writeFile(path.join(root, "videos/posters/clip.webp"), poster);
    const plan = { items: [{ id: "videos-01:clip.mp4", posterPath: "videos/posters/clip.webp" }] };
    const outputs = { items: [{
      id: "videos-01:clip.mp4", posterPath: "videos/posters/clip.webp",
      posterSha256: digest(poster)
    }] };
    const valid = await verifyGitPosters({ root, plan, outputs });
    assert.equal(valid.checked, 1);
    await writeFile(path.join(root, "videos/posters/clip.webp"), "different poster");
    await assert.rejects(() => verifyGitPosters({ root, plan, outputs }), /SHA-256 differs/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("Runtime gate accepts the current empty-preview convention and checks manifest parity", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "publishing-runtime-"));
  try {
    await mkdir(path.join(root, "data"), { recursive: true });
    await writeFile(path.join(root, "data/projects.json"), JSON.stringify({
      projects: [{ id: "videos-01", type: "gallery", data: "data/videos-01.js" }]
    }));
    await writeFile(path.join(root, "data/videos-01.js"), 'import data from "./videos-01.json"; export default data;\n');
    await writeFile(path.join(root, "data/videos-01.json"), JSON.stringify({
      folder: "videos", photos: [{ file: "clip.mp4", preview: "" }]
    }));
    await writeFile(path.join(root, "data/thumbs.js"),
      'export const MEDIA_MANIFEST_VERSION = "' + "a".repeat(40) + '";\n' +
      'export const MEDIA_MANIFEST = {"videos":["clip.mp4"]};\n'
    );
    await writeFile(path.join(root, "index.html"),
      '<meta name="media-manifest-version" content="' + "a".repeat(40) + '"/>\\n' +
      '<link rel="modulepreload" href="data/thumbs.js?v=' + "a".repeat(40) + '"/>\\n'
    );
    await writeFile(path.join(root, "data/media-storage.js"),
      'export const MEDIA_STORAGE_BASE_URL = "https://media.example.test/";\n'
    );
    const result = await validateRuntimeReferences({
      root,
      plan: { items: [{
        originalKey: "videos/clip.mp4",
        previewKey: "videos/preview/clip.preview.mp4",
        posterPath: "videos/posters/clip.webp"
      }] }
    });
    assert.equal(result.checked, 1);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("Runtime gate rejects a preview reference that resolves to the Original", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "publishing-runtime-invalid-"));
  try {
    await mkdir(path.join(root, "data"), { recursive: true });
    await writeFile(path.join(root, "data/projects.json"), JSON.stringify({
      projects: [{ id: "videos-01", type: "gallery" }]
    }));
    await writeFile(path.join(root, "data/videos-01.js"), 'import data from "./videos-01.json"; export default data;\n');
    await writeFile(path.join(root, "data/videos-01.json"), JSON.stringify({
      folder: "videos", photos: [{ file: "clip.mp4", preview: "clip.mp4" }]
    }));
    await writeFile(path.join(root, "data/thumbs.js"),
      'export const MEDIA_MANIFEST_VERSION = "' + "a".repeat(40) + '";\n' +
      'export const MEDIA_MANIFEST = {"videos":["clip.mp4"]};\n'
    );
    await writeFile(path.join(root, "index.html"),
      '<meta name="media-manifest-version" content="' + "a".repeat(40) + '"/>\\n' +
      '<link rel="modulepreload" href="data/thumbs.js?v=' + "a".repeat(40) + '"/>\\n'
    );
    await writeFile(path.join(root, "data/media-storage.js"),
      'export const MEDIA_STORAGE_BASE_URL = "https://media.example.test/";\n'
    );
    await assert.rejects(() => validateRuntimeReferences({
      root, plan: { items: [{ originalKey: "videos/clip.mp4", previewKey: "videos/preview/clip.preview.mp4", posterPath: "videos/posters/clip.webp" }] }
    }), /Runtime Reference Validation failed/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("Publishing Gate workflow has no publish, upload, or deployment job", async () => {
  const workflow = await readFile(new URL("../.github/workflows/media-lifecycle.yml", import.meta.url), "utf8");
  for (const fragment of ["verify-r2:", "verify-git:", "validate-runtime:", "deployment-gate:", "gh api \"repos/$GITHUB_REPOSITORY/pages\" --jq '.build_type'", "PAGES_BUILD_TYPE", '"workflow"', "refusing to pass the Deployment Gate"]) {
    assert.ok(workflow.includes(fragment), "workflow missing " + fragment);
  }
  assert.ok(!workflow.includes("deploy-pages"));
  assert.ok(!workflow.includes("wrangler deploy"));
  assert.ok(!workflow.includes("upload-previews"));
  assert.ok(!workflow.includes("upload-all"));
  assert.ok(workflow.includes("verify_published_assets:"));
  assert.ok(workflow.includes("github.event_name == 'workflow_dispatch' && inputs.verify_published_assets"));
  assert.ok(workflow.includes("Artifact Ready is not Publishing Ready."));
});
