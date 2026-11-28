#!/usr/bin/env node
import { readdir, readFile } from "node:fs/promises";

const workflowDir = new URL("../.github/workflows/", import.meta.url);
const entries = await readdir(workflowDir);
const workflowFiles = entries.filter((name) => name.endsWith(".yml") || name.endsWith(".yaml"));
const errors = [];
let checkedActions = 0;

for (const name of workflowFiles) {
  const content = await readFile(new URL(name, workflowDir), "utf8");
  const lines = content.split(/\r?\n/);

  for (let index = 0; index < lines.length; index += 1) {
    const match = lines[index].match(/^\s*uses:\s*([^\s#]+)/);
    if (!match) continue;

    const action = match[1];
    if (action.startsWith("./")) continue;

    checkedActions += 1;
    const separator = action.lastIndexOf("@");
    const ref = separator >= 0 ? action.slice(separator + 1) : "";
    if (!/^[a-f0-9]{40}$/i.test(ref)) {
      errors.push(`${name}:${index + 1} must pin ${action} to a full 40-character commit SHA.`);
    }
  }
}

const thumbnailWorkflow = await readFile(new URL("make-thumbs.yml", workflowDir), "utf8");
const requirements = await readFile(new URL("../requirements-media.txt", import.meta.url), "utf8");
if (!/Pillow==13\.0\.0\s+\\\s*--hash=sha256:[a-f0-9]{64}/m.test(requirements)) {
  errors.push("requirements-media.txt must pin Pillow 13.0.0 with a SHA-256 wheel hash.");
}
if (!/pip install[^\n]*--require-hashes[^\n]*--only-binary=:all:[^\n]*--no-deps[^\n]*-r requirements-media\.txt/.test(thumbnailWorkflow)) {
  errors.push("make-thumbs.yml must install the hashed Pillow lock with --require-hashes, binary-only, and --no-deps.");
}

for (const name of ["make-thumbs.yml", "video-preview.yml"]) {
  const content = await readFile(new URL(name, workflowDir), "utf8");
  if (!content.includes("runs-on: ubuntu-24.04")) {
    errors.push(`${name} must use the pinned ubuntu-24.04 runner image family.`);
  }
  if (!/uses:\s*actions\/attest@[a-f0-9]{40}/.test(content)) {
    errors.push(`${name} must generate a SHA-pinned GitHub artifact attestation.`);
  }
  if (!content.includes("gh attestation verify") || !content.includes("node scripts/artifact-manifest.mjs verify")) {
    errors.push(`${name} must verify artifact provenance and per-file SHA-256 integrity before publishing.`);
  }
  if (!content.includes("node scripts/artifact-manifest.mjs create")) {
    errors.push(`${name} must create an artifact integrity manifest before upload.`);
  }
}

if (errors.length) {
  console.error(`Workflow dependency validation: ${errors.length} error(s).`);
  for (const error of errors) console.error("ERROR: " + error);
  process.exitCode = 1;
} else {
  console.log(`Workflow dependency validation: passed (${workflowFiles.length} workflow file(s), ${checkedActions} pinned action(s), Pillow hash lock, artifact attestations).`);
}
