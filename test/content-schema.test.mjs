import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  validateContentRepository,
  validateSchemaValue
} from "../scripts/validate-content-schema.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("current project registry and detail JSON satisfy the compatibility schemas", async () => {
  const result = await validateContentRepository({ root: ROOT });
  assert.deepEqual(result.errors, []);
});

test("current media manifest drift is visible without breaking compatibility validation", async () => {
  const result = await validateContentRepository({ root: ROOT });
  assert.ok(result.warnings.some((warning) => warning.includes("1000175719.mp4")));
});

test("strict manifest mode promotes project-to-manifest drift to an error", async () => {
  const result = await validateContentRepository({ root: ROOT, strictManifest: true });
  assert.ok(result.errors.some((error) => error.includes("1000175719.mp4")));
});

test("registry schema rejects duplicate-shape omissions and invalid project IDs", async () => {
  const schema = JSON.parse(await readFile(path.join(ROOT, "schemas", "project-registry.schema.json"), "utf8"));
  assert.ok(validateSchemaValue(schema, { projects: [{ id: "Bad ID" }] }).length > 0);
});

test("gallery detail schema preserves string entries and object entries with explicit sources", async () => {
  const schema = JSON.parse(await readFile(path.join(ROOT, "schemas", "gallery-detail.schema.json"), "utf8"));
  assert.deepEqual(validateSchemaValue(schema, {
    folder: "videos",
    photos: ["legacy.mp4", { src: "https://media.example.test/clip.mp4", title: "Explicit source" }]
  }), []);
});

test("gallery detail schema rejects path traversal and invalid aspect ratios", async () => {
  const schema = JSON.parse(await readFile(path.join(ROOT, "schemas", "gallery-detail.schema.json"), "utf8"));
  const result = validateSchemaValue(schema, {
    folder: "videos",
    photos: [{ file: "../escape.mp4", ratio: 0 }]
  });
  assert.ok(result.length > 0);
});
