const FORBIDDEN_KEYS = new Set(["__proto__", "prototype", "constructor"]);

function fail(message) {
  throw new TypeError(message);
}

export function parseDataModule(source) {
  if (typeof source !== "string" || source.length > 512 * 1024) fail("Invalid data module.");
  const trimmed = source.trim();
  if (trimmed.startsWith("{")) {
    let value;
    try { value = JSON.parse(trimmed); } catch { fail("Invalid JSON content."); }
    const inspect = (item, depth = 0) => {
      if (depth > 20) fail("Data nesting is too deep.");
      if (!item || typeof item !== "object") return;
      for (const [key, child] of Object.entries(item)) {
        if (FORBIDDEN_KEYS.has(key)) fail("Unsafe object key.");
        inspect(child, depth + 1);
      }
    };
    if (!value || typeof value !== "object" || Array.isArray(value)) fail("JSON content must be an object.");
    inspect(value);
    return { mode: Array.isArray(value.projects) ? "gallery" : "default", value };
  }
  let index = 0;
  const length = source.length;
  const skip = () => {
    while (index < length) {
      if (/\s/.test(source[index])) { index += 1; continue; }
      if (source.startsWith("//", index)) {
        index = source.indexOf("\n", index);
        if (index < 0) index = length;
        continue;
      }
      if (source.startsWith("/*", index)) {
        const end = source.indexOf("*/", index + 2);
        if (end < 0) fail("Unterminated comment in data module.");
        index = end + 2;
        continue;
      }
      break;
    }
  };
  const take = (value) => {
    skip();
    if (!source.startsWith(value, index)) fail("Unexpected data module syntax.");
    index += value.length;
  };
  const readString = () => {
    const quote = source[index++];
    let output = "";
    while (index < length) {
      const char = source[index++];
      if (char === quote) return output;
      if (char === "\\") {
        if (index >= length) fail("Invalid string escape.");
        const escaped = source[index++];
        const map = { n: "\n", r: "\r", t: "\t", b: "\b", f: "\f", "\\": "\\", "/": "/", '"': '"', "'": "'" };
        if (escaped === "u") {
          const hex = source.slice(index, index + 4);
          if (!/^[0-9a-f]{4}$/i.test(hex)) fail("Invalid Unicode escape.");
          output += String.fromCharCode(parseInt(hex, 16));
          index += 4;
        } else if (escaped === "x") {
          const hex = source.slice(index, index + 2);
          if (!/^[0-9a-f]{2}$/i.test(hex)) fail("Invalid hexadecimal escape.");
          output += String.fromCharCode(parseInt(hex, 16));
          index += 2;
        } else {
          output += Object.hasOwn(map, escaped) ? map[escaped] : escaped;
        }
      } else {
        output += char;
      }
    }
    fail("Unterminated string in data module.");
  };
  const readIdentifier = () => {
    const match = /^[A-Za-z_$][A-Za-z0-9_$]*/.exec(source.slice(index));
    if (!match) fail("Expected an identifier.");
    index += match[0].length;
    return match[0];
  };
  const parseValue = (depth = 0) => {
    if (depth > 20) fail("Data nesting is too deep.");
    skip();
    const char = source[index];
    if (char === "{") {
      index += 1;
      const object = {};
      skip();
      while (source[index] !== "}") {
        skip();
        const key = charAtKey();
        if (FORBIDDEN_KEYS.has(key)) fail("Unsafe object key.");
        take(":");
        if (Object.hasOwn(object, key)) fail("Duplicate object key.");
        object[key] = parseValue(depth + 1);
        skip();
        if (source[index] === ",") { index += 1; skip(); continue; }
        if (source[index] !== "}") fail("Expected a comma or closing brace.");
      }
      index += 1;
      return object;
    }
    if (char === "[") {
      index += 1;
      const array = [];
      skip();
      while (source[index] !== "]") {
        array.push(parseValue(depth + 1));
        skip();
        if (source[index] === ",") { index += 1; skip(); continue; }
        if (source[index] !== "]") fail("Expected a comma or closing bracket.");
      }
      index += 1;
      return array;
    }
    if (char === '"' || char === "'") return readString();
    if (char === "-" || /[0-9]/.test(char || "")) {
      const match = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/.exec(source.slice(index));
      if (!match) fail("Invalid number.");
      index += match[0].length;
      const number = Number(match[0]);
      if (!Number.isFinite(number)) fail("Non-finite numbers are not supported.");
      return number;
    }
    const identifier = readIdentifier();
    if (identifier === "true") return true;
    if (identifier === "false") return false;
    if (identifier === "null") return null;
    fail("Only JSON-compatible data values are allowed.");
  };
  const charAtKey = () => {
    skip();
    if (source[index] === '"' || source[index] === "'") return readString();
    return readIdentifier();
  };

  skip();
  let mode;
  if (source.startsWith("export default", index)) {
    take("export default");
    mode = "default";
  } else if (source.startsWith("export const GALLERY", index)) {
    take("export const GALLERY");
    take("=");
    mode = "gallery";
  } else {
    fail("Unsupported data module export.");
  }
  const value = parseValue();
  skip();
  if (source[index] === ";") index += 1;
  skip();
  if (index !== length || !value || typeof value !== "object" || Array.isArray(value)) {
    fail("Unexpected content after data module.");
  }
  return { mode, value };
}

export function serializeDataModule(value, mode = "default") {
  if (!value || typeof value !== "object" || Array.isArray(value)) fail("Data module must contain an object.");
  const prefix = mode === "gallery" ? "export const GALLERY = " : "export default ";
  if (mode !== "gallery" && mode !== "default") fail("Unsupported data module type.");
  return "/* Managed by Content Studio. Edit through the authenticated dashboard. */\n" +
    prefix + JSON.stringify(value, null, 2) + ";\n";
}

function validatePlainData(value, depth = 0) {
  if (depth > 8) fail("Content data is nested too deeply.");
  if (value === null || typeof value === "boolean") return value;
  if (typeof value === "string") {
    if (value.length > 1000) fail("A content field is too long.");
    return value;
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) fail("Invalid numeric content value.");
    return value;
  }
  if (Array.isArray(value)) {
    if (value.length > 200) fail("A content list contains too many entries.");
    return value.map((item) => validatePlainData(item, depth + 1));
  }
  if (value && typeof value === "object") {
    const output = {};
    for (const [key, item] of Object.entries(value)) {
      if (FORBIDDEN_KEYS.has(key) || key.length > 80) fail("Invalid content field name.");
      output[key] = validatePlainData(item, depth + 1);
    }
    return output;
  }
  fail("Unsupported content value.");
}

export function applyContentUpdate(registry, detail, payload, expectedProjectId) {
  if (!payload || typeof payload !== "object" || payload.projectId !== expectedProjectId) fail("Invalid project update.");
  const projectIndex = registry.projects.findIndex((entry) => entry.id === expectedProjectId);
  if (projectIndex < 0) fail("Project is not registered for editing.");
  const currentProject = registry.projects[projectIndex];
  if (currentProject.data !== "data/" + expectedProjectId + ".js") fail("Project data path is not permitted.");
  const title = String(payload.title ?? "").trim();
  const sub = String(payload.sub ?? "").trim();
  const year = String(payload.year ?? "").trim();
  if (!title || title.length > 160 || sub.length > 160 || year.length > 80) fail("Project title, subtitle, or year is invalid.");
  if (!Array.isArray(payload.photos) || payload.photos.length > 100) fail("Project media list is invalid.");
  const photos = validatePlainData(payload.photos);
  const isVideo = detail.folder === "videos";
  for (const item of photos) {
    if (!item || typeof item !== "object" || Array.isArray(item)) fail("Each media entry must be an object.");
    const file = item.file;
    if (typeof file !== "string" || file.length > 180 || file.includes("/") || file.includes("\\") || file.includes("..")) {
      fail("Media filenames must be simple filenames without paths.");
    }
    const allowed = isVideo ? /\.(mp4|webm|mov|m4v)$/i : /\.(jpe?g|png|webp|gif|avif)$/i;
    if (!allowed.test(file)) fail("A media filename does not match this project's media type.");
    if (typeof item.title !== "string" || !item.title.trim() || item.title.length > 200) fail("Each media entry needs a title of at most 200 characters.");
    if (item.sub !== undefined && (typeof item.sub !== "string" || item.sub.length > 240)) fail("Media subtitle is invalid.");
    if (isVideo) {
      if (item.ratio !== undefined && (typeof item.ratio !== "number" || !Number.isFinite(item.ratio) || item.ratio <= 0 || item.ratio > 4)) {
        fail("Video ratio must be a number greater than 0 and no greater than 4.");
      }
      if (item.app !== undefined && (typeof item.app !== "string" || item.app.length > 200)) fail("Video app metadata is invalid.");
      if (item.preview !== undefined && (
        typeof item.preview !== "string" || item.preview.length > 240 ||
        item.preview.startsWith("/") || item.preview.includes("..") || item.preview.includes("\\\\")
      )) fail("Video preview path is invalid.");
    } else if (item.exif !== undefined) {
      if (!item.exif || typeof item.exif !== "object" || Array.isArray(item.exif)) fail("Image EXIF metadata must be an object.");
      for (const [key, value] of Object.entries(item.exif)) {
        if (!["camera", "captured", "aperture", "shutter", "focal", "iso", "app", "resolution"].includes(key)) {
          fail("Unsupported image EXIF field: " + key);
        }
        if (typeof value !== "string" || value.length > 200) fail("Image EXIF metadata is invalid.");
      }
    }
  }
  const nextRegistry = structuredClone(registry);
  nextRegistry.projects[projectIndex] = { ...currentProject, title, sub, year };
  const nextDetail = { ...detail, photos };
  return { registry: nextRegistry, detail: nextDetail };
}

export function validateProjectId(value) {
  return typeof value === "string" && /^[a-z0-9-]{1,64}$/.test(value);
}


export async function validateNewMediaReferences(existingPhotos, photos, folder, bucket) {
  if (!bucket || typeof bucket.head !== "function") fail("R2 media storage is unavailable.");
  if (folder !== "images" && folder !== "videos") fail("Unsupported project media folder.");
  if (!Array.isArray(photos)) fail("Project media list is invalid.");
  const existing = new Set(
    (Array.isArray(existingPhotos) ? existingPhotos : [])
      .map((item) => typeof item === "string" ? item : item?.file)
      .filter((file) => typeof file === "string")
  );
  const extension = folder === "videos"
    ? /\.(mp4|webm|mov|m4v)$/i
    : /\.(jpe?g|png|webp|gif|avif)$/i;
  for (const item of photos) {
    const file = item && typeof item === "object" ? item.file : "";
    if (
      typeof file !== "string" ||
      !file ||
      file.length > 180 ||
      file.includes("/") ||
      file.includes("\\") ||
      file.includes("..") ||
      !extension.test(file)
    ) fail("A new media reference has an invalid filename.");
    if (existing.has(file)) continue;
    const object = await bucket.head(folder + "/" + file);
    if (!object) fail("R2 media object not found: " + file);
  }
  return true;
}
