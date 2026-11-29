#!/usr/bin/env node
import { access, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { GALLERY } from "../data/projects.js";
import { renderStub } from "./generate-og-stubs.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const errors = [];
const ids = new Set();

for (const project of GALLERY.projects || []) {
  if (ids.has(project.id)) errors.push(`Duplicate project id: ${project.id}`);
  ids.add(project.id);

  const file = path.join(ROOT, "p", project.id, "index.html");
  const html = await readFile(file, "utf8").catch(() => "");
  if (!html) {
    errors.push(`Missing OG stub: p/${project.id}/index.html`);
    continue;
  }

  if (html !== renderStub(project)) errors.push(`OG stub does not match registry: p/${project.id}/index.html`);
  if (!html.includes(`property="og:url" content="https://ustzyix.github.io/p/${project.id}/"`)) {
    errors.push(`Incorrect og:url for ${project.id}`);
  }
  if (!html.includes('name="twitter:card" content="summary_large_image"')) {
    errors.push(`Missing Twitter large-image card for ${project.id}`);
  }

  const image = new URL(project.share.image, "https://ustzyix.github.io");
  if (image.origin !== "https://ustzyix.github.io") errors.push(`Non-local OG image for ${project.id}`);
  const imagePath = path.join(ROOT, project.share.image.replace(/^\//, ""));
  try { await access(imagePath); } catch { errors.push(`Missing OG image asset: ${project.share.image}`); }
}

const redirect = await readFile(path.join(ROOT, "assets/js/og-redirect.js"), "utf8").catch(() => "");
for (const id of ids) {
  if (!redirect.includes(`"${id}"`)) errors.push(`Redirect allowlist is missing project id: ${id}`);
}
if (/https?:\/\/(?!ustzyix\.github\.io)/i.test(redirect)) errors.push("Redirect script must not navigate to external origins.");

if (errors.length) {
  for (const error of errors) console.error(`ERROR: ${error}`);
  process.exitCode = 1;
} else {
  console.log(`OG stub validation passed (${ids.size} project(s), metadata and local images).`);
}
