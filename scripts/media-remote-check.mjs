import { normalizeMediaBaseUrl } from "../assets/js/media-source.mjs";

const CONTENT_TYPES = Object.freeze({
  ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png",
  ".webp": "image/webp", ".gif": "image/gif", ".avif": "image/avif",
  ".mp4": "video/mp4", ".webm": "video/webm", ".mov": "video/quicktime",
  ".m4v": "video/x-m4v", ".mp3": "audio/mpeg", ".m4a": "audio/mp4",
  ".wav": "audio/wav", ".ogg": "audio/ogg", ".flac": "audio/flac"
});

function objectUrl(base, objectPath) {
  if (typeof objectPath !== "string" || !objectPath ||
      objectPath.startsWith("/") ||
      objectPath.split("/").some((part) => !part || part === "." || part === "..")) {
    throw new TypeError("Remote media object path must be a safe relative path.");
  }
  const encoded = objectPath.split("/").map(encodeURIComponent).join("/");
  return new URL(encoded, base);
}

export async function verifyRemoteMedia(
  baseUrl,
  objects,
  { fetcher = fetch, concurrency = 6, timeoutMs = 10000 } = {}
) {
  const normalized = normalizeMediaBaseUrl(baseUrl);
  const base = new URL(normalized);
  if (base.protocol !== "https:") {
    throw new TypeError("Remote media verification requires an HTTPS origin.");
  }
  if (!Array.isArray(objects)) {
    throw new TypeError("Remote media objects must be an array.");
  }
  if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 16) {
    throw new RangeError("Remote verification concurrency must be between 1 and 16.");
  }

  const failures = [];
  let nextIndex = 0;

  async function worker() {
    while (nextIndex < objects.length) {
      const index = nextIndex++;
      const item = objects[index];
      try {
        if (!item || typeof item.path !== "string" || typeof item.contentType !== "string") {
          throw new TypeError("Each remote media item requires path and contentType strings.");
        }
        const url = objectUrl(base, item.path);
        if (url.origin !== base.origin) {
          throw new Error("Remote media URL escaped the configured origin.");
        }
        const response = await fetcher(url, {
          method: "HEAD",
          redirect: "error",
          signal: AbortSignal.timeout(timeoutMs)
        });
        if (response.status !== 200) {
          throw new Error("expected HTTP 200, received " + response.status);
        }

        const actualType = (response.headers.get("content-type") || "")
          .split(";")[0].trim().toLowerCase();
        if (actualType !== item.contentType.toLowerCase()) {
          throw new Error("expected Content-Type " + item.contentType + ", received " + (actualType || "missing"));
        }

        const cacheControl = response.headers.get("cache-control") || "";
        if (!/\bimmutable\b/i.test(cacheControl)) {
          throw new Error("Cache-Control is missing immutable");
        }
      } catch (error) {
        failures.push(item?.path + ": " + (error?.message || String(error)));
      }
    }
  }

  await Promise.all(Array.from(
    { length: Math.min(concurrency, objects.length) },
    () => worker()
  ));

  if (failures.length) {
    throw new Error("Remote media verification failed for " + failures.length +
      " of " + objects.length + " object(s):\n" + failures.map((failure) => "- " + failure).join("\n"));
  }
  return objects.length;
}

export function expectedRemoteMediaObjects({ images = [], videos = [], audio = [] } = {}) {
  const objects = [];
  const add = (folder, names, includePreview = false) => {
    for (const name of names) {
      const extension = name.slice(name.lastIndexOf(".")).toLowerCase();
      const contentType = CONTENT_TYPES[extension];
      if (!contentType) throw new TypeError("Unsupported media extension: " + name);
      objects.push({ path: folder + "/" + name, contentType });
      if (includePreview) {
        const stem = name.slice(0, name.lastIndexOf("."));
        objects.push({
          path: folder + "/preview/" + stem + ".preview.mp4",
          contentType: "video/mp4"
        });
      }
    }
  };
  add("images", images);
  add("videos", videos, true);
  add("audio", audio);
  return objects;
}
