#!/usr/bin/env node
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { GALLERY } from "../data/projects.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SITE_ORIGIN = "https://ustzyix.github.io";
const checkOnly = process.argv.includes("--check");

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[char]);
}

function validateProject(project) {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(project.id)) {
    throw new Error(`Invalid project id: ${project.id}`);
  }
  if (!project.title || !project.share?.description || !project.share?.image || !project.share?.imageSource || !project.share?.imageAlt) {
    throw new Error(`Project ${project.id} is missing required share metadata.`);
  }
  if (!project.share.image.startsWith("/") || project.share.image.startsWith("//") || !project.share.image.startsWith("/og/") || !project.share.image.endsWith(".jpg")) {
    throw new Error(`Project ${project.id} share.image must be a root-relative local path.`);
  }
}

export function renderStub(project) {
  validateProject(project);
  const url = `${SITE_ORIGIN}/p/${project.id}/`;
  const image = new URL(project.share.image, SITE_ORIGIN).href;
  const title = `${project.title} — ustzyix`;
  const description = project.share.description;
  const e = escapeHtml;

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' https:; base-uri 'self'; object-src 'none';"/>
<meta name="robots" content="index,follow"/>
<meta name="description" content="${e(description)}"/>
<link rel="canonical" href="${e(url)}"/>
<meta property="og:type" content="website"/>
<meta property="og:site_name" content="ustzyix"/>
<meta property="og:title" content="${e(title)}"/>
<meta property="og:description" content="${e(description)}"/>
<meta property="og:url" content="${e(url)}"/>
<meta property="og:image" content="${e(image)}"/>
<meta property="og:image:alt" content="${e(project.share.imageAlt)}"/>
<meta property="og:image:type" content="image/jpeg"/>\n<meta property="og:image:width" content="1200"/>\n<meta property="og:image:height" content="630"/>
<meta name="twitter:card" content="summary_large_image"/>
<meta name="twitter:title" content="${e(title)}"/>
<meta name="twitter:description" content="${e(description)}"/>
<meta name="twitter:image" content="${e(image)}"/>
<title>${e(title)}</title>
<script defer src="../../assets/js/og-redirect.js" data-project-id="${e(project.id)}"></script>
</head>
<body>
<main>
<h1>${e(title)}</h1>
<p>${e(description)}</p>
<p><a href="/#${e(project.id)}">Open ${e(project.title)} in ustzyix</a></p>
</main>
</body>
</html>
`;
}

async function main() {
  const projects = GALLERY.projects || [];
  if (!projects.length) throw new Error("GALLERY.projects must contain at least one project.");
  const ids = new Set();
  for (const project of projects) {
    validateProject(project);
    if (ids.has(project.id)) throw new Error(`Duplicate project id: ${project.id}`);
    ids.add(project.id);
  }

  for (const project of projects) {
    const output = path.join(ROOT, "p", project.id, "index.html");
    const expected = renderStub(project);
    if (checkOnly) {
      const actual = await readFile(output, "utf8").catch(() => "");
      if (actual !== expected) throw new Error(`Generated OG stub is stale or missing: p/${project.id}/index.html`);
      console.log(`OG stub is current: p/${project.id}/index.html`);
    } else {
      await mkdir(path.dirname(output), { recursive: true });
      await writeFile(output, expected, "utf8");
      console.log(`Generated p/${project.id}/index.html`);
    }
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
