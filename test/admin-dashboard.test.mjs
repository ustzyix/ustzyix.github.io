import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const [landing, html, script, styles, docs, phase3Docs] = await Promise.all([
  readFile(new URL("../admin/index.html", import.meta.url), "utf8"),
  readFile(new URL("../.github/cms/public/admin/index.html", import.meta.url), "utf8"),
  readFile(new URL("../.github/cms/public/admin/admin.js", import.meta.url), "utf8"),
  readFile(new URL("../.github/cms/public/admin/admin.css", import.meta.url), "utf8"),
  readFile(new URL("../docs/cms-phase-2.md", import.meta.url), "utf8"),
  readFile(new URL("../docs/cms-phase-3.md", import.meta.url), "utf8")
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
  assert.match(script, /requireSession\(\)\.then\(async/);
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


test("Media Library exposes authenticated image upload and guarded delete controls", () => {
  assert.match(html, /id="r2-image-grid"/);
  assert.match(html, /id="r2-image-search"/);
  assert.match(script, /r2-image-search/);
  assert.match(html, /id="image-file-input"/);
  assert.match(html, /id="upload-image-button"/);
  assert.match(html, /id="load-more-images"/);
  assert.match(html, /image\/avif/);
  assert.match(script, /\/api\/media\/images/);
  assert.match(script, /X-CMS-Request/);
  assert.match(script, /10 \* 1024 \* 1024/);
  assert.match(html, /Delete is limited to images uploaded by this CMS account/);
  assert.match(script, /data-delete-image/);
  assert.match(script, /method: "DELETE"/);
  assert.ok(script.includes("window.confirm"));
  assert.match(script, /X-CMS-Request/);
  assert.ok(script.includes("state.r2Cursor = null"));
  assert.match(phase3Docs, /10 MB/);
  assert.match(phase3Docs, /Delete policy \(Phase 3\.2\)/);
});
