const form = document.querySelector("#auth-form");
const tokenInput = document.querySelector("#token");
const status = document.querySelector("#status");
const report = document.querySelector("#report");
const API_ORIGIN = "https://ustzyix-github-io.nearzaaaaaa007.workers.dev";
const SUMMARY_ENDPOINT = `${API_ORIGIN}/__telemetry/v1/summary`;

function element(tag, text, className = "") {
  const node = document.createElement(tag);
  node.textContent = text;
  if (className) node.className = className;
  return node;
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  report.replaceChildren();
  status.textContent = "Loading aggregate report…";
  try {
    const response = await fetch(SUMMARY_ENDPOINT, {
      headers: { Authorization: `Bearer ${tokenInput.value}` },
      credentials: "omit",
      cache: "no-store"
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || `HTTP ${response.status}`);
    for (const row of payload.rows) {
      const card = document.createElement("article");
      card.className = "metric";
      const label = element("span", `${row.day} · ${row.project_id} · ${row.event_type}`);
      const value = row.metric_name
        ? `${row.event_count} samples · avg ${(row.value_sum / Math.max(1, row.event_count)).toFixed(2)} ${row.metric_name}`
        : `${row.event_count} events`;
      card.append(label, element("strong", value));
      report.append(card);
    }
    status.textContent = `${payload.rows.length} aggregate rows loaded. No raw event payloads are exposed.`;
  } catch (error) {
    status.textContent = `Could not load report: ${error.message}`;
  } finally {
    tokenInput.value = "";
  }
});
