import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const [html, script, styles, docs] = await Promise.all([
  readFile(new URL("../admin/index.html", import.meta.url), "utf8"),
  readFile(new URL("../admin/admin.js", import.meta.url), "utf8"),
  readFile(new URL("../admin/admin.css", import.meta.url), "utf8"),
  readFile(new URL("../docs/cms-phase-1.md", import.meta.url), "utf8")
]);

test("Content Studio has a static entry point and responsive application assets", () => {
  assert.match(html, /<title>Content Studio/);
  assert.match(html, /\.\/admin\.css/);
  assert.match(html, /type="module" src="\.\/admin\.js"/);
  assert.match(styles, /@media\(max-width:640px\)/);
});

test("Content Studio reads the existing project registry and project modules", () => {
  assert.match(script, /from "\.\.\/data\/projects\.js"/);
  assert.match(script, /safeProjectPath/);
  assert.match(script, /import\(moduleUrl\.href\)/);
  assert.match(script, /GALLERY\?\.projects/);
});

test("Phase 1 exposes project, overview, and media inventory views", () => {
  for (const id of ["view-overview", "view-projects", "view-media", "view-project-detail"]) {
    assert.match(html, new RegExp(`id="${id}"`));
  }
  assert.match(script, /renderStats/);
  assert.match(script, /renderMedia/);
  assert.match(script, /showProject/);
});

test("Phase 1 remains read-only and does not ship credentials or mutation APIs", () => {
  assert.match(html, /Read-only foundation/);
  assert.match(html, /Do not enter credentials here/);
  assert.match(docs, /single-GitHub-account restriction/);
  assert.match(docs, /not implemented in Phase 1/);
  assert.doesNotMatch(script, /Authorization|Bearer\s|localStorage|sessionStorage|fetch\s*\(|XMLHttpRequest|\.put\s*\(|\.delete\s*\(/i);
  assert.doesNotMatch(html, /password|client_secret|access_token/i);
});

test("Project data paths are constrained before dynamic module loading", () => {
  assert.ok(script.includes(String.raw`^data\/[a-z0-9-]+\.js$`));
});
