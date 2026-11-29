#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = process.cwd();
const HERE = path.dirname(fileURLToPath(import.meta.url));

function typeMatches(value, type) {
  if (Array.isArray(type)) return type.some((candidate) => typeMatches(value, candidate));
  if (type === "null") return value === null;
  if (type === "array") return Array.isArray(value);
  if (type === "object") return value !== null && typeof value === "object" && !Array.isArray(value);
  if (type === "integer") return Number.isInteger(value);
  if (type === "number") return typeof value === "number" && Number.isFinite(value);
  return typeof value === type;
}

export function validateSchemaValue(schema, value, location = "$") {
  const visit = (rule, current, currentPath) => {
    const issues = [];
    if (rule.oneOf) {
      const matches = rule.oneOf.filter((candidate) =>
        visit(candidate, current, currentPath).length === 0
      ).length;
      if (matches !== 1) issues.push(currentPath + ": must match exactly one allowed schema variant");
      return issues;
    }
    if (rule.anyOf) {
      const matches = rule.anyOf.some((candidate) =>
        visit(candidate, current, currentPath).length === 0
      );
      if (!matches) issues.push(currentPath + ": must match at least one allowed schema variant");
    }
    if (rule.type && !typeMatches(current, rule.type)) {
      issues.push(currentPath + ": expected " + (Array.isArray(rule.type) ? rule.type.join(" or ") : rule.type));
      return issues;
    }
    if (rule.enum && !rule.enum.includes(current)) issues.push(currentPath + ": value is not in the allowed enum");
    if (Object.hasOwn(rule, "const") && current !== rule.const) issues.push(currentPath + ": value does not match the required constant");
    if (typeof current === "string") {
      if (rule.minLength !== undefined && current.length < rule.minLength) issues.push(currentPath + ": string is shorter than minLength");
      if (rule.maxLength !== undefined && current.length > rule.maxLength) issues.push(currentPath + ": string exceeds maxLength");
      if (rule.pattern && !(new RegExp(rule.pattern).test(current))) issues.push(currentPath + ": string does not match pattern " + rule.pattern);
    }
    if (typeof current === "number" && Number.isFinite(current)) {
      if (rule.minimum !== undefined && current < rule.minimum) issues.push(currentPath + ": number is below minimum");
      if (rule.maximum !== undefined && current > rule.maximum) issues.push(currentPath + ": number exceeds maximum");
    }
    if (Array.isArray(current)) {
      if (rule.minItems !== undefined && current.length < rule.minItems) issues.push(currentPath + ": array has too few items");
      if (rule.maxItems !== undefined && current.length > rule.maxItems) issues.push(currentPath + ": array has too many items");
      if (rule.uniqueItems) {
        const values = current.map((item) => JSON.stringify(item));
        if (new Set(values).size !== values.length) issues.push(currentPath + ": array items must be unique");
      }
      if (rule.items) current.forEach((item, index) => {
        issues.push(...visit(rule.items, item, currentPath + "[" + index + "]"));
      });
    }
    if (current !== null && typeof current === "object" && !Array.isArray(current)) {
      for (const required of rule.required || []) {
        if (!Object.hasOwn(current, required)) issues.push(currentPath + "." + required + ": required property is missing");
      }
      for (const [key, child] of Object.entries(current)) {
        const childRule = rule.properties?.[key];
        if (childRule) {
          issues.push(...visit(childRule, child, currentPath + "." + key));
        } else if (rule.additionalProperties === false) {
          issues.push(currentPath + "." + key + ": additional property is not allowed");
        } else if (rule.additionalProperties && typeof rule.additionalProperties === "object") {
          issues.push(...visit(rule.additionalProperties, child, currentPath + "." + key));
        }
      }
    }
    return issues;
  };
  return visit(schema, value, location);
}

function readManifest(source) {
  const readExport = (name) => {
    const match = source.match(new RegExp("export\\s+const\\s+" + name + "\\s*=\\s*([\\s\\S]*?);"));
    if (!match) throw new Error("data/thumbs.js is missing export " + name + ".");
    try { return JSON.parse(match[1]); } catch {
      throw new Error("data/thumbs.js export " + name + " must contain JSON-compatible data.");
    }
  };
  const version = source.match(/export\s+const\s+MEDIA_MANIFEST_VERSION\s*=\s*["']([a-f0-9]{40})["']/i)?.[1] || "";
  return {
    version,
    thumbsMap: readExport("THUMBS_MAP"),
    manifest: readExport("MEDIA_MANIFEST")
  };
}

function mediaFilename(item) {
  if (typeof item === "string") return item;
  if (!item || typeof item !== "object") return "";
  const file = item.file;
  if (typeof file === "string" && file && !file.includes("/") && !file.includes("\\")) return file;
  return "";
}

export async function validateContentRepository({ root = ROOT, strictManifest = false } = {}) {
  const errors = [];
  const warnings = [];
  const registrySchema = JSON.parse(await readFile(path.join(root, "schemas", "project-registry.schema.json"), "utf8"));
  const detailSchema = JSON.parse(await readFile(path.join(root, "schemas", "gallery-detail.schema.json"), "utf8"));
  const registryPath = path.join(root, "data", "projects.json");
  const registry = JSON.parse(await readFile(registryPath, "utf8"));

  errors.push(...validateSchemaValue(registrySchema, registry, "data/projects.json"));
  if (!Array.isArray(registry.projects)) return { errors, warnings };

  const ids = new Set();
  const mediaReferences = new Map();
  for (const [index, project] of registry.projects.entries()) {
    const at = "data/projects.json.projects[" + index + "]";
    if (!project || typeof project !== "object") continue;
    if (ids.has(project.id)) errors.push(at + ": duplicate project id " + project.id);
    ids.add(project.id);

    if (typeof project.id !== "string" || !/^[a-z0-9-]{1,64}$/.test(project.id)) continue;
    const expectedJs = "data/" + project.id + ".js";
    const expectedJson = "data/" + project.id + ".json";
    if (project.data !== expectedJs) {
      errors.push(at + ".data: expected compatibility entry point " + expectedJs);
      continue;
    }

    let detail;
    try {
      detail = JSON.parse(await readFile(path.join(root, expectedJson), "utf8"));
    } catch {
      errors.push(at + ": missing or invalid detail JSON " + expectedJson);
      continue;
    }
    try {
      await readFile(path.join(root, expectedJs), "utf8");
    } catch {
      errors.push(at + ": missing Runtime compatibility module " + expectedJs);
    }

    errors.push(...validateSchemaValue(detailSchema, detail, expectedJson));
    if (!Array.isArray(detail.photos)) continue;
    const folder = detail.folder;
    const extensions = folder === "videos"
      ? /\.(mp4|webm|mov|m4v)$/i
      : folder === "images"
        ? /\.(jpe?g|png|webp|gif|avif)$/i
        : folder === "audio"
          ? /\.(mp3|m4a|wav|ogg|flac)$/i
          : null;
    const seen = new Set();
    const refs = [];
    for (const [photoIndex, item] of detail.photos.entries()) {
      const file = mediaFilename(item);
      if (!file) continue;
      if (seen.has(file)) errors.push(expectedJson + ".photos[" + photoIndex + "]: duplicate media filename " + file);
      seen.add(file);
      if (!extensions || !extensions.test(file)) {
        errors.push(expectedJson + ".photos[" + photoIndex + "].file: filename extension does not match folder " + String(folder));
      }
      refs.push(file);
    }
    mediaReferences.set(folder, [...(mediaReferences.get(folder) || []), ...refs]);
  }

  let manifestData;
  try {
    manifestData = readManifest(await readFile(path.join(root, "data", "thumbs.js"), "utf8"));
  } catch (error) {
    errors.push(error.message);
    return { errors, warnings };
  }

  if (!manifestData.version) errors.push("data/thumbs.js: MEDIA_MANIFEST_VERSION must be a full 40-character commit SHA");
  if (!manifestData.thumbsMap || typeof manifestData.thumbsMap !== "object" || Array.isArray(manifestData.thumbsMap)) {
    errors.push("data/thumbs.js: THUMBS_MAP must be an object");
  }
  const manifest = manifestData.manifest;
  if (!manifest || typeof manifest !== "object" || Array.isArray(manifest)) {
    errors.push("data/thumbs.js: MEDIA_MANIFEST must be an object");
    return { errors, warnings };
  }

  for (const category of ["images", "videos", "audio"]) {
    const names = manifest[category];
    if (!Array.isArray(names)) {
      errors.push("data/thumbs.js: MEDIA_MANIFEST." + category + " must be an array");
      continue;
    }
    if (names.some((name) => typeof name !== "string" || !name || name.includes("/") || name.includes("\\"))) {
      errors.push("data/thumbs.js: MEDIA_MANIFEST." + category + " contains an invalid filename");
      continue;
    }
    if (new Set(names).size !== names.length) errors.push("data/thumbs.js: duplicate entries in MEDIA_MANIFEST." + category);
    const declared = new Set(names);
    for (const filename of mediaReferences.get(category) || []) {
      if (!declared.has(filename)) {
        const message = "data/thumbs.js: " + category + " is missing project reference " + filename;
        (strictManifest ? errors : warnings).push(message);
      }
    }
  }

  return { errors, warnings };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const strictManifest = process.argv.includes("--strict-manifest");
  try {
    const result = await validateContentRepository({ strictManifest });
    console.log("Content contract validation: " + result.errors.length + " error(s), " + result.warnings.length + " warning(s).");
    for (const warning of result.warnings) console.warn("WARN: " + warning);
    for (const error of result.errors) console.error("ERROR: " + error);
    if (result.errors.length) process.exitCode = 1;
  } catch (error) {
    console.error("Content contract validation failed: " + error.message);
    process.exitCode = 1;
  }
}
