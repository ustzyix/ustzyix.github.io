/* Shared overlay controls used by the application and lightbox. */
import { $, state, body, topBar, stage } from "./state.js";
import { syncCardVideos } from "./media.js";

export function closePm() {
  if (!state.pmOpen) return;

  state.pmOpen = false;
  topBar.inert = false;
  stage.inert = false;

  const trigger = $("#projBtn");
  trigger.setAttribute("aria-expanded", "false");
  body.classList.remove("modal-active");
  $("#pm").classList.remove("open");
  syncCardVideos(false);
  trigger.focus({ preventScroll: true });
}
