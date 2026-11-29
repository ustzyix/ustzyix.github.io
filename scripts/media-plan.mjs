#!/usr/bin/env node
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const PIPELINE_VERSION = "1.0.0";
const PROFILE = "h264-480p-crf30-medium-webp800-q78-v1";
const VIDEO_EXTS = new Set([".mp4", ".webm", ".mov", ".m4v"]);
const sha256 = value => createHash("sha256").update(value).digest("hex");
function git(args) {
  const result = spawnSync("git", args, { encoding: "utf8" });
  if (result.status !== 0) throw new Error((result.stderr || "git command failed").trim());
  return result.stdout.trim();
}
function parseExport(source, name) {
  const match = source.match(new RegExp("export\\s+const\\s+" + name + "\\s*=\\s*([\\s\\S]*?);"));
  if (!match) throw new Error("Missing " + name + " in data/thumbs.js");
  return JSON.parse(match[1]);
}
function getFilename(item) {
  return typeof item === "string" ? item : (typeof item?.file === "string" ? item.file : "");
}
function safeFilename(name) {
  return typeof name === "string" && name.length > 0 && path.basename(name) === name &&
    !name.includes("\\") && VIDEO_EXTS.has(path.extname(name).toLowerCase());
}
export async function createMediaPlan({ root = process.cwd(), env = process.env, output = "media-plan.json" } = {}) {
  const registryBytes = await readFile(path.join(root, "data/projects.json"));
  const manifestBytes = await readFile(path.join(root, "data/thumbs.js"));
  const registry = JSON.parse(registryBytes);
  const manifest = parseExport(manifestBytes.toString("utf8"), "MEDIA_MANIFEST");
  if (!Array.isArray(manifest.videos)) throw new Error("MEDIA_MANIFEST.videos must be an array.");
  let r2IntegrityBytes = null;
  let r2Integrity = new Map();
  try {
    r2IntegrityBytes = await readFile(path.join(root, ".r2-source-integrity.json"));
    const parsedIntegrity = JSON.parse(r2IntegrityBytes.toString("utf8"));
    if (parsedIntegrity.schemaVersion !== 1 || !Array.isArray(parsedIntegrity.objects)) {
      throw new Error("R2 source integrity manifest has an unsupported shape.");
    }
    for (const record of parsedIntegrity.objects) {
      if (!record || typeof record.key !== "string" || r2Integrity.has(record.key)) {
        throw new Error("R2 source integrity manifest contains an invalid or duplicate object key.");
      }
      if (!Number.isSafeInteger(record.contentLength) || record.contentLength < 0 ||
          !/^[a-f0-9]{64}$/i.test(record.sha256 || "") ||
          !["remote-metadata-sha256-matched", "downloaded-bytes-sha256"].includes(record.verification) ||
          (record.remoteSha256 !== null && !/^[a-f0-9]{64}$/i.test(record.remoteSha256 || "")) ||
          (record.verification === "remote-metadata-sha256-matched" && !record.remoteSha256) ||
          (record.verification === "downloaded-bytes-sha256" && record.remoteSha256 !== null)) {
        throw new Error("R2 source integrity record is incomplete: " + record.key);
      }
      r2Integrity.set(record.key, record);
    }
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    if (env.REQUIRE_R2_SOURCE_INTEGRITY === "1") {
      throw new Error("Required .r2-source-integrity.json is missing; Original bytes were not provenance-locked.");
    }
  }
  const listed = new Set(manifest.videos);
  const references = new Map();
  const detailJsonSha256 = {};
  for (const project of registry.projects || []) {
    if (project?.type !== "gallery") continue;
    const detailBytes = await readFile(path.join(root, "data", project.id + ".json"));
    detailJsonSha256[project.id] = sha256(detailBytes);
    const detail = JSON.parse(detailBytes);
    if (detail.folder !== "videos") continue;
    for (const item of detail.photos || []) {
      const filename = getFilename(item);
      if (!filename) continue;
      if (!safeFilename(filename)) throw new Error("Unsafe or unsupported video filename: " + filename);
      if (references.has(filename)) throw new Error("Duplicate project video reference: " + filename);
      references.set(filename, { projectId: project.id, item });
    }
  }
  const missing = [...references.keys()].filter(name => !listed.has(name));
  if (missing.length) throw new Error("Project JSON videos missing from MEDIA_MANIFEST: " + missing.join(", "));
  if (env.REQUIRE_R2_SOURCE_INTEGRITY === "1") {
    const expectedKeys = new Set([...references.keys()].map(name => "videos/" + name));
    for (const key of r2Integrity.keys()) {
      if (!expectedKeys.has(key)) throw new Error("R2 source integrity manifest contains an unreferenced object: " + key);
    }
    for (const key of expectedKeys) {
      if (!r2Integrity.has(key)) throw new Error("R2 source integrity manifest is missing an Original: " + key);
    }
  }
  const orphaned = [...listed].filter(name => !references.has(name));
  const items = [];
  for (const [filename, reference] of [...references.entries()].sort(([a],[b]) => a.localeCompare(b))) {
    const originalPath = path.join(root, "videos", filename);
    const bytes = await readFile(originalPath).catch(error => {
      throw new Error("Original video is not available locally after read-only R2 restore: " + filename + " (" + error.message + ")");
    });
    const originalSha256 = sha256(bytes);
    const originalKey = "videos/" + filename;
    const r2Record = r2Integrity.get(originalKey) || null;
    if (env.REQUIRE_R2_SOURCE_INTEGRITY === "1" && !r2Record) {
      throw new Error("R2 source integrity record is missing for " + originalKey);
    }
    if (r2Record && (r2Record.contentLength !== bytes.length || r2Record.sha256 !== originalSha256)) {
      throw new Error("R2 source integrity record does not match downloaded Original bytes: " + originalKey);
    }
    if (r2Record?.remoteSha256 && r2Record.remoteSha256.toLowerCase() !== originalSha256) {
      throw new Error("R2 remote SHA-256 metadata mismatch for " + originalKey);
    }
    const stem = filename.slice(0, filename.lastIndexOf("."));
    const idempotencyKey = sha256([originalSha256, PIPELINE_VERSION, PROFILE].join(":"));
    items.push({
      id: reference.projectId + ":" + filename,
      projectId: reference.projectId,
      originalKey,
      originalSha256,
      r2Integrity: r2Record ? {
        contentLength: r2Record.contentLength,
        sha256: r2Record.sha256,
        remoteSha256: r2Record.remoteSha256,
        verification: r2Record.verification
      } : null,
      previewKey: "videos/preview/" + stem + ".preview.mp4",
      posterPath: "videos/posters/" + stem + ".webp",
      idempotencyKey
    });
  }
  const commit = env.SOURCE_COMMIT || git(["rev-parse", "HEAD"]);
  const tree = env.SOURCE_TREE || git(["rev-parse", "HEAD^{tree}"]);
  if (!/^[a-f0-9]{40}$/i.test(commit) || !/^[a-f0-9]{40}$/i.test(tree)) throw new Error("Source commit/tree must be full Git SHAs.");
  const plan = {
    schemaVersion: 1,
    source: {
      repository: env.GITHUB_REPOSITORY || "unknown/unknown",
      commit,
      tree,
      projectJsonSha256: sha256(registryBytes),
      manifestSha256: sha256(manifestBytes),
      r2IntegrityManifestSha256: r2IntegrityBytes ? sha256(r2IntegrityBytes) : null,
      detailJsonSha256
    },
    pipeline: { version: PIPELINE_VERSION, profile: PROFILE },
    run: {
      id: Number(env.GITHUB_RUN_ID || 1),
      attempt: Number(env.GITHUB_RUN_ATTEMPT || 1)
    },
    items,
    warnings: orphaned.map(name => "Manifest entry has no Gallery reference: " + name)
  };
  if (!Number.isSafeInteger(plan.run.id) || plan.run.id < 1 || !Number.isSafeInteger(plan.run.attempt) || plan.run.attempt < 1) {
    throw new Error("GitHub run id and attempt must be positive integers.");
  }
  await writeFile(path.join(root, output), JSON.stringify(plan, null, 2) + "\n");
  const cacheKey = sha256(items.map(item => item.idempotencyKey).sort().join("\n"));
  return { plan, cacheKey };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const result = await createMediaPlan();
  console.log("Media plan created for " + result.plan.items.length + " item(s).");
  console.log("MEDIA_CACHE_KEY=" + result.cacheKey);
  if (result.plan.warnings.length) for (const warning of result.plan.warnings) console.warn("WARN: " + warning);
}
