#!/usr/bin/env node
import { createHash } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = process.cwd();
const SHA1 = /^[a-f0-9]{40}$/i;
const SHA256 = /^[a-f0-9]{64}$/i;
const hash = value => createHash("sha256").update(value).digest("hex");
const safePath = value => typeof value === "string" && value.length > 0 &&
  !value.startsWith("/") && !value.includes("\\") &&
  value.split("/").every(part => part && part !== "." && part !== "..");

function readManifest(source) {
  const read = name => {
    const match = source.match(new RegExp("export\\s+const\\s+" + name + "\\s*=\\s*([\\s\\S]*?);"));
    if (!match) throw new Error("Missing " + name + " export");
    return JSON.parse(match[1]);
  };
  return { version: "", data: read("MEDIA_MANIFEST") };
}
const filenameOf = item => typeof item === "string" ? item : (typeof item?.file === "string" ? item.file : "");
const posterOf = (item, filename) => {
  for (const value of [item?.poster, item?.thumb]) if (typeof value === "string" && value.trim()) return value;
  return "videos/posters/" + filename.slice(0, filename.lastIndexOf(".")) + ".webp";
};

export function validateJsonManifest({ registry, details, manifest }) {
  const errors = [], warnings = [], refs = new Set();
  for (const project of registry?.projects || []) {
    if (project?.type !== "gallery") continue;
    const detail = details[project.id];
    if (detail?.folder !== "videos") continue;
    for (const [index, item] of (detail.photos || []).entries()) {
      const name = filenameOf(item);
      if (!name) continue;
      if (!safePath(name) || name.includes("/")) { errors.push(project.id + ".photos[" + index + "]: unsafe filename " + name); continue; }
      if (refs.has(name)) errors.push("Duplicate project video reference: " + name);
      refs.add(name);
    }
  }
  if (!Array.isArray(manifest?.videos)) return { errors: [...errors, "MEDIA_MANIFEST.videos must be an array"], warnings };
  const listed = new Set();
  for (const name of manifest.videos) {
    if (typeof name !== "string" || !safePath(name) || name.includes("/")) { errors.push("Invalid manifest video: " + String(name)); continue; }
    if (listed.has(name)) errors.push("Duplicate manifest video: " + name);
    listed.add(name);
  }
  for (const name of refs) if (!listed.has(name)) errors.push("Manifest missing project video: " + name);
  for (const name of listed) if (!refs.has(name)) warnings.push("Manifest video has no Gallery reference: " + name);
  return { errors, warnings };
}

export async function verifyR2OriginalPreview({ baseUrl, filenames, fetcher = fetch, timeoutMs = 10000 }) {
  if (!baseUrl) throw new TypeError("MEDIA_STORAGE_BASE_URL is required");
  const base = new URL(baseUrl);
  if (base.protocol !== "https:") throw new TypeError("R2 verification requires HTTPS");
  const objects = filenames.flatMap(name => {
    const stem = name.slice(0, name.lastIndexOf("."));
    const ext = name.slice(name.lastIndexOf(".")).toLowerCase();
    const originalType = ({ ".mp4": "video/mp4", ".webm": "video/webm", ".mov": "video/quicktime", ".m4v": "video/x-m4v" })[ext] || "application/octet-stream";
    return [{ path: "videos/" + name, type: originalType }, { path: "videos/preview/" + stem + ".preview.mp4", type: "video/mp4" }];
  });
  const errors = [];
  await Promise.all(objects.map(async item => {
    try {
      if (!safePath(item.path)) throw new Error("unsafe object path");
      const url = new URL(item.path.split("/").map(encodeURIComponent).join("/"), base);
      if (url.origin !== base.origin) throw new Error("URL escaped configured origin");
      const response = await fetcher(url, { method: "HEAD", redirect: "error", signal: AbortSignal.timeout(timeoutMs) });
      if (response.status !== 200) throw new Error("expected HTTP 200, received " + response.status);
      const actual = (response.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
      if (actual !== item.type) throw new Error("expected " + item.type + ", received " + (actual || "missing"));
    } catch (error) { errors.push(item.path + ": " + (error?.message || String(error))); }
  }));
  return { checked: objects.length, errors };
}

export async function validateGitPosters({ root = ROOT, videos }) {
  const errors = [], checked = [];
  for (const { filename, item } of videos) {
    const poster = posterOf(item, filename);
    if (!safePath(poster)) { errors.push(filename + ": unsafe poster path " + poster); continue; }
    const full = path.resolve(root, poster);
    if (!full.startsWith(path.resolve(root) + path.sep)) { errors.push(filename + ": poster escapes repository"); continue; }
    try {
      const info = await stat(full);
      if (!info.isFile() || !info.size) throw new Error("not a non-empty regular file");
      checked.push({ filename, path: poster, size: info.size, sha256: hash(await readFile(full)) });
    } catch (error) { errors.push(filename + ": missing Git poster " + poster + " (" + error.message + ")"); }
  }
  return { checked, errors };
}

function git(root, args) {
  const result = spawnSync("git", args, { cwd: root, encoding: "utf8" });
  if (result.status !== 0) throw new Error((result.stderr || "git command failed").trim());
  return result.stdout.trim();
}
export async function validateSourceLock({ root = ROOT, planPath = "media-plan.json", env = process.env }) {
  const errors = [];
  let plan;
  try { plan = JSON.parse(await readFile(path.resolve(root, planPath), "utf8")); }
  catch (error) { return { errors: ["Cannot read source lock: " + error.message] }; }
  const source = plan?.source || {}, pipeline = plan?.pipeline || {}, run = plan?.run || {};
  if (plan.schemaVersion !== 1) errors.push("schemaVersion must be 1");
  if (typeof source.repository !== "string" || !source.repository) errors.push("source.repository is required");
  if (!SHA1.test(source.commit || "")) errors.push("source.commit must be a full commit SHA");
  if (!SHA1.test(source.tree || "")) errors.push("source.tree must be a full tree SHA");
  if (!SHA256.test(source.projectJsonSha256 || "")) errors.push("source.projectJsonSha256 must be SHA-256");
  if (!SHA256.test(source.manifestSha256 || "")) errors.push("source.manifestSha256 must be SHA-256");
  if (!source.detailJsonSha256 || typeof source.detailJsonSha256 !== "object" || Array.isArray(source.detailJsonSha256)) {
    errors.push("source.detailJsonSha256 must map detail JSON paths to SHA-256 values");
  } else {
    for (const [projectId, digest] of Object.entries(source.detailJsonSha256)) {
      if (!/^[a-z0-9-]{1,64}$/.test(projectId) || !SHA256.test(digest)) {
        errors.push("source.detailJsonSha256 contains an invalid project id or digest: " + projectId);
      }
    }
  }
  if (typeof pipeline.version !== "string" || !pipeline.version) errors.push("pipeline.version is required");
  if (!Number.isSafeInteger(run.id) || run.id < 1) errors.push("run.id must be positive");
  if (!Number.isSafeInteger(run.attempt) || run.attempt < 1) errors.push("run.attempt must be positive");
  try {
    const head = git(root, ["rev-parse", "HEAD"]), tree = git(root, ["rev-parse", "HEAD^{tree}"]);
    if (source.commit && source.commit !== head) errors.push("source.commit differs from checked-out HEAD");
    if (source.tree && source.tree !== tree) errors.push("source.tree differs from checked-out tree");
    const expectedSourceCommit = env.SOURCE_COMMIT || env.GITHUB_SHA;
    if (expectedSourceCommit && source.commit !== expectedSourceCommit) errors.push("source.commit differs from expected Source Commit");
    const registryBytes = await readFile(path.join(root, "data/projects.json"));
    if (source.projectJsonSha256 && source.projectJsonSha256 !== hash(registryBytes)) errors.push("projects.json SHA-256 mismatch");
    const registry = JSON.parse(registryBytes);
    const expectedDetailIds = (registry.projects || []).filter(project => project?.type === "gallery").map(project => project.id);
    const lockedDetailIds = Object.keys(source.detailJsonSha256 || {});
    for (const projectId of expectedDetailIds) {
      if (!Object.hasOwn(source.detailJsonSha256 || {}, projectId)) errors.push("Source Lock is missing Gallery detail digest: " + projectId);
    }
    for (const projectId of lockedDetailIds) {
      if (!expectedDetailIds.includes(projectId)) errors.push("Source Lock contains an unreferenced Gallery detail digest: " + projectId);
    }
    if (source.manifestSha256 && source.manifestSha256 !== hash(await readFile(path.join(root, "data/thumbs.js")))) errors.push("thumbs.js SHA-256 mismatch");
    if (source.r2IntegrityManifestSha256) {
      let integrityBytes = null;
      for (const candidate of [
        path.join(root, ".media-input", "r2-source-integrity.json"),
        path.join(root, ".r2-source-integrity.json")
      ]) {
        try { integrityBytes = await readFile(candidate); break; }
        catch (error) { if (error.code !== "ENOENT") throw error; }
      }
      if (!integrityBytes) errors.push("R2 source integrity manifest is missing from the locked input artifact");
      else if (hash(integrityBytes) !== source.r2IntegrityManifestSha256) errors.push("R2 source integrity manifest SHA-256 mismatch");
    } else if (env.REQUIRE_R2_SOURCE_INTEGRITY === "1") {
      errors.push("Source Lock is missing r2IntegrityManifestSha256");
    }
    for (const [projectId, digest] of Object.entries(source.detailJsonSha256 || {})) {
      const actual = hash(await readFile(path.join(root, "data", projectId + ".json")));
      if (digest !== actual) errors.push(projectId + ".json SHA-256 mismatch");
    }
  } catch (error) { errors.push("Git source lock verification failed: " + error.message); }
  return { errors, plan };
}

export async function validateMediaLifecycle({ root = ROOT, verifyR2 = false, requirePosters = true, planPath = "media-plan.json", fetcher = fetch } = {}) {
  const errors = [], warnings = [], details = {}, videos = [];
  const registry = JSON.parse(await readFile(path.join(root, "data/projects.json"), "utf8"));
  for (const project of registry.projects || []) {
    if (project?.type !== "gallery") continue;
    try {
      const detail = JSON.parse(await readFile(path.join(root, "data", project.id + ".json"), "utf8"));
      details[project.id] = detail;
      if (detail.folder === "videos") for (const item of detail.photos || []) {
        const filename = filenameOf(item);
        if (filename) videos.push({ filename, item: typeof item === "object" ? item : {} });
      }
    } catch (error) { errors.push(project.id + ": cannot read detail JSON: " + error.message); }
  }
  const parsed = readManifest(await readFile(path.join(root, "data/thumbs.js"), "utf8"));
  const parity = validateJsonManifest({ registry, details, manifest: parsed.data });
  errors.push(...parity.errors); warnings.push(...parity.warnings);
  const posters = requirePosters ? await validateGitPosters({ root, videos }) : { checked: [], errors: [] };
  errors.push(...posters.errors);
  if (!requirePosters) warnings.push("Git Poster verification deferred until generated outputs are available.");
  let r2 = null;
  if (verifyR2) {
    r2 = await verifyR2OriginalPreview({ baseUrl: process.env.MEDIA_STORAGE_BASE_URL, filenames: [...new Set(videos.map(v => v.filename))], fetcher });
    errors.push(...r2.errors);
  }
  const lock = await validateSourceLock({ root, planPath });
  if (process.env.REQUIRE_MEDIA_SOURCE_LOCK === "1") errors.push(...lock.errors);
  else warnings.push(...lock.errors.map(value => "Source lock not enforced: " + value));
  return { errors, warnings, posterCount: posters.checked.length, r2, lock };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = await validateMediaLifecycle({ verifyR2: process.argv.includes("--verify-r2"), requirePosters: !process.argv.includes("--pre-generation") });
  console.log("Media lifecycle validation: " + result.errors.length + " error(s), " + result.warnings.length + " warning(s).");
  for (const value of result.warnings) console.warn("WARN: " + value);
  for (const value of result.errors) console.error("ERROR: " + value);
  if (result.errors.length) process.exitCode = 1;
}
