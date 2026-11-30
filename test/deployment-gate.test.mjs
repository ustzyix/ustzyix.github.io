import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, chmod, rm } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { readFile } from "node:fs/promises";

async function extractDeploymentGateScript() {
  const workflow = await readFile(new URL("../.github/workflows/media-lifecycle.yml", import.meta.url), "utf8");
  const jobStart = workflow.indexOf("  deployment-gate:\n");
  assert.notEqual(jobStart, -1, "deployment-gate job must exist");
  const runStart = workflow.indexOf("        run: |\n", jobStart);
  assert.notEqual(runStart, -1, "deployment-gate shell step must exist");
  const block = workflow.slice(runStart + "        run: |\n".length).split("\n");
  const script = [];
  for (const line of block) {
    if (line === "") { script.push(""); continue; }
    if (!line.startsWith("          ")) break;
    script.push(line.slice(10));
  }
  assert.ok(script.join("\n").includes("gh api"), "extracted script must call the Pages API");
  return script.join("\n");
}

async function runGate(buildType, failApi = false) {
  const root = await mkdtemp(path.join(os.tmpdir(), "pages-deployment-gate-"));
  try {
    const bin = path.join(root, "bin");
    await mkdir(bin, { recursive: true });
    const gh = path.join(bin, "gh");
    await writeFile(gh, [
      "#!/bin/sh",
      'if [ "$1" = "api" ]; then',
      '  [ "\${MOCK_GH_FAIL:-0}" != "1" ] || exit 1',
      '  printf "%s\\n" "\${MOCK_PAGES_BUILD_TYPE:-}"',
      "  exit 0",
      "fi",
      "exit 64",
      ""
    ].join("\n"));
    await chmod(gh, 0o755);
    const script = await extractDeploymentGateScript();
    return spawnSync("bash", ["-euo", "pipefail", "-c", script], {
      cwd: root, encoding: "utf8",
      env: {
        ...process.env, PATH: bin + path.delimiter + process.env.PATH,
        GITHUB_REPOSITORY: "owner/repo", R2_RESULT: "success", GIT_RESULT: "success",
        RUNTIME_RESULT: "success", MOCK_PAGES_BUILD_TYPE: buildType,
        MOCK_GH_FAIL: failApi ? "1" : "0"
      }
    });
  } finally { await rm(root, { recursive: true, force: true }); }
}

test("Deployment Gate passes only when Pages API reports workflow", async () => {
  const result = await runGate("workflow");
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Publishing Gate passed/);
});

test("Deployment Gate rejects branch-based Pages configuration", async () => {
  const result = await runGate("legacy");
  assert.notEqual(result.status, 0);
  assert.match(result.stdout, /not configured for workflow-based deployments/);
});

test("Deployment Gate fails closed when Pages API is unavailable", async () => {
  const result = await runGate("workflow", true);
  assert.notEqual(result.status, 0);
  assert.match(result.stdout, /Unable to read GitHub Pages build_type/);
});
