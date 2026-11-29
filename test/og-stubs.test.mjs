import { test } from "node:test";
import assert from "node:assert/strict";
import { GALLERY } from "../data/projects.js";
import { renderStub } from "../scripts/generate-og-stubs.mjs";

test("every project declares complete, local share metadata", () => {
  assert.equal(GALLERY.projects.length, 2);
  for (const project of GALLERY.projects) {
    assert.match(project.id, /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
    assert.ok(project.share.description.length > 20);
    assert.ok(project.share.image.startsWith("/og/"));
    assert.ok(project.share.image.endsWith(".jpg"));
    assert.ok(project.share.imageSource.startsWith("/"));
    assert.ok(project.share.imageAlt.length > 5);
  }
});

test("project stubs contain unique crawler metadata and a large-image card", () => {
  const rendered = GALLERY.projects.map(renderStub);
  assert.notEqual(rendered[0], rendered[1]);
  for (let index = 0; index < rendered.length; index++) {
    const project = GALLERY.projects[index];
    const html = rendered[index];
    assert.ok(html.includes(`https://ustzyix.github.io/p/${project.id}/`));
    assert.ok(html.includes(`https://ustzyix.github.io${project.share.image.replaceAll(" ", "%20")}`));
    assert.ok(html.includes('name="twitter:card" content="summary_large_image"'));
    assert.ok(html.includes(`data-project-id="${project.id}"`));
    assert.ok(!html.includes('http-equiv="refresh"'));
  }
});
