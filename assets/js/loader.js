/* Project media normalization, detail loading, folder discovery, and view lifecycle. */
import { GALLERY as G } from "../../data/projects.js";
import { MEDIA_MANIFEST_VERSION, mediaManifestReady } from "./media-manifest.mjs";

import {
  $, state, body, stage, canvas,
  viewCache, MAX_CACHED_VIEWS,
  cleanDir, isDirectUrl, encodePath, safeDecode,
  VID_OK, MEDIA_OK, capOf, pad, scheduleIdle
} from "./state.js";

import {
  vidObs,
  visibleVideos
} from "./media.js";
import { discoverFiles } from "./manifest.js";
import { MEDIA_STORAGE_BASE_URL } from "../../data/media-storage.js";
import { appendCacheVersion, isExternalMediaUrl, resolveExplicitMediaSource, resolveMediaSource, resolveVideoPreview } from "./media-source.mjs";
import { createModuleLoader } from "./module-loader.mjs";
export { discoverFiles };
import {
  registerViewLifecycle,
  suspendView,
  resumeView,
  destroyView
} from "./view-lifecycle.js";

import {
  updateCount, layout, scheduleLayout,
  mountInteractive, mountPlaylist, addCard
} from "./renderers.js";

let THUMBS_MAP = {};

const PROJECTS = G.projects || [];

const manifestReady = mediaManifestReady.then((manifest) => {
  THUMBS_MAP = manifest.THUMBS_MAP || {};
  return manifest;
});

/* ---------- Thumbnail Directory & Extension Resolvers ---------- */

export function resolveThumbDir(proj, fDir) {
  const raw =
    proj.thumbFolder !== undefined
      ? proj.thumbFolder
      : proj.thumbs !== undefined
      ? proj.thumbs
      : G.thumbFolder !== undefined
      ? G.thumbFolder
      : G.thumbs;

  if (raw === false || raw === null || raw === "") {
    return "";
  }

  if (raw === true) {
    return `${fDir}/thumbs`;
  }

  return cleanDir(raw);
}

export function resolveThumbExts(proj) {
  const raw =
    proj.thumbExt !== undefined
      ? proj.thumbExt
      : G.thumbExt;

  if (!raw) return [];

  return (Array.isArray(raw) ? raw : [raw])
    .map((e) =>
      String(e).replace(/^\.+/, "").toLowerCase()
    )
    .filter(Boolean);
}

export function buildThumbCandidates(
  file,
  fDir,
  tDir,
  thumbExts,
  explicitThumb,
  isVid,
  allowVidThumb
) {
  const list = [];

  const push = (u) => {
    if (u && !list.includes(u)) {
      list.push(u);
    }
  };

  if (explicitThumb) {
    if (isDirectUrl(explicitThumb)) {
      push(explicitThumb);
    } else if (
      String(explicitThumb).includes("/")
    ) {
      push(
        `./${encodePath(
          String(explicitThumb).replace(/^\.?\//, "")
        )}`
      );
    } else {
      push(
        `./${encodePath(tDir || fDir)}/${encodePath(explicitThumb)}`
      );
    }
  }

  if (tDir) {
    const base = file.replace(/\.[^/.]+$/, "");
    const dirEnc = encodePath(tDir);

    if (!isVid) {
      if (thumbExts && thumbExts.length) {
        thumbExts.forEach((te) => {
          push(
            `./${dirEnc}/${encodePath(`${base}.${te}`)}`
          );
        });
      }

      push(
        `./${dirEnc}/${encodePath(file)}`
      );
    } else if (
      allowVidThumb ||
      (thumbExts && thumbExts.length)
    ) {
      const vExts =
        thumbExts && thumbExts.length
          ? thumbExts
          : ["webp", "jpg"];

      vExts.forEach((te) => {
        push(
          `./${dirEnc}/${encodePath(`${base}.${te}`)}`
        );
      });
    }
  }

  return list;
}

/* ---------- Normalize Media Entry ---------- */

export function toEntry(
  p,
  i,
  folder,
  tfolder,
  thumbExts,
  allowVidThumb
) {
  if (typeof p === "string") {
    p = { file: p };
  }

  const fDir = cleanDir(folder || "images");

  const tDir = tfolder === true
    ? `${fDir}/thumbs`
    : cleanDir(tfolder || "");

  const rawRef =
    p.file ||
    String(p.src || "").split("?")[0].split("/").pop();

  const file = safeDecode(rawRef);

  const isVid =
    p.type === "video" ||
    VID_OK.test(file) ||
    VID_OK.test(p.src || "");

  const declaredRatio = Number(p.ratio);

  const ratio =
    Number.isFinite(declaredRatio) &&
    declaredRatio > 0
      ? declaredRatio
      : 0;

  // Original source remains the canonical source.
  const src = p.src
    ? (
        isExternalMediaUrl(p.src)
          ? p.src
          : appendCacheVersion(
              resolveExplicitMediaSource(p.src, fDir, MEDIA_STORAGE_BASE_URL),
              MEDIA_MANIFEST_VERSION
            )
      )
    : appendCacheVersion(
        resolveMediaSource(file, fDir, MEDIA_STORAGE_BASE_URL),
        MEDIA_MANIFEST_VERSION
      );

  // Preview may be explicitly declared in project data.
  // MP4 files use the GitHub Actions naming convention.
  const rawPreview =
    p.previewSrc ||
    p.preview ||
    "";

  let previewSrc = "";

  if (isVid) {
    if (rawPreview) {
      const resolvedPreview = resolveMediaSource(
        rawPreview,
        fDir,
        MEDIA_STORAGE_BASE_URL
      );
      previewSrc = isExternalMediaUrl(rawPreview)
        ? resolvedPreview
        : appendCacheVersion(resolvedPreview, MEDIA_MANIFEST_VERSION);
    } else if (resolveVideoPreview(file, fDir, MEDIA_STORAGE_BASE_URL)) {
      previewSrc = appendCacheVersion(
        resolveVideoPreview(file, fDir, MEDIA_STORAGE_BASE_URL),
        MEDIA_MANIFEST_VERSION
      );
    } else {
      previewSrc = src;
    }
  }

  const manifestThumb =
    THUMBS_MAP?.[file] || "";

  // Generated video Poster convention:
  // videos/posters/<original-name>.webp
  const generatedVideoPoster =
    isVid && /\.(mp4|webm|mov|m4v)$/i.test(file)
      ? `${fDir}/posters/${file.replace(/\.[^/.]+$/, "")}.webp`
      : "";

  const explicitThumb =
    p.poster ||
    p.thumb ||
    manifestThumb ||
    generatedVideoPoster;

  const thumbCandidates = buildThumbCandidates(
    file,
    fDir,
    tDir,
    thumbExts,
    explicitThumb,
    isVid,
    allowVidThumb
  ).map((url) =>
    isExternalMediaUrl(url)
      ? url
      : appendCacheVersion(url, MEDIA_MANIFEST_VERSION)
  );

  const thumb =
    thumbCandidates[0] ||
    (isVid ? "" : src);

  return {
    file,

    // Original media source.
    src,
    originalSrc: src,

    // Gallery preview source.
    previewSrc,

    thumb,
    resolvedThumb: thumb,
    thumbCandidates,

    isVid,
    ratio,

    poster: isVid
      ? thumb
      : p.poster || "",

    caption: p.title || capOf(file),
    sub: p.sub || `Archive · ${pad(i + 1)}`,
    app: p.app || "",
    exif: p.exif || null,
    auto: !!p.auto
  };
}

/* ---------- Concurrent Loader & Prefetcher for data/*.js Modules ---------- */

export const projectStore = new Map();

const loadProjectModule = createModuleLoader(
  (modulePath) => import(modulePath)
);

export async function fetchProjectDetail(proj) {
  const storeKey = proj.id || proj.data;

  if (!proj.data || projectStore.has(storeKey)) {
    return {
      ok: true,
      proj: {
        ...proj,
        ...(projectStore.get(storeKey) || {})
      }
    };
  }

  const modulePath =
    "../../" + proj.data.replace(/^\.?\//, "");

  try {
    const detail = await loadProjectModule(modulePath);

    // Store by project key after awaiting the shared module promise.
    // This also supports multiple project entries that reference one data file.
    projectStore.set(storeKey, detail);

    return {
      ok: true,
      proj: {
        ...proj,
        ...detail
      }
    };
  } catch {
    return {
      ok: false,
      proj: {
        ...proj,
        ...(projectStore.get(storeKey) || {})
      }
    };
  }
}

export async function prefetchProjects() {
  const pending = PROJECTS.filter((proj) => {
    const storeKey = proj.id || proj.data;
    return proj.data && !projectStore.has(storeKey);
  });

  // Limit speculative work while allowing several independent imports at once.
  const concurrency = Math.min(3, pending.length);
  let nextIndex = 0;

  const workers = Array.from({ length: concurrency }, async () => {
    while (nextIndex < pending.length) {
      const index = nextIndex++;
      await fetchProjectDetail(pending[index]);
    }
  });

  await Promise.all(workers);
}

/* ---------- Keep-Alive View Cache & Project Switcher ---------- */

export function suspendCurrentView() {
  const viewEl = state.activeViewEl;
  if (!viewEl) return;

  const projectId = state.activeProj?.id;
  const isCachedGallery =
    (state.activeProj?.type || "gallery") === "gallery" &&
    !!projectId &&
    viewCache.has(projectId);

  if (isCachedGallery) {
    viewCache.get(projectId).scrollTop = stage.scrollTop || 0;
    suspendView(viewEl);
    viewEl.hidden = true;
    return;
  }

  destroyView(viewEl);
  if (state.activeViewEl === viewEl) {
    state.activeViewEl = null;
  }
}

export function evictOldestView() {
  if (viewCache.size < MAX_CACHED_VIEWS) {
    return;
  }

  const oldestKey =
    viewCache.keys().next().value;

  const old = viewCache.get(oldestKey);

  if (old) {
    destroyView(old.el);
  }

  viewCache.delete(oldestKey);
}

/* ---------- Project Loader ---------- */

export async function loadProject(baseProj, pushHash) {
  suspendCurrentView();

  const tok = ++state.loadTok;

  state.activeProj = baseProj;
  state.selTok++;
  state.cur = 0;

  state.tx = state.ty = state.cx = state.cy = 0;

  const mode = baseProj.type || "gallery";

  body.dataset.mode = mode;

  $("#projName").textContent =
    baseProj.title || "Archive";

  document.title =
    `ustzyix — ${baseProj.title || "Visual Studio"}`;

  if (pushHash && baseProj.id) {
    history.replaceState(
      null,
      "",
      "#" + encodeURIComponent(baseProj.id)
    );
  }

  /* ---------- Restore Cached Gallery ---------- */

  if (
    mode === "gallery" &&
    baseProj.id &&
    viewCache.has(baseProj.id)
  ) {
    const cached = viewCache.get(baseProj.id);

    viewCache.delete(baseProj.id);
    viewCache.set(baseProj.id, cached);

    state.activeProj = cached.proj;
    state.activeViewEl = cached.el;
    state.entries = cached.entries;
    state.cards = cached.cards;

    state.activeViewEl.hidden = false;

    updateCount();

    if (state.grid) {
      state.cards.forEach((c) => {
        c.classList.add("settled");
        c.style.translate = "";
        c.style.zIndex = "";
      });

      canvas.style.height = "";
    } else {
      state.cards.forEach((c) => {
        c.classList.add("settled");
      });

      layout(false);
    }

    stage.scrollTop = cached.scrollTop || 0;

    resumeView(cached.el);

    return;
  }

  /* ---------- Create New View ---------- */

  $("#count").textContent = "Loading…";

  canvas.style.height = "";
  canvas.removeAttribute("data-empty");

  if (stage.scrollTop) {
    stage.scrollTop = 0;
  }

  const viewEl = document.createElement("div");

  viewEl.className = "proj-view";
  canvas.append(viewEl);

  state.activeViewEl = viewEl;
  state.cards = [];
  state.entries = [];

  const { ok, proj } =
    await fetchProjectDetail(baseProj);

  if (tok !== state.loadTok) {
    viewEl.remove();
    return;
  }

  state.activeProj = proj;

  await manifestReady;
  if (tok !== state.loadTok) {
    viewEl.remove();
    return;
  }

  if (!ok && proj.data) {
    window.dispatchEvent(new Event("ustzyix:project-load-error"));
    updateCount(
      `Could not load ${proj.data} — check file syntax.`
    );
    viewEl.remove();
    if (state.activeViewEl === viewEl) state.activeViewEl = null;

    return;
  }

  if (mode === "interactive") {
    mountInteractive(proj, viewEl);
    return;
  }

  if (mode === "playlist") {
    mountPlaylist(proj, viewEl);
    return;
  }

  /* ---------- Build Gallery Entries ---------- */

  const fDir = cleanDir(proj.folder || "images");

  const tDir = resolveThumbDir(proj, fDir);
  const tExts = resolveThumbExts(proj);

  const allowVidThumb =
    !!(proj.videoThumbs ?? G.videoThumbs);

  state.entries = (proj.photos || [])
    .filter((p) =>
      p && (
        typeof p === "string" ||
        p.file ||
        p.src
      )
    )
    .map((p, i) =>
      toEntry(
        p,
        i,
        fDir,
        tDir,
        tExts,
        allowVidThumb
      )
    );

  const viewCards = state.cards;
  const cardDisposers = [];
  registerViewLifecycle(viewEl, {
    suspend() {
      viewCards.forEach((card) => {
        card._suspended = true;
        const video = card.querySelector("video");
        if (!video) return;

        vidObs.unobserve(video);
        visibleVideos.delete(video);
        video.pause();

        if (video.hasAttribute("src")) {
          video.removeAttribute("src");
          video.load();
        }

        delete video.dataset.failed;
        card.removeAttribute("data-video-error");
      });
    },
    resume() {
      viewCards.forEach((card) => {
        card._suspended = false;
        const video = card.querySelector("video");
        if (video) vidObs.observe(video);
      });
    },
    destroy() {
      cardDisposers.forEach((dispose) => dispose?.());
      cardDisposers.length = 0;
      viewCards.length = 0;
    }
  });

  state.entries.forEach((e, i) => {
    const dispose = addCard(e, i, tok, viewEl);
    if (dispose) cardDisposers.push(dispose);
  });

  updateCount();

  if (!state.grid) {
    layout(true);
  }

  if (proj.id) {
    evictOldestView();

    viewCache.set(proj.id, {
      el: viewEl,
      proj,
      entries: state.entries,
      cards: state.cards,
      scrollTop: 0
    });
  }

  /* ---------- Discover Additional Media ---------- */

  if (proj.discover !== false) {
    scheduleIdle(() => {
      if (tok !== state.loadTok) return;

      discoverFiles(
        fDir,
        MEDIA_OK,
        proj.id,
        (files) => {
          if (tok !== state.loadTok) return;

          const have = new Set(
            state.entries.map((p) => p.file)
          );

          const added = files.filter(
            (f) => !have.has(f)
          );

          if (!added.length) return;

          added.forEach((f) => {
            const e = toEntry(
              {
                file: f,
                auto: true
              },
              state.entries.length,
              fDir,
              tDir,
              tExts,
              allowVidThumb
            );

            state.entries.push(e);

            const dispose = addCard(
              e,
              state.entries.length - 1,
              tok,
              viewEl
            );
            if (dispose) cardDisposers.push(dispose);
          });

          updateCount();
          scheduleLayout();
        }
      );
    });
  }
}
