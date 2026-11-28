/* Versioned loader for the generated media manifest module. */
const declaredVersion =
  document.querySelector('meta[name="media-manifest-version"]')?.content || "";

export const MEDIA_MANIFEST_VERSION =
  /^[a-f0-9]{40}$/i.test(declaredVersion) ? declaredVersion : "";

const manifestUrl = new URL("../../data/thumbs.js", import.meta.url);
if (MEDIA_MANIFEST_VERSION) {
  manifestUrl.searchParams.set("v", MEDIA_MANIFEST_VERSION);
}

export const mediaManifestReady = import(manifestUrl.href)
  .then((manifest) => {
    if (manifest.MEDIA_MANIFEST_VERSION !== MEDIA_MANIFEST_VERSION) {
      throw new Error("Loaded media manifest revision does not match the HTML bootstrap version.");
    }
    return manifest;
  })
  .catch((error) => {
    console.error("Could not load the versioned media manifest.", error);
    return {
      THUMBS_MAP: {},
      MEDIA_MANIFEST: {}
    };
  });
