/* Deferred media loading, video observation/posters, and async image decode cache.
   EXIF parsing is intentionally omitted; data-authored metadata remains supported.
*/
import { state, stage } from "./state.js";

/* ---------- Video Poster Cache ---------- */

const POSTER_CACHE_LIMIT = 48;

export const vidPosterCache = new Map();

export function cacheVideoPoster(key, url) {
  if (!key || !url) return "";

  if (vidPosterCache.has(key)) {
    vidPosterCache.delete(key);
  }

  vidPosterCache.set(key, url);

  while (vidPosterCache.size > POSTER_CACHE_LIMIT) {
    const oldest = vidPosterCache.keys().next().value;
    vidPosterCache.delete(oldest);
  }

  return url;
}

export function getVideoPoster(key) {
  if (!key || !vidPosterCache.has(key)) {
    return "";
  }

  const value = vidPosterCache.get(key);

  // Move recently used item to the newest position.
  vidPosterCache.delete(key);
  vidPosterCache.set(key, value);

  return value;
}

/* ---------- Auto First-Frame Video Poster Cache ---------- */

const posterCanvas = document.createElement("canvas");
const posterCtx = posterCanvas.getContext("2d", {
  alpha: false
});

export function captureVideoPoster(videoEl, key) {
  const cached = getVideoPoster(key);

  if (cached) return cached;

  if (
    !videoEl ||
    !key ||
    !videoEl.videoWidth ||
    !videoEl.videoHeight
  ) {
    return "";
  }

  try {
    const w = 160;

    const h = Math.max(
      1,
      Math.round(
        w * (videoEl.videoHeight / videoEl.videoWidth)
      )
    );

    posterCanvas.width = w;
    posterCanvas.height = h;

    posterCtx.drawImage(
      videoEl,
      0,
      0,
      w,
      h
    );

    const url = posterCanvas.toDataURL(
      "image/jpeg",
      0.72
    );

    if (url && url.length > 64) {
      return cacheVideoPoster(key, url);
    }
  } catch (_) {
    // Cross-origin media may prevent canvas extraction.
  }

  return "";
}

/* ---------- Viewport Observer: Play Visible Videos ---------- */

export const visibleVideos = new Set();

/**
 * Load video source only once.
 * Failed previews are not loaded again automatically.
 */
export function ensureVideoSource(videoEl) {
  if (
    !videoEl ||
    !videoEl.isConnected ||
    videoEl.dataset.failed === "true" ||
    videoEl.getAttribute("src") ||
    !videoEl.dataset.src
  ) {
    return;
  }

  videoEl.src = videoEl.dataset.src;
  videoEl.load();
}

/**
 * Safely resume a preview video.
 */
function playPreview(videoEl) {
  if (
    !videoEl ||
    !videoEl.isConnected ||
    videoEl.dataset.failed === "true" ||
    !visibleVideos.has(videoEl) ||
    !videoEl.paused
  ) {
    return;
  }

  ensureVideoSource(videoEl);

  if (videoEl.dataset.failed === "true") return;

  const playPromise = videoEl.play();

  if (
    playPromise &&
    typeof playPromise.catch === "function"
  ) {
    playPromise.catch((err) => {
      // Ignore interruptions caused by pause, source changes,
      // or DOM removal.
      if (err?.name !== "AbortError") {
        console.warn(
          "Video preview playback failed:",
          err
        );
      }
    });
  }
}

/**
 * Observe video visibility inside the gallery stage.
 */
export const vidObs = new IntersectionObserver(
  (entries) => {
    entries.forEach((entry) => {
      const videoEl = entry.target;

      // IntersectionObserver may deliver queued entries after suspension or disposal.
      const viewEl = videoEl.closest(".proj-view");
      if (!videoEl.isConnected || viewEl?.hidden) {
        visibleVideos.delete(videoEl);
        videoEl.pause();
        return;
      }

      if (entry.isIntersecting) {
        visibleVideos.add(videoEl);

        if (videoEl.dataset.failed === "true") {
          return;
        }

        ensureVideoSource(videoEl);
        playPreview(videoEl);
      } else {
        visibleVideos.delete(videoEl);
        videoEl.pause();
      }
    });
  },
  {
    root: stage,
    threshold: 0.15
  }
);

/**
 * Synchronize gallery preview videos.
 *
 * pauseAll = true:
 *   Pause every gallery preview (Lightbox opened).
 *
 * pauseAll = false:
 *   Resume only videos currently marked visible.
 */
export function syncCardVideos(pauseAll = false) {
  state.cards.forEach((card) => {
    const videoEl = card.querySelector("video");

    if (!videoEl) return;

    if (pauseAll) {
      videoEl.pause();
      return;
    }

    if (
      visibleVideos.has(videoEl) &&
      videoEl.dataset.failed !== "true"
    ) {
      playPreview(videoEl);
    }
  });
}

/* ---------- Async Image Decode Cache (LRU) ---------- */

const DECODE_CACHE_LIMIT = 4;
const decoded = new Map();

function touchDecoded(src, record) {
  decoded.delete(src);
  decoded.set(src, record);
}

export function predecode(src) {
  if (typeof src !== "string" || !src) {
    return Promise.resolve(false);
  }

  let record = decoded.get(src);

  if (record) {
    // Map insertion order is the LRU ordering: newest access is last.
    touchDecoded(src, record);
    return record.promise;
  }

  const image = new Image();
  image.decoding = "async";

  let created;
  const promise = new Promise((resolve) => {
    if (typeof image.decode === "function") {
      image.src = src;
      image.decode()
        .then(() => resolve(image.naturalWidth > 0))
        .catch(() => resolve(false));
      return;
    }

    // Register handlers before assigning src to avoid missing a fast load.
    image.onload = () => resolve(image.naturalWidth > 0);
    image.onerror = () => resolve(false);
    image.src = src;
  })
    .then((ok) => {
      image.onload = null;
      image.onerror = null;

      // Failed decodes are not cached; a later selection can retry.
      if (!ok && decoded.get(src) === created) {
        decoded.delete(src);
      }

      return ok;
    })
    .catch(() => {
      if (decoded.get(src) === created) {
        decoded.delete(src);
      }
      return false;
    });

  created = { image, promise };
  decoded.set(src, created);

  while (decoded.size > DECODE_CACHE_LIMIT) {
    const leastRecentlyUsed = decoded.keys().next().value;
    decoded.delete(leastRecentlyUsed);
  }

  return promise;
}
