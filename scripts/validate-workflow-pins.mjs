#!/usr/bin/env node
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

const workflowDir = new URL("../.github/workflows/", import.meta.url);
const entries = await readdir(workflowDir);
const workflowFiles = entries.filter((name) => name.endsWith(".yml") || name.endsWith(".yaml"));
const errors = [];
let checkedActions = 0;

for (const name of workflowFiles) {
  const content = await readFile(new URL(name, workflowDir), "utf8");
  const lines = content.split(/\r?\n/);

  for (let index = 0; index < lines.length; index += 1) {
    const match = lines[index].match(/^\s*uses:\s*([^\s#]+)/);
    if (!match) continue;

    const action = match[1];
    if (action.startsWith("./")) continue;

    checkedActions += 1;
    const separator = action.lastIndexOf("@");
    const ref = separator >= 0 ? action.slice(separator + 1) : "";
    if (!/^[a-f0-9]{40}$/i.test(ref)) {
      errors.push(`${name}:${index + 1} must pin ${action} to a full 40-character commit SHA.`);
    }
  }
}

const thumbnailWorkflow = await readFile(new URL("make-thumbs.yml", workflowDir), "utf8");
if (!/pip install[^\n]*--only-binary=:all:[^\n]*Pillow==\d+\.\d+\.\d+/.test(thumbnailWorkflow)) {
  errors.push("make-thumbs.yml must install Pillow with an exact version and --only-binary=:all:.");
}

if (errors.length) {
  console.error(`Workflow dependency validation: ${errors.length} error(s).`);
  for (const error of errors) console.error("ERROR: " + error);
  process.exitCode = 1;
} else {
  console.log(`Workflow dependency validation: passed (${workflowFiles.length} workflow file(s), ${checkedActions} pinned action(s)).`);
}
