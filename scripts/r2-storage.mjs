#!/usr/bin/env node
/* Optional, non-destructive Cloudflare R2 media transfer utility.
   Uses AWS CLI S3 multipart support; never deletes remote objects. */
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import {
  access, mkdir, readFile, readdir, rename, rm, stat, writeFile
} from "node:fs/promises";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

export const R2_CACHE_CONTROL = "public, max-age=31536000, immutable";

const MEDIA_TYPES = Object.freeze({
  ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png",
  ".webp": "image/webp", ".gif": "image/gif", ".avif": "image/avif",
  ".mp4": "video/mp4", ".webm": "video/webm", ".mov": "video/quicktime",
  ".m4v": "video/x-m4v", ".mp3": "audio/mpeg", ".m4a": "audio/mp4",
  ".wav": "audio/wav", ".ogg": "audio/ogg", ".flac": "audio/flac"
});

const EXTENSIONS = Object.freeze({
  images: new Set([".jpg", ".jpeg", ".png", ".webp", ".gif", ".avif"]),
  videos: new Set([".mp4", ".webm", ".mov", ".m4v"]),
  audio: new Set([".mp3", ".m4a", ".wav", ".ogg", ".flac"])
});

export function getR2ContentType(filePath) {
  return MEDIA_TYPES[path.extname(filePath).toLowerCase()] || "application/octet-stream";
}

export function getR2ObjectKey(relativePath) {
  if (typeof relativePath !== "string" || !relativePath.trim()) {
    throw new TypeError("R2 object path must be a non-empty relative path.");
  }
  const normalized = relativePath.split("\\").join("/");
  if (
    normalized.startsWith("/") ||
    normalized.split("/").some((part) => !part || part === "." || part === "..") ||
    /^[a-z]:/i.test(normalized)
  ) {
    throw new TypeError("R2 object path must not escape its media root.");
  }
  return normalized;
}

export function readR2Config(env = process.env, credentialPrefix = "R2") {
  const accountId = String(env.R2_ACCOUNT_ID || "").trim();
  const bucket = String(env.R2_BUCKET || "").trim();
  const accessKeyId = String(env[`${credentialPrefix}_ACCESS_KEY_ID`] || "").trim();
  const secretAccessKey = String(env[`${credentialPrefix}_SECRET_ACCESS_KEY`] || "").trim();

  if (![accountId, bucket, accessKeyId, secretAccessKey].some(Boolean)) {
    return { configured: false };
  }
  if (!/^[a-f0-9]{32}$/i.test(accountId)) {
    throw new TypeError("R2_ACCOUNT_ID must be a 32-character Cloudflare account ID.");
  }
  if (!/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket)) {
    throw new TypeError("R2_BUCKET must be a valid lowercase R2 bucket name.");
  }
  if (!accessKeyId || !secretAccessKey) {
    throw new TypeError(`Both ${credentialPrefix} access key and secret key are required.`);
  }

  return {
    configured: true,
    bucket,
    endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
    accessKeyId,
    secretAccessKey
  };
}

async function hashFile(file) {
  const digest = createHash("sha256");
  for await (const chunk of createReadStream(file)) digest.update(chunk);
  return digest.digest("hex");
}

async function walkFiles(directory, allowedExtensions, output = []) {
  let entries;
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch (error) {
    if (error.code === "ENOENT") return output;
    throw error;
  }
  entries.sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    if (entry.name.startsWith(".")) continue;
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      await walkFiles(fullPath, allowedExtensions, output);
    } else if (entry.isFile() && allowedExtensions.has(path.extname(entry.name).toLowerCase())) {
      output.push(fullPath);
    }
  }
  return output;
}

export async function collectR2UploadFiles(mode, root = process.cwd()) {
  const files = [];
  if (mode === "upload-sources" || mode === "upload-all") {
    for (const folder of ["images", "audio"]) {
      files.push(...await walkFiles(path.join(root, folder), EXTENSIONS[folder]));
    }

    // Original videos are stored at videos/<file>; generated previews are uploaded separately.
    let entries = [];
    try {
      entries = await readdir(path.join(root, "videos"), { withFileTypes: true });
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
    for (const entry of entries) {
      if (entry.isFile() && EXTENSIONS.videos.has(path.extname(entry.name).toLowerCase())) {
        files.push(path.join(root, "videos", entry.name));
      }
    }
  }
  if (mode === "upload-previews" || mode === "upload-all") {
    files.push(...await walkFiles(
      path.join(root, "videos", "preview"),
      new Set([".mp4"])
    ));
  }
  if (!["upload-sources", "upload-previews", "upload-all"].includes(mode)) {
    throw new TypeError("Mode must be upload-sources, upload-previews, or upload-all.");
  }
  return [...new Set(files)].sort((a, b) => a.localeCompare(b));
}

async function readMediaManifest(root) {
  const source = await readFile(path.join(root, "data", "thumbs.js"), "utf8");
  const dataUrl = `data:text/javascript;base64,${Buffer.from(source).toString("base64")}`;
  const module = await import(dataUrl);
  if (!module.MEDIA_MANIFEST || typeof module.MEDIA_MANIFEST !== "object") {
    throw new Error("data/thumbs.js does not contain a valid MEDIA_MANIFEST.");
  }
  return module.MEDIA_MANIFEST;
}

export async function collectR2DownloadFiles(mode, root = process.cwd()) {
  const folders = {
    "download-images": ["images"],
    "download-videos": ["videos"],
    "download-audio": ["audio"],
    "download-sources": ["images", "videos", "audio"]
  };
  const selected = folders[mode];
  if (!selected) {
    throw new TypeError("Mode must be download-images, download-videos, download-audio, or download-sources.");
  }

  const manifest = await readMediaManifest(root);
  const files = [];
  for (const folder of selected) {
    const names = manifest[folder];
    if (!Array.isArray(names)) {
      throw new Error(`MEDIA_MANIFEST.${folder} must be an array before downloading from R2.`);
    }
    for (const name of names) {
      if (typeof name !== "string" || path.basename(name) !== name || !EXTENSIONS[folder].has(path.extname(name).toLowerCase())) {
        throw new Error(`Invalid ${folder} filename in MEDIA_MANIFEST: ${String(name)}`);
      }
      const target = path.join(root, folder, name);
      try {
        await access(target);
      } catch (error) {
        if (error.code !== "ENOENT") throw error;
        files.push({ key: getR2ObjectKey(`${folder}/${name}`), target });
      }
    }
  }
  return files;
}

function runAws(args, env) {
  const result = spawnSync("aws", args, {
    encoding: "utf8",
    env,
    maxBuffer: 8 * 1024 * 1024
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error((result.stderr || result.stdout || "AWS CLI command failed.").trim());
  }
  return result.stdout.trim();
}

function awsEnvironment(config) {
  return {
    ...process.env,
    AWS_ACCESS_KEY_ID: config.accessKeyId,
    AWS_SECRET_ACCESS_KEY: config.secretAccessKey,
    AWS_DEFAULT_REGION: "auto",
    AWS_EC2_METADATA_DISABLED: "true",
    AWS_RETRY_MODE: "standard",
    AWS_MAX_ATTEMPTS: "5"
  };
}

export async function uploadR2Files(files, config, root = process.cwd(), runner = runAws) {
  const env = awsEnvironment(config);
  let uploaded = 0;
  for (const file of files) {
    const relativePath = path.relative(root, file).split(path.sep).join("/");
    const key = getR2ObjectKey(relativePath);
    const sha256 = await hashFile(file);
    const fileSize = (await stat(file)).size;
    const contentType = getR2ContentType(file);

    runner([
      "s3", "cp", file, `s3://${config.bucket}/${key}`,
      "--endpoint-url", config.endpoint,
      "--cache-control", R2_CACHE_CONTROL,
      "--content-type", contentType,
      "--metadata", `sha256=${sha256}`,
      "--only-show-errors"
    ], env);

    const head = runner([
      "s3api", "head-object",
      "--bucket", config.bucket, "--key", key,
      "--endpoint-url", config.endpoint, "--output", "json"
    ], env);
    const metadata = JSON.parse(head);
    if (metadata.ContentLength !== fileSize || metadata.Metadata?.sha256 !== sha256) {
      throw new Error(`R2 verification failed for ${key}: size or SHA-256 metadata mismatch.`);
    }
    uploaded += 1;
    console.log(`Verified R2 object: ${key} (${fileSize} bytes, ${contentType})`);
  }
  return uploaded;
}

export async function downloadR2Files(
  files,
  config,
  root = process.cwd(),
  runner = runAws,
  { allowMissingSha256 = false, writeIntegrityManifest = false } = {}
) {
  const env = awsEnvironment(config);
  let downloaded = 0;
  const integrity = [];
  for (const { key, target } of files) {
    const head = runner([
      "s3api", "head-object",
      "--bucket", config.bucket, "--key", key,
      "--endpoint-url", config.endpoint, "--output", "json"
    ], env);
    const remote = JSON.parse(head);
    const remoteSha = typeof remote.Metadata?.sha256 === "string"
      ? remote.Metadata.sha256.toLowerCase()
      : "";
    if (!Number.isSafeInteger(remote.ContentLength) || remote.ContentLength < 0) {
      throw new Error(`R2 object ${key} is missing a valid ContentLength.`);
    }
    if (remoteSha && !/^[a-f0-9]{64}$/.test(remoteSha)) {
      throw new Error(`R2 object ${key} has malformed SHA-256 metadata.`);
    }
    if (!remoteSha && !allowMissingSha256) {
      throw new Error(`R2 object ${key} is missing SHA-256 metadata (ContentLength=${remote.ContentLength}); refusing an unverified download.`);
    }

    await mkdir(path.dirname(target), { recursive: true });
    const temporary = `${target}.r2-download-${process.pid}.tmp`;
    try {
      runner([
        "s3", "cp", `s3://${config.bucket}/${key}`, temporary,
        "--endpoint-url", config.endpoint, "--only-show-errors"
      ], env);
      const localSize = (await stat(temporary)).size;
      const localHash = await hashFile(temporary);
      if (localSize !== remote.ContentLength) {
        throw new Error(`R2 download verification failed for ${key}: ContentLength mismatch.`);
      }
      if (remoteSha && localHash !== remoteSha) {
        throw new Error(`R2 download verification failed for ${key}: SHA-256 metadata mismatch.`);
      }
      await rename(temporary, target);
      integrity.push({
        key,
        contentLength: localSize,
        sha256: localHash,
        remoteSha256: remoteSha || null,
        verification: remoteSha ? "remote-metadata-sha256-matched" : "downloaded-bytes-sha256"
      });
      downloaded += 1;
      if (remoteSha) {
        console.log(`Verified R2 download: ${key} (${localSize} bytes; remote SHA-256 matched)`);
      } else {
        console.warn(`R2 integrity warning: ${key} has no SHA-256 metadata; downloaded bytes were size-checked and locally hashed over the read-only transfer.`);
      }
    } finally {
      await rm(temporary, { force: true });
    }
  }
  if (writeIntegrityManifest) {
    await writeFile(
      path.join(root, ".r2-source-integrity.json"),
      JSON.stringify({ schemaVersion: 1, objects: integrity }, null, 2) + "\n"
    );
  }
  return downloaded;
}

async function main() {
  const mode = process.argv[2];
  const root = process.cwd();

  if (mode?.startsWith("download-")) {
    const files = await collectR2DownloadFiles(mode, root);
    if (!files.length) {
      console.log(`R2 download skipped: all manifest sources are already present for ${mode}.`);
      return;
    }
    const config = readR2Config(process.env, "R2_READ");
    if (!config.configured) {
      throw new Error(`Missing R2 read-only credentials; ${files.length} manifest source file(s) are absent locally.`);
    }
    console.log(`Downloading ${files.length} missing source file(s) from R2.`);
    const allowMissingSha256 = process.argv.includes("--allow-missing-sha256");
    const downloaded = await downloadR2Files(files, config, root, runAws, {
      allowMissingSha256,
      writeIntegrityManifest: allowMissingSha256
    });
    console.log(`R2 download complete: ${downloaded} object(s) verified.`);
    return;
  }

  const config = readR2Config();
  if (!config.configured) {
    console.log("R2 upload skipped: configure R2_ACCOUNT_ID, R2_BUCKET, R2_ACCESS_KEY_ID, and R2_SECRET_ACCESS_KEY.");
    return;
  }
  const files = await collectR2UploadFiles(mode, root);
  if (!files.length) {
    console.log(`R2 upload skipped: no eligible files found for ${mode}.`);
    return;
  }
  console.log(`Uploading ${files.length} media file(s) to R2 bucket ${config.bucket}; no remote objects will be deleted.`);
  const uploaded = await uploadR2Files(files, config, root);
  console.log(`R2 upload complete: ${uploaded} object(s) uploaded and verified.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((error) => {
    console.error("R2 media transfer failed:", error.message);
    process.exitCode = 1;
  });
}
