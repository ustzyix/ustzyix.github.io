#!/usr/bin/env node
import { createHash } from "node:crypto";
import { lstat, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

const MANIFEST_VERSION = 1;

async function collectFiles(roots, cwd) {
  const files = [];
  const visit = async (absolutePath) => {
    const info = await lstat(absolutePath);
    if (info.isSymbolicLink()) {
      throw new Error(`Symbolic links are not allowed in build artifacts: ${absolutePath}`);
    }
    if (info.isDirectory()) {
      const children = await readdir(absolutePath);
      children.sort();
      for (const child of children) await visit(path.join(absolutePath, child));
      return;
    }
    if (!info.isFile()) {
      throw new Error(`Unsupported build artifact entry: ${absolutePath}`);
    }
    const relative = path.relative(cwd, absolutePath).split(path.sep).join("/");
    if (!relative || relative === ".." || relative.startsWith("../") || path.isAbsolute(relative)) {
      throw new Error(`Build artifact path escapes workspace: ${relative}`);
    }
    const bytes = await readFile(absolutePath);
    files.push({
      path: relative,
      size: bytes.length,
      sha256: createHash("sha256").update(bytes).digest("hex")
    });
  };

  for (const root of roots) {
    const absolutePath = path.resolve(cwd, root);
    const relative = path.relative(cwd, absolutePath);
    if (relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
      throw new Error(`Artifact root escapes workspace: ${root}`);
    }
    await visit(absolutePath);
  }
  files.sort((a, b) => a.path.localeCompare(b.path));
  const seen = new Set();
  for (const file of files) {
    if (seen.has(file.path)) throw new Error(`Duplicate artifact path: ${file.path}`);
    seen.add(file.path);
  }
  return files;
}

export async function createManifest(manifestPath, roots, cwd = process.cwd()) {
  if (!roots.length) throw new Error("At least one artifact root is required.");
  const files = await collectFiles(roots, cwd);
  if (!files.length) throw new Error("Refusing to create an empty artifact manifest.");
  const manifest = { schemaVersion: MANIFEST_VERSION, files };
  await writeFile(path.resolve(cwd, manifestPath), JSON.stringify(manifest, null, 2) + "\n", "utf8");
  return manifest;
}

export async function verifyManifest(manifestPath, roots, cwd = process.cwd()) {
  if (!roots.length) throw new Error("At least one artifact root is required.");
  const manifest = JSON.parse(await readFile(path.resolve(cwd, manifestPath), "utf8"));
  if (manifest?.schemaVersion !== MANIFEST_VERSION || !Array.isArray(manifest.files)) {
    throw new Error("Unsupported or malformed artifact manifest.");
  }
  const actual = await collectFiles(roots, cwd);
  const expectedByPath = new Map();
  for (const entry of manifest.files) {
    if (!entry || typeof entry.path !== "string" || !/^[a-f0-9]{64}$/.test(entry.sha256)
        || !Number.isSafeInteger(entry.size) || entry.size < 0 || expectedByPath.has(entry.path)) {
      throw new Error("Artifact manifest contains an invalid or duplicate entry.");
    }
    expectedByPath.set(entry.path, entry);
  }
  if (actual.length !== expectedByPath.size) {
    throw new Error(`Artifact file count mismatch: expected ${expectedByPath.size}, found ${actual.length}.`);
  }
  for (const file of actual) {
    const expected = expectedByPath.get(file.path);
    if (!expected || expected.size !== file.size || expected.sha256 !== file.sha256) {
      throw new Error(`Artifact integrity check failed: ${file.path}`);
    }
  }
  return { verified: actual.length };
}

async function main(args) {
  const [mode, manifestPath, ...roots] = args;
  if (!["create", "verify"].includes(mode) || !manifestPath || roots.length === 0) {
    throw new Error("Usage: node scripts/artifact-manifest.mjs <create|verify> <manifest-path> <artifact-path>...");
  }
  if (mode === "create") {
    const result = await createManifest(manifestPath, roots);
    console.log(`Artifact manifest created: ${result.files.length} file(s).`);
  } else {
    const result = await verifyManifest(manifestPath, roots);
    console.log(`Artifact integrity verified: ${result.verified} file(s).`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(`Artifact manifest: ${error.message}`);
    process.exitCode = 1;
  });
}
