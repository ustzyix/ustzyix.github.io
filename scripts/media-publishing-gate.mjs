#!/usr/bin/env node
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { getR2ContentType, readR2Config } from "./r2-storage.mjs";
import { resolveMediaSource, resolveVideoPreview } from "../assets/js/media-source.mjs";

const SHA256 = /^[a-f0-9]{64}$/i;
const sha256 = value => createHash("sha256").update(value).digest("hex");
const safeRelativePath = value => typeof value === "string" && value.length > 0 &&
  !value.startsWith("/") && !value.includes("\\") &&
  value.split("/").every(part => part && part !== "." && part !== "..");

function aws(args, config, runner = defaultRunner, context = {}) {
  const env = {
    ...process.env,
    AWS_ACCESS_KEY_ID: config.accessKeyId,
    AWS_SECRET_ACCESS_KEY: config.secretAccessKey,
    AWS_DEFAULT_REGION: "auto",
    AWS_EC2_METADATA_DISABLED: "true",
    AWS_RETRY_MODE: "standard",
    AWS_MAX_ATTEMPTS: "5"
  };
  try {
    return runner(args, env);
  } catch (cause) {
    const detail = String(cause?.stderr || cause?.message || cause || "AWS CLI command failed").trim().slice(0, 1600);
    const exitCode = Number.isInteger(cause?.exitCode) ? cause.exitCode : Number.isInteger(cause?.status) ? cause.status : null;
    const fields = [
      "R2 verification command failed",
      context.role ? "role=" + context.role : "",
      context.itemId ? "item=" + context.itemId : "",
      context.key ? "key=" + context.key : "",
      context.operation ? "operation=" + context.operation : "",
      exitCode === null ? "" : "awsExitCode=" + exitCode,
      "detail=" + detail
    ].filter(Boolean);
    const error = new Error(fields.join(" | "), { cause });
    error.name = "R2VerificationError";
    throw error;
  }
}
function defaultRunner(args, env) {
  const result = spawnSync("aws", args, { encoding: "utf8", env, maxBuffer: 8 * 1024 * 1024 });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    const error = new Error((result.stderr || result.stdout || "AWS CLI command failed").trim());
    error.status = result.status;
    error.stderr = result.stderr || "";
    error.stdout = result.stdout || "";
    throw error;
  }
  return result.stdout.trim();
}

export async function verifyR2Media({ plan, outputs, config, runner = defaultRunner, tempRoot = os.tmpdir() }) {
  if (!config?.configured) throw new Error("Read-only R2 credentials are required for Publishing Gate verification.");
  if (!plan?.items || !Array.isArray(plan.items) || !outputs?.items || !Array.isArray(outputs.items)) {
    throw new TypeError("Media Plan and Preview Manifest must contain item arrays.");
  }
  const outputById = new Map(outputs.items.map(item => [item.id, item]));
  if (outputs.items.length !== plan.items.length || outputById.size !== plan.items.length) throw new Error("Preview Manifest item count or identities do not match Media Plan.");
  if (outputs.sourceCommit !== plan.source.commit || outputs.pipelineVersion !== plan.pipeline.version) {
    throw new Error("Preview Manifest source commit or pipeline version differs from Media Plan.");
  }
  const verified = [];
  const errors = [];
  const temp = await mkdtemp(path.join(tempRoot, "media-publishing-r2-"));
  try {
    for (const item of plan.items) {
      const output = outputById.get(item.id);
      if (!output) throw new Error("Preview Manifest is missing " + item.id);
      if (!item.r2Integrity || item.r2Integrity.sha256 !== item.originalSha256 ||
          !Number.isSafeInteger(item.r2Integrity.contentLength) || item.r2Integrity.contentLength < 1 ||
          !["remote-metadata-sha256-matched", "downloaded-bytes-sha256"].includes(item.r2Integrity.verification)) {
        throw new Error("R2 Original integrity evidence is missing or inconsistent in Media Plan: " + item.id);
      }
      if (item.r2Integrity.remoteSha256 && item.r2Integrity.remoteSha256.toLowerCase() !== item.originalSha256) {
        throw new Error("Locked R2 remote SHA-256 differs from Original digest: " + item.id);
      }
      if (item.r2Integrity.remoteSha256 && item.r2Integrity.verification !== "remote-metadata-sha256-matched") {
        throw new Error("R2 integrity verification label does not match remote metadata: " + item.id);
      }
      if (!item.r2Integrity.remoteSha256 && item.r2Integrity.verification !== "downloaded-bytes-sha256") {
        throw new Error("R2 integrity verification label is invalid for missing metadata: " + item.id);
      }
      const expected = [
        { key: item.originalKey, sha256: item.originalSha256, size: item.r2Integrity.contentLength, type: getR2ContentType(item.originalKey) },
        { key: item.previewKey, sha256: output.previewSha256, size: output.previewSize, type: "video/mp4" }
      ];
      for (const object of expected) {
        const role = object.key === item.originalKey ? "Original" : "Preview";
        const context = { role, itemId: item.id, key: object.key };
        try {
          if (!safeRelativePath(object.key) || !SHA256.test(object.sha256 || "")) {
            throw new Error("Unsafe R2 object key or missing expected SHA-256.");
          }
          const headText = aws([
            "s3api", "head-object", "--bucket", config.bucket, "--key", object.key,
            "--endpoint-url", config.endpoint, "--output", "json"
          ], config, runner, { ...context, operation: "HeadObject" });
          let head;
          try {
            head = JSON.parse(headText);
          } catch (cause) {
            throw new Error("HeadObject returned invalid JSON for key=" + object.key + ": " + cause.message, { cause });
          }
          if (!Number.isSafeInteger(head.ContentLength) || head.ContentLength < 1) {
            throw new Error("R2 object has invalid ContentLength: " + object.key);
          }
          if (object.size && head.ContentLength !== object.size) {
            throw new Error("R2 ContentLength mismatch: " + object.key);
          }
          if ((head.ContentType || "").split(";")[0].trim().toLowerCase() !== object.type.toLowerCase()) {
            throw new Error("R2 Content-Type mismatch: " + object.key);
          }
          const remoteSha = typeof head.Metadata?.sha256 === "string" ? head.Metadata.sha256.toLowerCase() : "";
          if (remoteSha && !SHA256.test(remoteSha)) {
            throw new Error("R2 object has malformed SHA-256 metadata: " + object.key);
          }
          if (remoteSha && remoteSha !== object.sha256) {
            throw new Error("R2 SHA-256 metadata mismatch: " + object.key);
          }
          let verification = "remote-metadata-sha256-matched";
          if (!remoteSha) {
            const local = path.join(temp, String(verified.length) + ".bin");
            aws([
              "s3", "cp", "s3://" + config.bucket + "/" + object.key, local,
              "--endpoint-url", config.endpoint, "--only-show-errors"
            ], config, runner, { ...context, operation: "GetObject (read-only s3 cp)" });
            const localInfo = await stat(local);
            const localHash = sha256(await readFile(local));
            if (localInfo.size !== head.ContentLength || localHash !== object.sha256) {
              throw new Error("Read-only R2 byte verification failed: " + object.key);
            }
            verification = "read-only-download-sha256-matched";
          }
          verified.push({ key: object.key, role, itemId: item.id, contentLength: head.ContentLength, sha256: object.sha256, verification });
        } catch (error) {
          errors.push(error.message);
        }
      }
    }
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
  if (errors.length) {
    throw new Error("R2 Verification failed for " + errors.length + " object(s):\\n" +
      errors.map(message => "- " + message).join("\\n"));
  }
  return { checked: verified.length, objects: verified };
}

export async function verifyGitPosters({ root = process.cwd(), plan, outputs }) {
  const outputById = new Map((outputs?.items || []).map(item => [item.id, item]));
  const checked = [];
  const errors = [];
  for (const item of plan?.items || []) {
    const output = outputById.get(item.id);
    if (!output || output.posterPath !== item.posterPath || !SHA256.test(output.posterSha256 || "")) {
      errors.push("Poster artifact provenance is missing or inconsistent: " + item.id);
      continue;
    }
    if (!safeRelativePath(item.posterPath)) {
      errors.push("Unsafe Git Poster path: " + item.posterPath);
      continue;
    }
    const full = path.resolve(root, item.posterPath);
    if (!full.startsWith(path.resolve(root) + path.sep)) {
      errors.push("Git Poster path escapes repository: " + item.posterPath);
      continue;
    }
    try {
      const info = await stat(full);
      if (!info.isFile() || info.size < 1) throw new Error("not a non-empty file");
      const digest = sha256(await readFile(full));
      if (digest !== output.posterSha256) throw new Error("SHA-256 differs from generated Artifact");
      checked.push({ path: item.posterPath, size: info.size, sha256: digest });
    } catch (error) {
      errors.push(item.posterPath + ": " + (error?.message || String(error)));
    }
  }
  if (errors.length) throw new Error("Git Poster Verification failed:\n" + errors.map(x => "- " + x).join("\n"));
  return { checked: checked.length, posters: checked };
}

function filenameOf(item) {
  return typeof item === "string" ? item : (typeof item?.file === "string" ? item.file : "");
}
function posterOf(item, filename) {
  for (const value of [item?.poster, item?.thumb]) {
    if (typeof value === "string" && value.trim()) return value;
  }
  const stem = filename.slice(0, filename.lastIndexOf("."));
  return "videos/posters/" + stem + ".webp";
}

export async function validateRuntimeReferences({ root = process.cwd(), plan }) {
  const errors = [];
  const registry = JSON.parse(await readFile(path.join(root, "data/projects.json"), "utf8"));
  const manifestSource = await readFile(path.join(root, "data/thumbs.js"), "utf8");
  const manifestModule = await import("data:text/javascript;base64," + Buffer.from(manifestSource).toString("base64"));
  const manifestVideos = manifestModule.MEDIA_MANIFEST?.videos;
  if (!Array.isArray(manifestVideos)) throw new Error("MEDIA_MANIFEST.videos must be an array.");
  const manifestVersion = manifestModule.MEDIA_MANIFEST_VERSION;
  if (!/^[a-f0-9]{40}$/i.test(manifestVersion || "")) errors.push("MEDIA_MANIFEST_VERSION must be a full commit SHA.");
  const html = await readFile(path.join(root, "index.html"), "utf8");
  const versionMeta = [...html.matchAll(/<meta name="media-manifest-version" content="([^"]*)"/g)];
  const thumbsPreload = [...html.matchAll(/<link rel="modulepreload" href="data\/thumbs\.js\?v=([^"]*)"/g)];
  if (versionMeta.length !== 1 || versionMeta[0]?.[1] !== manifestVersion) errors.push("HTML manifest version meta does not match data/thumbs.js.");
  if (thumbsPreload.length !== 1 || thumbsPreload[0]?.[1] !== manifestVersion) errors.push("HTML thumbs.js preload revision does not match data/thumbs.js.");
  const storageSource = await readFile(path.join(root, "data/media-storage.js"), "utf8");
  const storageMatch = storageSource.match(/export\s+const\s+MEDIA_STORAGE_BASE_URL\s*=\s*(["'])(.*?)\1\s*;/);
  if (!storageMatch) throw new Error("MEDIA_STORAGE_BASE_URL export is missing.");
  const baseUrl = storageMatch[2];
  const references = new Map();
  for (const project of registry.projects || []) {
    if (project?.type !== "gallery") continue;
    if (!/^[a-z0-9-]{1,64}$/.test(project.id || "")) throw new Error("Invalid Gallery project id: " + String(project.id));
    if (project.data !== "data/" + project.id + ".js") errors.push("Registry compatibility data path mismatch for " + project.id);
    const jsonPath = path.join(root, "data", project.id + ".json");
    const wrapperPath = path.join(root, "data", project.id + ".js");
    const wrapperSource = await readFile(wrapperPath, "utf8");
    if (!wrapperSource.includes("./" + project.id + ".json")) errors.push("Compatibility wrapper does not import canonical detail JSON for " + project.id);
    const detail = JSON.parse(await readFile(jsonPath, "utf8"));
    if (detail.folder !== "videos") continue;
    for (const [index, entry] of (detail.photos || []).entries()) {
      const filename = filenameOf(entry);
      if (!filename) continue;
      if (!/^[^/\\]+\.(?:mp4|webm|mov|m4v)$/i.test(filename)) {
        errors.push(project.id + ".photos[" + index + "] has invalid video filename: " + filename);
        continue;
      }
      if (references.has(filename)) errors.push("Duplicate Runtime video reference: " + filename);
      references.set(filename, { projectId: project.id, entry: typeof entry === "object" ? entry : {} });
      const stem = filename.slice(0, filename.lastIndexOf("."));
      const expectedPreview = resolveVideoPreview(filename, detail.folder, baseUrl);
      const expectedOriginal = resolveMediaSource(filename, detail.folder, baseUrl);
      const explicitOriginal = entry?.src || "";
      const actualOriginal = explicitOriginal ? resolveMediaSource(explicitOriginal, detail.folder, baseUrl) : expectedOriginal;
      if (actualOriginal !== expectedOriginal) errors.push(project.id + ".photos[" + index + "] Runtime Original does not resolve to its canonical R2 object.");
      const explicitPreview = entry?.preview || entry?.previewSrc || "";
      const actualPreview = explicitPreview
        ? resolveMediaSource(explicitPreview, detail.folder, baseUrl)
        : resolveVideoPreview(filename, detail.folder, baseUrl);
      if (!expectedPreview || actualPreview !== expectedPreview) {
        errors.push(project.id + ".photos[" + index + "] Runtime Preview does not resolve to " + expectedPreview);
      }
      const expectedPoster = "videos/posters/" + stem + ".webp";
      const actualPoster = posterOf(entry, filename);
      const planItem = (plan?.items || []).find(candidate => path.basename(candidate.originalKey || "") === filename);
      if (!planItem || planItem.originalKey !== "videos/" + filename ||
          planItem.previewKey !== "videos/preview/" + stem + ".preview.mp4" ||
          planItem.posterPath !== expectedPoster) {
        errors.push(project.id + ".photos[" + index + "] Media Plan paths do not match Runtime conventions.");
      }
      if (actualPoster !== expectedPoster) {
        errors.push(project.id + ".photos[" + index + "] Poster reference differs from generated Git Poster convention.");
      }
    }
  }
  const listed = new Set(manifestVideos);
  for (const name of references.keys()) if (!listed.has(name)) errors.push("Runtime video missing from Manifest: " + name);
  for (const name of listed) if (!references.has(name)) errors.push("Manifest video has no Runtime Gallery reference: " + name);
  const planItems = new Map((plan?.items || []).map(item => [path.basename(item.originalKey), item]));
  for (const name of references.keys()) if (!planItems.has(name)) errors.push("Media Plan is missing Runtime video: " + name);
  for (const name of planItems.keys()) if (!references.has(name)) errors.push("Media Plan contains an unreferenced Runtime video: " + name);
  if (errors.length) throw new Error("Runtime Reference Validation failed:\n" + errors.map(x => "- " + x).join("\n"));
  return { checked: references.size };
}

export async function runGate(mode, { root = process.cwd(), planPath = "media-plan.json", outputsPath = ".media-lifecycle-bundle/preview-manifest.json", config = readR2Config(process.env, "R2_READ"), runner = defaultRunner } = {}) {
  const plan = JSON.parse(await readFile(path.join(root, planPath), "utf8"));
  const outputs = mode === "runtime" ? null : JSON.parse(await readFile(path.join(root, outputsPath), "utf8"));
  if (mode === "r2") return verifyR2Media({ plan, outputs, config, runner });
  if (mode === "git") return verifyGitPosters({ root, plan, outputs });
  if (mode === "runtime") return validateRuntimeReferences({ root, plan });
  throw new TypeError("Gate mode must be r2, git, or runtime.");
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const mode = process.argv[2];
  runGate(mode, { planPath: process.argv[3] || "media-plan.json", outputsPath: process.argv[4] || ".media-lifecycle-bundle/preview-manifest.json" })
    .then(result => console.log(mode.toUpperCase() + " Publishing Gate check passed: " + JSON.stringify(result)))
    .catch(error => { console.error(mode.toUpperCase() + " Publishing Gate check failed:", error.message); process.exitCode = 1; });
}
