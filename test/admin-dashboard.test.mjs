import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const [landing, html, script, styles, docs] = await Promise.all([
  readFile(new URL("../admin/index.html", import.meta.url), "utf8"),
  readFile(new URL("../.github/cms/public/admin/index.html", import.meta.url), "utf8"),
  readFile(new URL("../.github/cms/public/admin/admin.js", import.meta.url), "utf8"),
  readFile(new URL("../.github/cms/public/admin/admin.css", import.meta.url), "utf8"),
  readFile(new URL("../docs/cms-phase-2.md", import.meta.url), "utf8")
]);

test("GitHub Pages admin entry only links to the authenticated CMS Worker", () => {
  assert.match(landing, /secure Content Studio/);
  assert.match(landing, /ustzyix-content-studio\.nearzaaaaaa007\.workers\.dev\/admin\//);
  assert.doesNotMatch(landing, /type="module"|admin\.js|admin\.css/);
});

test("Protected Content Studio assets preserve the read-only project dashboard", () => {
  assert.match(html, /<title>Content Studio/);
  assert.match(html, /\.\/admin\.css/);
  assert.match(html, /type="module" src="\.\/admin\.js"/);
  assert.match(html, /id="account-label"/);
  assert.match(html, /action="\/auth\/logout"/);
  assert.match(styles, /@media\(max-width:640px\)/);
  assert.match(script, /from "\.\.\/data\/projects\.js"/);
  assert.match(script, /safeProjectPath/);
  assert.match(script, /requireSession\(\)\.then\(loadProjects\)/);
  assert.match(script, /GALLERY\?\.projects/);
});

test("Dashboard retains overview, project, detail, and media inventory views", () => {
  for (const id of ["view-overview", "view-projects", "view-media", "view-project-detail"]) {
    assert.match(html, new RegExp('id="' + id + '"'));
  }
  assert.match(script, /renderStats/);
  assert.match(script, /renderMedia/);
  assert.match(script, /showProject/);
});

test("CMS documentation records the single-account boundary and no-write scope", () => {
  assert.match(docs, /CMS_ALLOWED_GITHUB_LOGIN/);
  assert.match(docs, /single/);
  assert.match(docs, /no repository write/);
  assert.match(docs, /does not deploy the Worker/);
});
