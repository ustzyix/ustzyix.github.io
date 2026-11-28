#!/usr/bin/env node
import { readdir, readFile } from "node:fs/promises";
import { validateWorkflowGovernance } from "./workflow-governance.mjs";

const workflowDir = new URL("../.github/workflows/", import.meta.url);
const entries = await readdir(workflowDir);
const workflowFiles = entries.filter((name) => name.endsWith(".yml") || name.endsWith(".yaml"));
const errors = [];
let checkedActions = 0;

for (const name of workflowFiles) {
  const content = await readFile(new URL(name, workflowDir), "utf8");
  errors.push(...validateWorkflowGovernance(name, content).map((error) => `${name}: ${error}`));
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
if (!/MEDIA_MANIFEST_VERSION:\s*\$\{\{\s*github\.sha\s*\}\}/.test(thumbnailWorkflow)
    || !thumbnailWorkflow.includes("MEDIA_MANIFEST_VERSION =")) {
  errors.push("make-thumbs.yml must generate the media manifest cache version from the source commit SHA.");
}

const jobBlock = (content, jobName) => {
  const start = content.indexOf(`  ${jobName}:\n`);
  if (start < 0) return "";
  const rest = content.slice(start);
  const next = rest.slice(1).search(/\n  [a-zA-Z0-9_-]+:\n/);
  return next < 0 ? rest : rest.slice(0, next + 1);
};

const r2Uploader = await readFile(new URL("../scripts/r2-storage.mjs", import.meta.url), "utf8");
if (!r2Uploader.includes("public, max-age=31536000, immutable")
    || !r2Uploader.includes('"s3api", "head-object"')
    || !r2Uploader.includes("Metadata?.sha256")
    || r2Uploader.includes('"s3api", "delete-object"')) {
  errors.push("R2 transfer must apply immutable cache metadata, verify SHA-256, and avoid remote deletion.");
}
for (const [name, buildJob, attestJob, publishJob, workflowPath] of [
  ["make-thumbs.yml", "build-thumbs", "attest-thumbnails", "publish-thumbnails", ".github/workflows/make-thumbs.yml"],
  ["video-preview.yml", "generate-previews", "attest-previews", "publish-previews", ".github/workflows/video-preview.yml"]
]) {
  const content = await readFile(new URL(name, workflowDir), "utf8");
  if (!content.includes("runs-on: ubuntu-24.04")) {
    errors.push(`${name} must use the ubuntu-24.04 runner image family.`);
  }
  if (!/uses:\s*actions\/attest@[a-f0-9]{40}/.test(content)) {
    errors.push(`${name} must use a SHA-pinned GitHub artifact attestation action.`);
  }
  if (!content.includes("gh attestation verify") || !content.includes("node scripts/artifact-manifest.mjs verify")) {
    errors.push(`${name} must verify provenance and per-file SHA-256 integrity before publishing.`);
  }
  if (!content.includes("node scripts/artifact-manifest.mjs create")) {
    errors.push(`${name} must create an artifact integrity manifest before upload.`);
  }

  const build = jobBlock(content, buildJob);
  const attest = jobBlock(content, attestJob);
  const publish = jobBlock(content, publishJob);
  const uploadJobName = name === "make-thumbs.yml" ? "upload-r2-sources" : "upload-r2-media";
  const upload = jobBlock(content, uploadJobName);
  const downloadMode = name === "make-thumbs.yml" ? "download-images" : "download-videos";
  if (!build || /id-token:\s*write|attestations:\s*write|contents:\s*write/.test(build)) {
    errors.push(`${name} processing job must not receive OIDC, attestation-write, or repository-write permissions.`);
  }
  if (!attest.includes(`needs: ${buildJob}`) || !attest.includes("id-token: write")
      || !attest.includes("attestations: write") || !attest.includes("actions/attest@")) {
    errors.push(`${name} must use a separate least-privilege attestation job after processing.`);
  }
  if (!publish.includes(`needs: ${attestJob}`) || !publish.includes("contents: write")
      || !publish.includes("attestations: read")) {
    errors.push(`${name} publishing job must depend on attestation and scope write/read permissions.`);
  }
  if (!build.includes("R2_READ_ACCESS_KEY_ID") || !build.includes("R2_READ_SECRET_ACCESS_KEY")
      || !build.includes("node scripts/r2-storage.mjs " + downloadMode)) {
    errors.push(name + " must restore absent sources using separate read-only R2 credentials.");
  }
  if (!upload.includes("if: github.ref == 'refs/heads/main'")
      || !upload.includes("contents: read") || !upload.includes("persist-credentials: false")
      || !upload.includes("R2_ACCESS_KEY_ID") || !upload.includes("R2_SECRET_ACCESS_KEY")
      || !upload.includes("node scripts/r2-storage.mjs")) {
    errors.push(name + " must isolate R2 upload credentials in a main-only read-only repository job.");
  }
  if (!content.includes(`--signer-workflow "$GITHUB_REPOSITORY/${workflowPath}"`)) {
    errors.push(`${name} must verify attestations from its exact workflow identity.`);
  }
}

if (errors.length) {
  console.error(`Workflow dependency validation: ${errors.length} error(s).`);
  for (const error of errors) console.error("ERROR: " + error);
  process.exitCode = 1;
} else {
  console.log(`Workflow dependency validation: passed (${workflowFiles.length} workflow file(s), ${checkedActions} pinned action(s), Pillow hash lock, isolated attestations, and artifact integrity checks).`);
}
