#!/usr/bin/env node
import { createHash } from "node:crypto";
import { mkdir, readFile, stat, copyFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const sha256 = value => createHash("sha256").update(value).digest("hex");
function run(command, args) {
  const result = spawnSync(command, args, { stdio: "inherit" });
  if (result.status !== 0) throw new Error(command + " failed with exit code " + result.status);
}
async function nonEmpty(file) {
  try { return (await stat(file)).isFile() && (await stat(file)).size > 0; } catch { return false; }
}
export async function generateMedia({ root = process.cwd(), planPath = "media-plan.json", cacheDir = ".media-cache", outputDir = ".media-lifecycle-bundle" } = {}) {
  const plan = JSON.parse(await readFile(path.join(root, planPath), "utf8"));
  await mkdir(path.join(root, cacheDir), { recursive: true });
  await mkdir(path.join(root, outputDir, "previews"), { recursive: true });
  await mkdir(path.join(root, outputDir, "posters"), { recursive: true });
  const results = [];
  for (const item of plan.items) {
    const filename = path.basename(item.originalKey);
    const original = path.join(root, "videos", filename);
    const bytes = await readFile(original);
    if (sha256(bytes) !== item.originalSha256) throw new Error("Source hash changed after lock: " + item.originalKey);
    const previewCache = path.join(root, cacheDir, item.idempotencyKey + ".preview.mp4");
    const posterCache = path.join(root, cacheDir, item.idempotencyKey + ".webp");
    let reused = await nonEmpty(previewCache) && await nonEmpty(posterCache);
    if (reused) {
      try {
        run("ffmpeg", ["-hide_banner", "-v", "error", "-i", previewCache, "-f", "null", "-"]);
        run("ffmpeg", ["-hide_banner", "-v", "error", "-i", posterCache, "-f", "null", "-"]);
      }
      catch { reused = false; }
    }
    if (!reused) {
      run("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-i", original,
        "-map", "0:v:0", "-vf", "scale=-2:min(480\\,ih)", "-an", "-sn", "-dn",
        "-c:v", "libx264", "-preset", "medium", "-crf", "30", "-pix_fmt", "yuv420p",
        "-movflags", "+faststart", previewCache]);
      run("ffmpeg", ["-hide_banner", "-v", "error", "-i", previewCache, "-f", "null", "-"]);
      try {
        run("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-ss", "0.5", "-i", original,
          "-frames:v", "1", "-vf", "scale=800:800:force_original_aspect_ratio=decrease",
          "-c:v", "libwebp", "-quality", "78", posterCache]);
      } catch {
        run("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-i", original,
          "-frames:v", "1", "-vf", "scale=800:800:force_original_aspect_ratio=decrease",
          "-c:v", "libwebp", "-quality", "78", posterCache]);
      }
    }
    if (!(await nonEmpty(previewCache)) || !(await nonEmpty(posterCache))) throw new Error("Generated output is missing for " + filename);
    const previewOut = path.join(root, outputDir, "previews", path.basename(item.previewKey));
    const posterOut = path.join(root, outputDir, "posters", path.basename(item.posterPath));
    await copyFile(previewCache, previewOut);
    await copyFile(posterCache, posterOut);
    results.push({
      id: item.id, originalKey: item.originalKey, originalSha256: item.originalSha256,
      idempotencyKey: item.idempotencyKey, previewKey: item.previewKey,
      previewSha256: sha256(await readFile(previewOut)), previewSize: (await stat(previewOut)).size,
      posterPath: item.posterPath, posterSha256: sha256(await readFile(posterOut)),
      posterSize: (await stat(posterOut)).size, reused
    });
  }
  await writeFile(path.join(root, outputDir, "media-plan.json"), JSON.stringify(plan, null, 2) + "\n");
  await writeFile(path.join(root, outputDir, "preview-manifest.json"), JSON.stringify({
    schemaVersion: 1, sourceCommit: plan.source.commit, pipelineVersion: plan.pipeline.version,
    profile: plan.pipeline.profile, items: results
  }, null, 2) + "\n");
  return { items: results };
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const result = await generateMedia();
  console.log("Media generation complete: " + result.items.length + " item(s); reused " + result.items.filter(item => item.reused).length + ".");
}
