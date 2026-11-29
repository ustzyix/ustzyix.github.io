CREATE TABLE IF NOT EXISTS telemetry_daily (
  day TEXT NOT NULL,
  project_id TEXT NOT NULL CHECK (project_id IN ('archive-01', 'videos-01')),
  event_type TEXT NOT NULL CHECK (event_type IN ('runtime_error', 'unhandled_rejection', 'media_error', 'project_load_error', 'web_vital')),
  metric_name TEXT NOT NULL DEFAULT '',
  event_count INTEGER NOT NULL DEFAULT 0 CHECK (event_count >= 0),
  value_sum REAL NOT NULL DEFAULT 0,
  value_min REAL NOT NULL DEFAULT 0,
  value_max REAL NOT NULL DEFAULT 0,
  PRIMARY KEY (day, project_id, event_type, metric_name)
);

CREATE INDEX IF NOT EXISTS telemetry_daily_day_idx ON telemetry_daily(day);
