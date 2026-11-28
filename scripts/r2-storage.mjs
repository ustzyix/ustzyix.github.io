#!/usr/bin/env node
/* Optional, non-destructive Cloudflare R2 media uploader.
   Uses the AWS CLI's S3-compatible multipart support; never deletes remote objects. */
import { createHash } from "node:crypto";
import { readdir, stat } from "node:fs/promises";
import { createReadStream } from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

export const R2_CACHE_CONTROL = "public, max-age=31536000, immutable";

const MEDIA_TYPES = Object.freeze({
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".avif": "image/avif",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".mov": "video/quicktime",
  ".m4v": "video/x-m4v",
  ".mp3": "audio/mpeg",
  ".m4a": "audio/mp4",
  ".wav": "audio/wav",
  ".ogg": "audio/ogg",
  ".flac": "audio/flac"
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
  const normalized = relativePath.replaceAll("\\\\", "/");
  if (
    normalized.startsWith("/") ||
    normalized.split("/").some((part) => !part || part === "." || part === "..") ||
    /^[a-z]:/i.test(normalized)
  ) {
    throw new TypeError("R2 object path must not escape its media root.");
  }
  return normalized;
}

export function readR2Config(env = process.env) {
  const accountId = String(env.R2_ACCOUNT_ID || "").trim();
  const bucket = String(env.R2_BUCKET || "").trim();
  const accessKeyId = String(env.R2_ACCESS_KEY_ID || "").trim();
  const secretAccessKey = String(env.R2_SECRET_ACCESS_KEY || "").trim();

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
    throw new TypeError("Both R2 access key and secret key are required.");
  }

  return {
    configured: true,
    bucket,
    endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
    accessKeyId,
    secretAccessKey
  };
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
      const found = await walkFiles(path.join(root, folder), EXTENSIONS[folder]);
      files.push(...found);
    }

    // Original videos are stored at videos/<file>; generated previews are a separate upload.
    const videoDir = path.join(root, "videos");
    let entries = [];
    try {
      entries = await readdir(videoDir, { withFileTypes: true });
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
    for (const entry of entries) {
      if (entry.isFile() && EXTENSIONS.videos.has(path.extname(entry.name).toLowerCase())) {
        files.push(path.join(videoDir, entry.name));
      }
    }
  }
  if (mode === "upload-previews" || mode === "upload-all") {
    await walkFiles(
      path.join(root, "videos", "preview"),
      new Set([".mp4"]),
      files
    );
  } else if (mode !== "upload-sources" && mode !== "upload-all") {
    throw new TypeError("Mode must be upload-sources, upload-previews, or upload-all.");
  }

  return [...new Set(files)].sort((a, b) => a.localeCompare(b));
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

export async function uploadR2Files(files, config, root = process.cwd(), runner = runAws) {
  const awsEnv = {
    ...process.env,
    AWS_ACCESS_KEY_ID: config.accessKeyId,
    AWS_SECRET_ACCESS_KEY: config.secretAccessKey,
    AWS_DEFAULT_REGION: "auto",
    AWS_EC2_METADATA_DISABLED: "true",
    AWS_RETRY_MODE: "standard",
    AWS_MAX_ATTEMPTS: "5"
  };

  let uploaded = 0;
  for (const file of files) {
    const relativePath = path.relative(root, file).split(path.sep).join("/");
    const key = getR2ObjectKey(relativePath);
    const digest = createHash("sha256");
    for await (const chunk of createReadStream(file)) digest.update(chunk);
    const sha256 = digest.digest("hex");
    const fileSize = (await stat(file)).size;
    const contentType = getR2ContentType(file);

    runner([
      "s3", "cp", file, `s3://${config.bucket}/${key}`,
      "--endpoint-url", config.endpoint,
      "--cache-control", R2_CACHE_CONTROL,
      "--content-type", contentType,
      "--metadata", `sha256=${sha256}`,
      "--only-show-errors"
    ], awsEnv);

    const head = runner([
      "s3api", "head-object",
      "--bucket", config.bucket,
      "--key", key,
      "--endpoint-url", config.endpoint,
      "--output", "json"
    ], awsEnv);
    const metadata = JSON.parse(head);
    if (metadata.ContentLength !== fileSize || metadata.Metadata?.sha256 !== sha256) {
      throw new Error(`R2 verification failed for ${key}: size or SHA-256 metadata mismatch.`);
    }
    uploaded += 1;
    console.log(`Verified R2 object: ${key} (${fileSize} bytes, ${contentType})`);
  }
  return uploaded;
}

async function main() {
  const mode = process.argv[2];
  const config = readR2Config();
  if (!config.configured) {
    console.log("R2 upload skipped: configure R2_ACCOUNT_ID, R2_BUCKET, R2_ACCESS_KEY_ID, and R2_SECRET_ACCESS_KEY.");
    return;
  }

  const files = await collectR2UploadFiles(mode);
  if (!files.length) {
    console.log(`R2 upload skipped: no eligible files found for ${mode}.`);
    return;
  }

  console.log(`Uploading ${files.length} media file(s) to R2 bucket ${config.bucket}; no remote objects will be deleted.`);
  const uploaded = await uploadR2Files(files, config);
  console.log(`R2 upload complete: ${uploaded} object(s) uploaded and verified.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((error) => {
    console.error("R2 media upload failed:", error.message);
    process.exitCode = 1;
  });
}
