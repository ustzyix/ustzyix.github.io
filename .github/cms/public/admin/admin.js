import { GALLERY } from "../data/projects.js";
import { mergeUniqueR2Images, resolveR2NextCursor } from "./r2-pagination.mjs";

const $ = (selector, root = document) => root.querySelector(selector);
const state = { projects: [], media: [], r2Images: [], r2Cursor: null, r2HasMore: false, r2Loading: false, r2Videos: [], r2VideoCursor: null, r2VideoHasMore: false, r2VideoLoading: false, contentProjects: [], contentBaseSha: "", selectedContentProject: "", publishingResult: null, activeProject: null, view: "overview" };

async function requireSession() {
  const response = await fetch("/auth/session", { credentials: "same-origin", cache: "no-store", headers: { Accept: "application/json" } });
  if (!response.ok) {
    location.replace("/auth/login");
    throw new Error("Authentication required");
  }
  const result = await response.json();
  if (!result.authenticated || !result.user?.login) throw new Error("Invalid session response");
  $("#account-label").textContent = "@" + result.user.login;
}

function safeProjectPath(value) {
  return typeof value === "string" && /^data\/[a-z0-9-]+\.js$/i.test(value);
}
function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[char]);
}
function mediaKind(item, project) {
  const source = String(item.file || "");
  return project.folder === "videos" || /\.(mp4|webm|mov|m4v)$/i.test(source) ? "VIDEO" : "IMAGE";
}
function thumbnailFor(item, project) {
  const file = String(item.file || "");
  if (mediaKind(item, project) === "VIDEO") {
    return "/videos/posters/" + encodeURIComponent(file.replace(/\.[^.]+$/, ".webp"));
  }
  return "/thumbs/" + encodeURIComponent(file.replace(/\.[^.]+$/, ".webp"));
}
function bindImageFallbacks(root) {
  root.querySelectorAll("img").forEach((image) => {
    image.addEventListener("error", () => { image.hidden = true; }, { once: true });
  });
}
function imageMarkup(src, alt, fallback) {
  return `<div class="project-cover"><div class="cover-fallback">${escapeHtml(fallback)}</div><img src="${escapeHtml(src)}" alt="${escapeHtml(alt)}" loading="lazy"/></div>`;
}
function projectCard(project) {
  const count = project.items.length;
  return `<article class="project-card" tabindex="0" role="button" data-project-id="${escapeHtml(project.id)}" aria-label="Open ${escapeHtml(project.title)} project">
    ${imageMarkup(project.share?.imageSource || "", project.share?.imageAlt || project.title, project.code || "u")}
    <div class="project-meta">
      <div class="project-topline"><span class="project-code">${escapeHtml(project.code || project.id)}</span><span class="type-pill">${escapeHtml(project.type || "PROJECT")}</span></div>
      <h3 class="project-name">${escapeHtml(project.title)}</h3><p class="project-sub">${escapeHtml(project.sub || "")}</p>
      <div class="project-bottom"><span>${escapeHtml(project.year || "—")}</span><span>${count} ITEMS&nbsp; ↗</span></div>
    </div>
  </article>`;
}
function mediaRow(item) {
  const kind = item.kind;
  const thumb = item.thumbnail;
  return `<article class="media-row"><div class="media-thumb">${thumb ? `<img src="${escapeHtml(thumb)}" alt="" loading="lazy"/>` : '<span class="media-thumb-fallback">MEDIA</span>'}</div><div><div class="media-name">${escapeHtml(item.title || item.file || "Untitled")}</div><div class="media-detail">${escapeHtml(item.projectTitle)} · ${escapeHtml(item.file || "No filename")}</div></div><span class="media-kind">${escapeHtml(kind)}</span></article>`;
}
async function loadProjects() {
  const entries = Array.isArray(GALLERY?.projects) ? GALLERY.projects : [];
  const projects = await Promise.all(entries.map(async (entry) => {
    if (!entry || !safeProjectPath(entry.data)) {
      return { ...entry, items: [], loadError: "Invalid project data path" };
    }
    try {
      const moduleUrl = new URL("../" + entry.data, import.meta.url);
      const module = await import(moduleUrl.href);
      const detail = module.default || {};
      const items = Array.isArray(detail.photos) ? detail.photos : [];
      return { ...entry, folder: detail.folder || "", items };
    } catch {
      return { ...entry, items: [], loadError: "Project data could not be loaded" };
    }
  }));
  state.projects = projects;
  state.media = projects.flatMap((project) => project.items.map((item) => ({
    ...item,
    kind: mediaKind(item, project),
    thumbnail: thumbnailFor(item, project),
    projectId: project.id,
    projectTitle: project.title || project.id
  })));
  render();
}
function renderStats() {
  const images = state.media.filter((item) => item.kind === "IMAGE").length;
  const videos = state.media.length - images;
  $("#stat-projects").textContent = String(state.projects.length);
  $("#stat-media").textContent = String(state.media.length);
  $("#stat-images").textContent = String(images);
  $("#stat-videos").textContent = String(videos);
  $("#nav-project-count").textContent = String(state.projects.length);
}
function renderProjectCards(target, projects) {
  target.innerHTML = projects.map(projectCard).join("");
  bindImageFallbacks(target);
  target.querySelectorAll("[data-project-id]").forEach((card) => {
    const open = () => showProject(card.dataset.projectId);
    card.addEventListener("click", open);
    card.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        open();
      }
    });
  });
}
function renderMedia(target, items) {
  target.innerHTML = items.map(mediaRow).join("");
  bindImageFallbacks(target);
}

function formatBytes(value) {
  const bytes = Number(value) || 0;
  if (bytes < 1024) return bytes + " B";
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + " KB";
  return (bytes / (1024 * 1024)).toFixed(2) + " MB";
}
function renderR2Images() {
  const target = $("#r2-image-grid");
  const query = ($("#r2-image-search")?.value || "").trim().toLowerCase();
  const matchingImages = state.r2Images.filter((item) => [item.name, item.key].join(" ").toLowerCase().includes(query));
  target.innerHTML = matchingImages.map((item) => `
    <article class="r2-image-card">
      <a class="r2-image-preview" href="${escapeHtml(item.url)}" target="_blank" rel="noopener noreferrer">
        <img src="${escapeHtml(item.url)}" alt="${escapeHtml(item.name)}" loading="lazy"/>
      </a>
      <div class="r2-image-meta">
        <strong>${escapeHtml(item.name)}</strong>
        <span>${formatBytes(item.size)} · ${escapeHtml(item.key)}</span>
        ${item.deletable ? `<button class="delete-image-button" type="button" data-delete-image="${escapeHtml(item.key)}">Delete image</button>` : '<span class="image-protected-label">Protected · not CMS-managed</span>'}
      </div>
    </article>`).join("");
  bindImageFallbacks(target);
  target.querySelectorAll("[data-delete-image]").forEach((button) => {
    button.addEventListener("click", () => {
      const item = state.r2Images.find((entry) => entry.key === button.dataset.deleteImage);
      if (item) deleteImage(item, button);
    });
  });
  $("#r2-image-empty").hidden = matchingImages.length > 0;
  $("#r2-image-result-count").textContent = matchingImages.length + " / " + state.r2Images.length + " IMAGES";
  $("#load-more-images").hidden = !state.r2HasMore;
}
async function loadR2Images({ append = false } = {}) {
  if (state.r2Loading || (append && (!state.r2HasMore || !state.r2Cursor))) return;
  state.r2Loading = true;
  const requestedCursor = append ? state.r2Cursor : null;
  $("#image-upload-status").textContent = "Loading R2 image inventory…";
  try {
    const endpoint = new URL("/api/media/images", location.origin);
    if (requestedCursor) endpoint.searchParams.set("cursor", requestedCursor);
    const response = await fetch(endpoint, {
      credentials: "same-origin",
      cache: "no-store",
      headers: { Accept: "application/json" }
    });
    if (response.status === 401) {
      location.replace("/auth/login");
      throw new Error("Authentication required");
    }
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "R2 image inventory could not be loaded");

    const previousCount = state.r2Images.length;
    state.r2Images = mergeUniqueR2Images(state.r2Images, result.items);
    const addedCount = state.r2Images.length - previousCount;
    state.r2Cursor = resolveR2NextCursor(requestedCursor, result.nextCursor, Boolean(result.hasMore));
    state.r2HasMore = Boolean(state.r2Cursor);
    const stalled = append && addedCount === 0;
    if (stalled) {
      state.r2Cursor = null;
      state.r2HasMore = false;
    }
    renderR2Images();
    $("#image-upload-status").textContent =
      state.r2Images.length + " unique image object(s) in R2" +
      (stalled ? " · pagination stopped because this page contained no new images" : "");
  } catch (error) {
    $("#image-upload-status").textContent = error.message || "R2 image inventory could not be loaded";
  } finally {
    state.r2Loading = false;
  }
}
async function uploadImage(file) {
  const allowed = ["image/jpeg", "image/png", "image/webp", "image/gif", "image/avif"];
  if (!file || !allowed.includes(file.type)) {
    $("#image-upload-status").textContent = "Choose a JPG, PNG, WebP, GIF or AVIF image.";
    return;
  }
  if (file.size < 1 || file.size > 10 * 1024 * 1024) {
    $("#image-upload-status").textContent = "Image must be between 1 byte and 10 MB.";
    return;
  }
  const button = $("#upload-image-button");
  button.disabled = true;
  $("#image-upload-status").textContent = "Uploading " + file.name + "…";
  try {
    const response = await fetch("/api/media/images", {
      method: "POST",
      credentials: "same-origin",
      headers: {
        "Content-Type": file.type,
        "X-File-Name": encodeURIComponent(file.name),
        "X-CMS-Request": "1"
      },
      body: file
    });
    const result = await response.json();
    if (response.status === 401) {
      location.replace("/auth/login");
      throw new Error("Authentication required");
    }
    if (!response.ok) throw new Error(result.error || "Image upload failed");
    $("#image-upload-status").textContent = "Uploaded " + result.item.name + " to R2.";
    state.r2Cursor = null;
    await loadR2Images();
  } catch (error) {
    $("#image-upload-status").textContent = error.message || "Image upload failed";
  } finally {
    button.disabled = false;
    $("#image-file-input").value = "";
  }
}


async function deleteImage(item, button) {
  const confirmed = window.confirm(
    "Permanently delete " + item.name + " from Cloudflare R2? This cannot be undone. If its public URL is used by the website, those links will break. Check references before continuing."
  );
  if (!confirmed) return;

  button.disabled = true;
  $("#image-upload-status").textContent = "Deleting " + item.name + "…";
  try {
    const endpoint = new URL("/api/media/images", location.origin);
    endpoint.searchParams.set("key", item.key);
    const response = await fetch(endpoint, {
      method: "DELETE",
      credentials: "same-origin",
      cache: "no-store",
      headers: { Accept: "application/json", "X-CMS-Request": "1" }
    });
    const result = await response.json();
    if (response.status === 401) {
      location.replace("/auth/login");
      throw new Error("Authentication required");
    }
    if (!response.ok) throw new Error(result.error || "Image deletion failed");
    state.r2Cursor = null;
    await loadR2Images();
    $("#image-upload-status").textContent = "Deleted " + item.name + " from R2.";
  } catch (error) {
    $("#image-upload-status").textContent = error.message || "Image deletion failed";
    button.disabled = false;
  }
}


function formatVideoBytes(value) {
  const bytes = Number(value) || 0;
  if (bytes < 1024) return bytes + " B";
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + " KB";
  if (bytes < 1024 * 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(1) + " MB";
  return (bytes / (1024 * 1024 * 1024)).toFixed(2) + " GB";
}
function renderR2Videos() {
  const target = $("#r2-video-grid");
  const query = ($("#r2-video-search")?.value || "").trim().toLowerCase();
  const matching = state.r2Videos.filter((item) => [item.name, item.key].join(" ").toLowerCase().includes(query));
  target.innerHTML = matching.map((item) => `
    <article class="r2-video-card">
      <video controls preload="metadata" src="${escapeHtml(item.url)}" aria-label="${escapeHtml(item.name)}"></video>
      <div class="r2-image-meta">
        <strong>${escapeHtml(item.name)}</strong>
        <span>${formatVideoBytes(item.size)} · ${escapeHtml(item.key)}</span>
        <span>${item.managedByCms ? "CMS upload" : "Existing R2 object"} · ${escapeHtml(item.contentType)}</span>
        ${item.managedByCms
          ? `<button class="delete-video-button" type="button" data-delete-video="${escapeHtml(item.key)}">Delete video</button>`
          : `<span class="video-protected-label">Protected · not CMS-managed</span>`}
      </div>
    </article>`).join("");
  target.querySelectorAll("[data-delete-video]").forEach((button) => {
    button.addEventListener("click", () => {
      const item = state.r2Videos.find((entry) => entry.key === button.dataset.deleteVideo);
      if (item) deleteVideo(item, button);
    });
  });
  $("#r2-video-empty").hidden = matching.length > 0;
  $("#r2-video-result-count").textContent = matching.length + " / " + state.r2Videos.length + " VIDEOS";
  $("#load-more-videos").hidden = !state.r2VideoHasMore;
}
async function loadR2Videos({ append = false } = {}) {
  if (state.r2VideoLoading || (append && (!state.r2VideoHasMore || !state.r2VideoCursor))) return;
  state.r2VideoLoading = true;
  const requestedCursor = append ? state.r2VideoCursor : null;
  $("#video-upload-status").textContent = "Loading R2 video inventory…";
  try {
    const endpoint = new URL("/api/media/videos", location.origin);
    if (requestedCursor) endpoint.searchParams.set("cursor", requestedCursor);
    const response = await fetch(endpoint, {
      credentials: "same-origin", cache: "no-store", headers: { Accept: "application/json" }
    });
    if (response.status === 401) {
      location.replace("/auth/login");
      throw new Error("Authentication required");
    }
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "R2 video inventory could not be loaded");
    const byKey = new Map(state.r2Videos.map((item) => [item.key, item]));
    for (const item of Array.isArray(result.items) ? result.items : []) {
      if (item && typeof item.key === "string" && item.key) byKey.set(item.key, item);
    }
    const added = byKey.size - state.r2Videos.length;
    state.r2Videos = [...byKey.values()];
    state.r2VideoCursor = result.hasMore && result.nextCursor && result.nextCursor !== requestedCursor
      ? result.nextCursor : null;
    state.r2VideoHasMore = Boolean(state.r2VideoCursor);
    if (append && added === 0) {
      state.r2VideoCursor = null;
      state.r2VideoHasMore = false;
    }
    renderR2Videos();
    $("#video-upload-status").textContent = state.r2Videos.length + " unique video object(s) in R2" +
      (append && added === 0 ? " · pagination stopped because this page contained no new videos" : "");
  } catch (error) {
    $("#video-upload-status").textContent = error.message || "R2 video inventory could not be loaded";
  } finally {
    state.r2VideoLoading = false;
  }
}
async function uploadVideo(file) {
  const allowed = { "video/mp4": ".mp4", "video/webm": ".webm" };
  if (!file || !allowed[file.type] || !file.name.toLowerCase().endsWith(allowed[file.type])) {
    $("#video-upload-status").textContent = "Choose an MP4 or WebM video with a matching filename extension.";
    return;
  }
  if (file.size < 12 || file.size > 100 * 1024 * 1024) {
    $("#video-upload-status").textContent = "Video must be between 12 bytes and 100 MB.";
    return;
  }
  const button = $("#upload-video-button");
  button.disabled = true;
  $("#video-upload-status").textContent = "Uploading " + file.name + " to R2…";
  try {
    const response = await fetch("/api/media/videos", {
      method: "POST",
      credentials: "same-origin",
      headers: {
        "Content-Type": file.type,
        "X-File-Name": encodeURIComponent(file.name),
        "X-CMS-Request": "1"
      },
      body: file
    });
    const result = await response.json();
    if (response.status === 401) {
      location.replace("/auth/login");
      throw new Error("Authentication required");
    }
    if (!response.ok) throw new Error(result.error || "Video upload failed");
    state.r2VideoCursor = null;
    state.r2VideoHasMore = false;
    await loadR2Videos();
    $("#video-upload-status").textContent = "Uploaded " + result.item.name + " to R2. Preview/poster generation and publishing remain separate.";
  } catch (error) {
    $("#video-upload-status").textContent = error.message || "Video upload failed";
  } finally {
    button.disabled = false;
    $("#video-file-input").value = "";
  }
}

async function deleteVideo(item, button) {
  const confirmed = window.confirm(
    "Permanently delete " + item.name + " from Cloudflare R2? This cannot be undone. If its public URL is used by the website, those links will break. Check references before continuing."
  );
  if (!confirmed) return;

  button.disabled = true;
  $("#video-upload-status").textContent = "Deleting " + item.name + "…";
  try {
    const endpoint = new URL("/api/media/videos", location.origin);
    endpoint.searchParams.set("key", item.key);
    const response = await fetch(endpoint, {
      method: "DELETE",
      credentials: "same-origin",
      cache: "no-store",
      headers: { Accept: "application/json", "X-CMS-Request": "1" }
    });
    const result = await response.json();
    if (response.status === 401) {
      location.replace("/auth/login");
      throw new Error("Authentication required");
    }
    if (!response.ok) throw new Error(result.error || "Video deletion failed");
    state.r2Videos = state.r2Videos.filter((entry) => entry.key !== item.key);
    state.r2VideoCursor = null;
    state.r2VideoHasMore = false;
    renderR2Videos();
    await loadR2Videos();
    $("#video-upload-status").textContent = "Deleted " + item.name + " from R2.";
  } catch (error) {
    $("#video-upload-status").textContent = error.message || "Video deletion failed";
    button.disabled = false;
  }
}

function selectedContentProject() {
  return state.contentProjects.find((project) => project.id === state.selectedContentProject) || null;
}
function renderContentProject() {
  const project = selectedContentProject();
  if (!project) return;
  $("#content-title-input").value = project.title || "";
  $("#content-sub-input").value = project.sub || "";
  $("#content-year-input").value = project.year || "";
  $("#content-photos-json").value = JSON.stringify(project.photos || [], null, 2);
  renderContentMediaOptions(project);
  $("#content-editor-status").textContent =
    project.dataPath + " · " + (project.photos || []).length + " media entries · base " + state.contentBaseSha.slice(0, 7);
}
function renderContentMediaOptions(project) {
  const select = $("#content-media-select");
  if (!select || !project) return;
  select.replaceChildren();
  const placeholder = document.createElement("option");
  placeholder.value = "";
  placeholder.textContent = "Select an R2 object…";
  select.append(placeholder);
  const isVideo = project.folder === "videos";
  const items = isVideo ? state.r2Videos : state.r2Images;
  for (const item of items) {
    const option = document.createElement("option");
    option.value = item.key;
    const storedFilename = item.key.split("/").pop();
    option.textContent = (item.name || storedFilename) + " · " + storedFilename;
    select.append(option);
  }
  if (!items.length) {
    placeholder.textContent = isVideo ? "No R2 videos loaded" : "No R2 images loaded";
  }
}
function addSelectedContentMedia() {
  const project = selectedContentProject();
  const key = $("#content-media-select").value;
  if (!project || !key) return;
  const items = project.folder === "videos" ? state.r2Videos : state.r2Images;
  const item = items.find((entry) => entry.key === key);
  if (!item) {
    $("#content-editor-status").textContent = "Selected R2 object is no longer in the loaded inventory. Refresh the media list.";
    return;
  }
  let photos;
  try {
    photos = JSON.parse($("#content-photos-json").value);
  } catch {
    $("#content-editor-status").textContent = "Fix the media JSON before adding another item.";
    return;
  }
  if (!Array.isArray(photos)) {
    $("#content-editor-status").textContent = "Media entries must be a JSON array.";
    return;
  }
  const file = item.key.split("/").pop();
  if (photos.some((entry) => entry && typeof entry === "object" && entry.file === file)) {
    $("#content-editor-status").textContent = file + " is already listed in this project.";
    return;
  }
  photos.push({ file, title: item.name || file });
  $("#content-photos-json").value = JSON.stringify(photos, null, 2);
  $("#content-editor-status").textContent = "Added " + file + " from R2. Review its title and details before creating the Draft PR.";
}

async function loadContentProjects() {
  const status = $("#content-editor-status");
  status.textContent = "Loading repository content…";
  try {
    const response = await fetch("/api/content/projects", {
      credentials: "same-origin", cache: "no-store", headers: { Accept: "application/json" }
    });
    if (response.status === 401) {
      location.replace("/auth/login");
      throw new Error("Authentication required");
    }
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Repository content could not be loaded");
    if (!Array.isArray(result.projects) || !result.baseSha) throw new Error("Invalid content snapshot");
    state.contentProjects = result.projects;
    state.contentBaseSha = result.baseSha;
    const select = $("#content-project-select");
    select.replaceChildren();
    for (const project of state.contentProjects) {
      const option = document.createElement("option");
      option.value = project.id;
      option.textContent = project.title + " · " + project.id;
      select.append(option);
    }
    if (!state.contentProjects.some((project) => project.id === state.selectedContentProject)) {
      state.selectedContentProject = state.contentProjects[0]?.id || "";
    }
    select.value = state.selectedContentProject;
    state.publishingResult = null;
    $("#create-content-pr-button").disabled = false;
    $("#publishing-result").replaceChildren();
    $("#publishing-status").textContent = "No publishing request in this session.";
    renderContentProject();
  } catch (error) {
    status.textContent = error.message || "Repository content could not be loaded";
  }
}
function renderPublishingResult(result) {
  const target = $("#publishing-result");
  target.replaceChildren();
  if (!result?.pullRequest?.url) return;
  const heading = document.createElement("p");
  heading.textContent = "Draft Pull Request #" + result.pullRequest.number + " created.";
  const link = document.createElement("a");
  link.href = result.pullRequest.url;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  link.textContent = "Open Draft Pull Request";
  target.append(heading, link);
  $("#publishing-status").textContent =
    "Branch " + result.branch + " · commit " + result.commit.slice(0, 7) +
    " · waiting for CI and review. Nothing has been merged or deployed.";
}
async function createContentPullRequest() {
  const project = selectedContentProject();
  if (!project) return;
  const button = $("#create-content-pr-button");
  button.disabled = true;
  $("#content-editor-status").textContent = "Validating content and creating a Draft Pull Request…";
  try {
    let photos;
    try {
      photos = JSON.parse($("#content-photos-json").value);
    } catch {
      throw new Error("Media entries must be valid JSON.");
    }
    const payload = {
      projectId: project.id,
      baseSha: state.contentBaseSha,
      title: $("#content-title-input").value,
      sub: $("#content-sub-input").value,
      year: $("#content-year-input").value,
      photos
    };
    const response = await fetch("/api/content/publish", {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        "X-CMS-Request": "1"
      },
      body: JSON.stringify(payload)
    });
    if (response.status === 401) {
      location.replace("/auth/login");
      throw new Error("Authentication required");
    }
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Publishing request failed");
    state.publishingResult = result;
    renderPublishingResult(result);
    $("#content-editor-status").textContent = "Draft Pull Request created. Reload from main before preparing another change.";
    setView("publishing");
  } catch (error) {
    $("#content-editor-status").textContent = error.message || "Publishing request failed";
    button.disabled = false;
  }
}

function render() {
  renderStats();
  renderProjectCards($("#overview-projects"), state.projects);
  const projectQuery = ($("#project-search")?.value || "").trim().toLowerCase();
  const matchingProjects = state.projects.filter((project) =>
    [project.title, project.sub, project.id, project.year].join(" ").toLowerCase().includes(projectQuery)
  );
  renderProjectCards($("#all-projects"), matchingProjects);
  $("#project-result-count").textContent = `${matchingProjects.length} PROJECTS`;
  $("#projects-empty").hidden = matchingProjects.length > 0;

  const mediaQuery = ($("#media-search")?.value || "").trim().toLowerCase();
  const matchingMedia = state.media.filter((item) =>
    [item.title, item.sub, item.file, item.projectTitle, item.kind].join(" ").toLowerCase().includes(mediaQuery)
  );
  renderMedia($("#media-list"), matchingMedia);
  $("#media-result-count").textContent = `${matchingMedia.length} ITEMS`;
  $("#media-empty").hidden = matchingMedia.length > 0;
  $("#last-updated").textContent = new Date().toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}
function setView(view) {
  state.view = view;
  if (view === "content") renderContentMediaOptions(selectedContentProject());
  document.querySelectorAll(".view").forEach((section) => {
    const visible = section.id === "view-" + view;
    section.hidden = !visible;
    section.classList.toggle("is-visible", visible);
  });
  document.querySelectorAll("[data-view]").forEach((button) => {
    button.classList.toggle("is-active", button.dataset.view === view);
  });
  const names = { overview: "Overview", projects: "Projects", media: "Media Library", content: "Content Editor", publishing: "Publishing", "project-detail": "Project detail" };
  $("#current-section").textContent = names[view] || "Overview";
}
function showProject(projectId) {
  const project = state.projects.find((entry) => entry.id === projectId);
  if (!project) return;
  state.activeProject = project;
  const rows = project.items.map((item) => ({
    ...item,
    kind: mediaKind(item, project),
    thumbnail: thumbnailFor(item, project),
    projectTitle: project.title
  }));
  $("#project-detail").innerHTML = `
    <div class="detail-heading"><div><p class="eyebrow">${escapeHtml(project.code || project.id)} / PROJECT RECORD</p><h1 id="detail-title">${escapeHtml(project.title)}</h1><p class="page-description">${escapeHtml(project.sub || "")} · ${escapeHtml(project.year || "—")}</p></div><span class="snapshot-tag">READ ONLY</span></div>
    <p class="detail-summary">${rows.length} media entries · Source: ${escapeHtml(project.data || "—")}</p>
    <div class="detail-list">${rows.map((item) => `<article class="detail-row"><div class="media-thumb"><img src="${escapeHtml(item.thumbnail)}" alt="" loading="lazy"/></div><div class="detail-row-main"><strong>${escapeHtml(item.title || item.file || "Untitled")}</strong><small>${escapeHtml(item.sub || item.file || "")}</small></div><span class="detail-side">${escapeHtml(item.kind)}</span></article>`).join("")}</div>`;
  bindImageFallbacks($("#project-detail"));
  setView("project-detail");
}
document.querySelectorAll("[data-view]").forEach((button) => {
  button.addEventListener("click", () => setView(button.dataset.view));
});
document.querySelectorAll("[data-go]").forEach((button) => {
  button.addEventListener("click", () => setView(button.dataset.go));
});
$("#project-search").addEventListener("input", render);
$("#media-search").addEventListener("input", render);
$("#back-projects").addEventListener("click", () => setView("projects"));
$("#upload-image-button").addEventListener("click", () => $("#image-file-input").click());
$("#image-file-input").addEventListener("change", (event) => uploadImage(event.target.files?.[0]));
$("#upload-video-button").addEventListener("click", () => $("#video-file-input").click());
$("#video-file-input").addEventListener("change", (event) => uploadVideo(event.target.files?.[0]));
$("#r2-video-search").addEventListener("input", renderR2Videos);
$("#load-more-videos").addEventListener("click", () => loadR2Videos({ append: true }));
$("#content-project-select").addEventListener("change", (event) => { state.selectedContentProject = event.target.value; renderContentProject(); });
$("#reload-content-button").addEventListener("click", loadContentProjects);
$("#create-content-pr-button").addEventListener("click", createContentPullRequest);
$("#add-content-media-button").addEventListener("click", addSelectedContentMedia);
$("#load-more-images").addEventListener("click", () => loadR2Images({ append: true }));
$("#r2-image-search").addEventListener("input", renderR2Images);
$("#refresh-button").addEventListener("click", async () => {
  $("#refresh-button").disabled = true;
  $("#status-message").textContent = "Reloading project data";
  await loadProjects();
  await loadR2Images();
  await loadR2Videos();
  await loadContentProjects();
  $("#refresh-button").disabled = false;
  $("#status-message").textContent = "Project data reloaded";
});
requireSession().then(async () => {
  await loadProjects();
  await loadR2Images();
  await loadR2Videos();
  await loadContentProjects();
}).catch(() => {
  $("#status-message").textContent = "Project data could not be loaded";
  $("#overview-projects").innerHTML = '<p class="empty-state">Unable to load project registry. Check the repository data modules.</p>';
});