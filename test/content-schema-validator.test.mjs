import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { validateContentRepository, validateSchemaValue } from "../scripts/validate-content-schema.mjs";

async function fixture() {
  const root = await mkdtemp(path.join(os.tmpdir(), "content-schema-"));
  await mkdir(path.join(root, "schemas"), { recursive: true });
  await mkdir(path.join(root, "data"), { recursive: true });
  for (const name of ["project-registry.schema.json", "gallery-detail.schema.json"]) {
    const bytes = await readFile(new URL("../schemas/" + name, import.meta.url));
    await writeFile(path.join(root, "schemas", name), bytes);
  }
  await writeFile(path.join(root, "data/projects.json"), JSON.stringify({
    projects: [{
      id: "videos-01", type: "gallery", code: "V01", title: "Fixture",
      sub: "Schema fixture", year: "2026", data: "data/videos-01.js"
    }]
  }));
  await writeFile(path.join(root, "data/videos-01.json"), JSON.stringify({
    folder: "videos", photos: [{ file: "clip.mp4" }]
  }));
  await writeFile(path.join(root, "data/videos-01.js"), 'import data from "./videos-01.json"; export default data;\n');
  await writeFile(path.join(root, "data/thumbs.js"),
    'export const MEDIA_MANIFEST_VERSION = "' + "a".repeat(40) + '";\n' +
    'export const THUMBS_MAP = {};\n' +
    'export const MEDIA_MANIFEST = {"images":[],"videos":["clip.mp4"],"audio":[]};\n'
  );
  return root;
}

test("Schema validator accepts repository-shaped registry, Gallery JSON, and runtime compatibility module", async () => {
  const root = await fixture();
  try {
    const result = await validateContentRepository({ root, strictManifest: true });
    assert.deepEqual(result.errors, []);
    assert.deepEqual(result.warnings, []);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("Schema validator rejects invalid required fields and Gallery photo variants", async () => {
  const root = await fixture();
  try {
    const registry = JSON.parse(await readFile(path.join(root, "data/projects.json"), "utf8"));
    registry.projects[0].code = "";
    await writeFile(path.join(root, "data/projects.json"), JSON.stringify(registry));
    await writeFile(path.join(root, "data/videos-01.json"), JSON.stringify({ folder: "videos", photos: [42] }));
    const result = await validateContentRepository({ root, strictManifest: true });
    assert.ok(result.errors.some(value => value.includes("code") && value.includes("minLength")));
    assert.ok(result.errors.some(value => value.includes("photos[0]") && value.includes("exactly one allowed schema variant")));
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("Strict Manifest mode promotes missing Gallery references from warnings to errors", async () => {
  const root = await fixture();
  try {
    const file = path.join(root, "data/thumbs.js");
    const source = await readFile(file, "utf8");
    await writeFile(file, source.replace('"videos":["clip.mp4"]', '"videos":[]'));
    const relaxed = await validateContentRepository({ root, strictManifest: false });
    const strict = await validateContentRepository({ root, strictManifest: true });
    assert.ok(relaxed.warnings.some(value => value.includes("missing project reference clip.mp4")));
    assert.ok(!relaxed.errors.some(value => value.includes("missing project reference clip.mp4")));
    assert.ok(strict.errors.some(value => value.includes("missing project reference clip.mp4")));
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("Schema value validator enforces oneOf, enum, and numeric bounds", () => {
  const schema = {
    type: "object", required: ["kind", "ratio"],
    properties: {
      kind: { enum: ["image", "video"] },
      ratio: { type: "number", minimum: 0.1, maximum: 4 },
      value: { oneOf: [{ type: "string" }, { type: "null" }] }
    }
  };
  assert.deepEqual(validateSchemaValue(schema, { kind: "video", ratio: 1.5, value: null }), []);
  assert.ok(validateSchemaValue(schema, { kind: "audio", ratio: 0, value: 1 }).length >= 3);
});
