/* Read-only discovery against the generated media manifest. */
import { MEDIA_MANIFEST } from "../../data/thumbs.js";
import { state } from "./state.js";

export function discoverFiles(folder, regex, pid, onFiles) {
  const names = MEDIA_MANIFEST?.[folder];

  if (!Array.isArray(names)) return;

  const files = names
    .filter((name) => typeof name === "string" && regex.test(name))
    .sort();

  if (state.activeProj?.id === pid) {
    onFiles(files);
  }
}
