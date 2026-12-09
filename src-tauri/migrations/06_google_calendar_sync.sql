CREATE TABLE IF NOT EXISTS google_calendar_event_map (
    local_event_id TEXT PRIMARY KEY,
    google_event_id TEXT NOT NULL,
    content_hash TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
