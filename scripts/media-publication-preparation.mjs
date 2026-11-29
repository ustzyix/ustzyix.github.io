#!/usr/bin/env node
import { createHash } from "node:crypto";
import { copyFile, mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { readR2Config } from "./r2-storage.mjs";

const sha256 = value => createHash("sha256").update(value).digest("hex");
const safeKey = value => typeof value === "string" && value.length > 0 &&
  !value.startsWith("/") && !value.includes("\\") &&
  value.split("/").every(part => part && part !== "." && part !== "..");

function aws(args, config, runner = defaultRunner) {
  const env = {
    ...process.env,
    AWS_ACCESS_KEY_ID: config.accessKeyId,
    AWS_SECRET_ACCESS_KEY: config.secretAccessKey,
    AWS_DEFAULT_REGION: "auto",
    AWS_EC2_METADATA_DISABLED: "true",
    AWS_RETRY_MODE: "standard",
    AWS_MAX_ATTEMPTS: "5"
  };
  return runner(args, env);
}
function defaultRunner(args, env) {
  const result = spawnSync("aws", args, { encoding: "utf8", env, maxBuffer: 8 * 1024 * 1024 });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    const error = new Error((result.stderr || result.stdout || "AWS CLI command failed").trim());
    error.status = result.status;
    error.stderr = result.stderr || "";
    throw error;
  }
  return result.stdout.trim();
}
function isNotFound(error) {
  const message = String(error?.stderr || error?.message || error || "");
  const code = Number.isInteger(error?.status) ? error.status : error?.exitCode;
  return code === 254 && /(404|Not Found|NoSuchKey)/i.test(message);
}
async function fileDigest(file) {
  const bytes = await readFile(file);
  return { sha256: sha256(bytes), size: bytes.length };
}
export async function validatePublicationBundle({ root = process.cwd(), bundleDir = ".media-lifecycle-bundle" } = {}) {
  const base = path.resolve(root, bundleDir);
  const plan = JSON.parse(await readFile(path.join(base, "media-plan.json"), "utf8"));
  const outputs = JSON.parse(await readFile(path.join(base, "preview-manifest.json"), "utf8"));
  if (!Array.isArray(plan.items) || !Array.isArray(outputs.items) ||
      plan.items.length < 1 || plan.items.length !== outputs.items.length) {
    throw new Error("Media Plan and Preview Manifest item counts are invalid.");
  }
  if (!/^[a-f0-9]{40}$/i.test(plan.source?.commit || "") ||
      outputs.sourceCommit !== plan.source.commit ||
      outputs.pipelineVersion !== plan.pipeline?.version) {
    throw new Error("Publication artifact source commit or pipeline version mismatch.");
  }
  const outputById = new Map(outputs.items.map(item => [item.id, item]));
  if (outputById.size !== plan.items.length) throw new Error("Duplicate or missing output item IDs.");
  for (const item of plan.items) {
    const output = outputById.get(item.id);
    if (!output) throw new Error("Missing output item: " + item.id);
    const stem = path.basename(item.originalKey || "").replace(/\.[^.]+$/, "");
    const expectedPreview = "videos/preview/" + stem + ".preview.mp4";
    const expectedPoster = "videos/posters/" + stem + ".webp";
    if (!safeKey(item.originalKey) || item.originalKey !== "videos/" + path.basename(item.originalKey) ||
        item.previewKey !== expectedPreview || item.posterPath !== expectedPoster ||
        output.previewKey !== expectedPreview || output.posterPath !== expectedPoster) {
      throw new Error("Unsafe or unexpected publication paths for " + item.id);
    }
    const previewFile = path.join(base, "previews", path.basename(item.previewKey));
    const posterFile = path.join(base, "posters", path.basename(item.posterPath));
    const preview = await fileDigest(previewFile);
    const poster = await fileDigest(posterFile);
    if (preview.sha256 !== output.previewSha256 || preview.size !== output.previewSize ||
        poster.sha256 !== output.posterSha256 || poster.size !== output.posterSize) {
      throw new Error("Artifact file hash or size mismatch for " + item.id);
    }
  }
  return { plan, outputs, bundleDir: base };
}
export async function stageGitPosters({ root = process.cwd(), bundleDir = ".media-lifecycle-bundle" } = {}) {
  const verified = await validatePublicationBundle({ root, bundleDir });
  let staged = 0;
  for (const item of verified.plan.items) {
    const source = path.join(verified.bundleDir, "posters", path.basename(item.posterPath));
    const target = path.resolve(root, item.posterPath);
    if (!target.startsWith(path.resolve(root) + path.sep)) throw new Error("Poster path escapes candidate repository.");
    await mkdir(path.dirname(target), { recursive: true });
    try {
      const current = await fileDigest(target);
      const expected = verified.outputs.items.find(value => value.id === item.id);
      if (current.sha256 !== expected.posterSha256 || current.size !== expected.posterSize) {
        throw new Error("Existing candidate Poster differs; refusing to overwrite " + item.posterPath);
      }
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
      await copyFile(source, target);
      const copied = await fileDigest(target);
      const expected = verified.outputs.items.find(value => value.id === item.id);
      if (copied.sha256 !== expected.posterSha256 || copied.size !== expected.posterSize) {
        throw new Error("Staged Poster failed post-copy verification: " + item.posterPath);
      }
      staged += 1;
    }
  }
  return { checked: verified.plan.items.length, staged };
}
export async function uploadR2Previews({
  root = process.cwd(), bundleDir = ".media-lifecycle-bundle",
  config = readR2Config(process.env), runner = defaultRunner, tempRoot = os.tmpdir()
} = {}) {
  if (!config?.configured) throw new Error("R2 write credentials are required for Preview publication.");
  const verified = await validatePublicationBundle({ root, bundleDir });
  const temp = await mkdtemp(path.join(tempRoot, "media-preview-publication-"));
  let uploaded = 0, reused = 0;
  try {
    for (const item of verified.plan.items) {
      const output = verified.outputs.items.find(value => value.id === item.id);
      const file = path.join(verified.bundleDir, "previews", path.basename(item.previewKey));
      const key = item.previewKey;
      const expected = { sha256: output.previewSha256, size: output.previewSize };
      let existing = null;
      try {
        const headText = aws(["s3api", "head-object", "--bucket", config.bucket, "--key", key,
          "--endpoint-url", config.endpoint, "--output", "json"], config, runner);
        existing = JSON.parse(headText);
      } catch (error) {
        if (!isNotFound(error)) throw new Error("Cannot safely inspect existing R2 Preview " + key + ": " + error.message);
      }
      if (existing) {
        if (existing.ContentLength !== expected.size ||
            String(existing.ContentType || "").split(";")[0].trim().toLowerCase() !== "video/mp4") {
          throw new Error("Existing R2 Preview has different size or Content-Type; refusing overwrite: " + key);
        }
        const remoteHash = String(existing.Metadata?.sha256 || "").toLowerCase();
        if (remoteHash) {
          if (remoteHash !== expected.sha256) throw new Error("Existing R2 Preview SHA-256 differs; refusing overwrite: " + key);
        } else {
          const local = path.join(temp, String(reused) + ".mp4");
          aws(["s3", "cp", "s3://" + config.bucket + "/" + key, local,
            "--endpoint-url", config.endpoint, "--only-show-errors"], config, runner);
          const downloaded = await fileDigest(local);
          if (downloaded.sha256 !== expected.sha256 || downloaded.size !== expected.size) {
            throw new Error("Existing R2 Preview bytes differ; refusing overwrite: " + key);
          }
        }
        reused += 1;
        continue;
      }
      aws(["s3", "cp", file, "s3://" + config.bucket + "/" + key,
        "--endpoint-url", config.endpoint,
        "--cache-control", "public, max-age=31536000, immutable",
        "--content-type", "video/mp4",
        "--metadata", "sha256=" + expected.sha256,
        "--only-show-errors"], config, runner);
      const postText = aws(["s3api", "head-object", "--bucket", config.bucket, "--key", key,
        "--endpoint-url", config.endpoint, "--output", "json"], config, runner);
      const post = JSON.parse(postText);
      if (post.ContentLength !== expected.size ||
          String(post.ContentType || "").split(";")[0].trim().toLowerCase() !== "video/mp4" ||
          String(post.Metadata?.sha256 || "").toLowerCase() !== expected.sha256) {
        throw new Error("Uploaded R2 Preview failed post-upload verification: " + key);
      }
      uploaded += 1;
    }
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
  return { checked: verified.plan.items.length, uploaded, reused };
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const mode = process.argv[2];
  const bundleDir = process.argv[3] || ".media-lifecycle-bundle";
  const action = mode === "stage-posters"
    ? stageGitPosters({ bundleDir })
    : mode === "upload-previews"
      ? uploadR2Previews({ bundleDir })
      : Promise.reject(new TypeError("Mode must be stage-posters or upload-previews."));
  action.then(result => console.log("Publication preparation " + mode + " complete: " + JSON.stringify(result)))
    .catch(error => { console.error("Publication preparation failed:", error.message); process.exitCode = 1; });
}
