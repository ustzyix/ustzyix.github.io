CREATE TABLE IF NOT EXISTS github_event_deliveries (
  delivery_key TEXT PRIMARY KEY,
  hook_id TEXT NOT NULL,
  delivery_id TEXT NOT NULL,
  event_name TEXT NOT NULL,
  payload_sha256 TEXT NOT NULL,
  repository TEXT NOT NULL,
  source_ref TEXT NOT NULL,
  received_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  dispatch_status TEXT NOT NULL CHECK (
    dispatch_status IN ('claimed', 'dispatched', 'dispatch_failed')
  ),
  dispatch_http_status INTEGER
);

CREATE INDEX IF NOT EXISTS github_event_deliveries_received_idx
  ON github_event_deliveries(received_at);
