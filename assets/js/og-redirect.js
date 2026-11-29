/* Redirect human visitors from crawler-readable project stubs to the hash router. */
const PROJECT_IDS = new Set(["archive-01", "videos-01"]);
const projectId = document.currentScript?.dataset.projectId;

if (PROJECT_IDS.has(projectId)) {
  window.location.replace(`/#${encodeURIComponent(projectId)}`);
}
