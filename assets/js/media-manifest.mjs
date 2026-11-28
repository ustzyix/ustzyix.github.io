/* Versioned loader for the generated media manifest module. */
const declaredVersion =
  document.querySelector('meta[name="media-manifest-version"]')?.content || "";

export const MEDIA_MANIFEST_VERSION =
  /^[a-f0-9]{40}$/i.test(declaredVersion) ? declaredVersion : "";

const manifestUrl = new URL("../../data/thumbs.js", import.meta.url);
if (MEDIA_MANIFEST_VERSION) {
  manifestUrl.searchParams.set("v", MEDIA_MANIFEST_VERSION);
}

export const mediaManifestReady = import(manifestUrl.href).catch(() => ({
  THUMBS_MAP: {},
  MEDIA_MANIFEST: {}
}));
