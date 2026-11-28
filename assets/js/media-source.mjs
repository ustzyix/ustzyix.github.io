/* Pure media URL and video pipeline contract; safe to exercise in Node tests. */
export const VIDEO_FORMATS = Object.freeze([".mp4", ".webm", ".mov", ".m4v"]);

export function isPipelineVideo(file) {
  return typeof file === "string" &&
    VIDEO_FORMATS.includes(file.slice(file.lastIndexOf(".")).toLowerCase());
}

export function normalizeMediaBaseUrl(value = "") {
  if (typeof value !== "string" || !value.trim()) return "";
  let url;
  try {
    url = new URL(value.trim());
  } catch {
    throw new TypeError("MEDIA_STORAGE_BASE_URL must be a valid absolute URL.");
  }
  const localHttp = url.protocol === "http:" &&
    (url.hostname === "localhost" || url.hostname === "127.0.0.1");
  if (url.protocol !== "https:" && !localHttp) {
    throw new TypeError("Media storage URL must use HTTPS (except localhost development).");
  }
  if (url.username || url.password || url.search || url.hash) {
    throw new TypeError("Media storage URL cannot contain credentials, query, or fragment.");
  }
  url.pathname = url.pathname.replace(/\/+$/, "") + "/";
  return url.href;
}

function encodePath(path) {
  return String(path).split("/").map((part) => {
    try { return encodeURIComponent(decodeURIComponent(part)); }
    catch { return encodeURIComponent(part); }
  }).join("/");
}

export function resolveMediaSource(value, folder = "", baseUrl = "") {
  if (typeof value !== "string" || !value.trim()) return "";
  const raw = value.trim();
  if (/^(https?:|data:|blob:)/i.test(raw) || raw.startsWith("/") ||
      raw.startsWith("./") || raw.startsWith("../")) return raw;
  const path = [folder.replace(/^\/+|\/+$/g, ""), raw.replace(/^\/+/, "")]
    .filter(Boolean).join("/");
  const base = normalizeMediaBaseUrl(baseUrl);
  return base ? new URL(encodePath(path), base).href : "./" + encodePath(path);
}

export function resolveVideoPreview(file, folder = "videos", baseUrl = "") {
  if (!isPipelineVideo(file)) return "";
  const stem = file.slice(0, file.lastIndexOf("."));
  return resolveMediaSource("preview/" + stem + ".preview.mp4", folder, baseUrl);
}
