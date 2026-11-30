import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile, symlink } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createManifest, verifyManifest } from "../scripts/artifact-manifest.mjs";

async function withWorkspace(run) {
  const cwd = await mkdtemp(path.join(os.tmpdir(), "artifact-manifest-"));
  try {
    await mkdir(path.join(cwd, "output"), { recursive: true });
    await writeFile(path.join(cwd, "output", "asset.bin"), Buffer.from([1, 2, 3]));
    await run(cwd);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
}

test("artifact manifest verifies unchanged files", async () => {
  await withWorkspace(async (cwd) => {
    await createManifest("manifest.json", ["output"], cwd);
    const result = await verifyManifest("manifest.json", ["output"], cwd);
    assert.equal(result.verified, 1);
  });
});

test("artifact manifest rejects modified files", async () => {
  await withWorkspace(async (cwd) => {
    await createManifest("manifest.json", ["output"], cwd);
    await writeFile(path.join(cwd, "output", "asset.bin"), "changed");
    await assert.rejects(verifyManifest("manifest.json", ["output"], cwd), /integrity check failed/);
  });
});

test("artifact manifest rejects unexpected files", async () => {
  await withWorkspace(async (cwd) => {
    await createManifest("manifest.json", ["output"], cwd);
    await writeFile(path.join(cwd, "output", "unexpected.bin"), "unexpected");
    await assert.rejects(verifyManifest("manifest.json", ["output"], cwd), /file count mismatch/);
  });
});

test("artifact manifest rejects paths outside the workspace", async () => {
  await withWorkspace(async (cwd) => {
    await assert.rejects(createManifest("manifest.json", ["../outside"], cwd));
  });
});

test("artifact manifest rejects a tampered manifest path", async () => {
  await withWorkspace(async (cwd) => {
    await createManifest("manifest.json", ["output"], cwd);
    const manifest = JSON.parse(await readFile(path.join(cwd, "manifest.json"), "utf8"));
    manifest.files[0].path = "../outside";
    await writeFile(path.join(cwd, "manifest.json"), JSON.stringify(manifest));
    await assert.rejects(verifyManifest("manifest.json", ["output"], cwd), /integrity check failed/);
  });
});

test("artifact manifest rejects symbolic links", async () => {
  await withWorkspace(async (cwd) => {
    await writeFile(path.join(cwd, "outside.bin"), "outside");
    await symlink(path.join(cwd, "outside.bin"), path.join(cwd, "output", "link.bin"));
    await assert.rejects(createManifest("manifest.json", ["output"], cwd), /Symbolic links are not allowed/);
  });
});
