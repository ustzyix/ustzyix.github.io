/* Read-only discovery against the generated media manifest. */
import { mediaManifestReady } from "./media-manifest.mjs";
import { state } from "./state.js";

export async function discoverFiles(folder, regex, pid, onFiles) {
  const manifest = await mediaManifestReady;
  const names = manifest.MEDIA_MANIFEST?.[folder];

  if (!Array.isArray(names)) return;

  const files = names
    .filter((name) => typeof name === "string" && regex.test(name))
    .sort();

  if (state.activeProj?.id === pid) {
    onFiles(files);
  }
}
