-- Append-only consultation summaries. Draft and shared snapshots are separate versions.
CREATE TABLE consultation_summary_events (
  id TEXT PRIMARY KEY NOT NULL,
  appointment_id TEXT NOT NULL REFERENCES care_appointments(id) ON DELETE CASCADE,
  version INTEGER NOT NULL CHECK (version > 0),
  state TEXT NOT NULL CHECK (state IN ('draft','shared')),
  content_json TEXT NOT NULL CHECK (json_valid(content_json) AND json_type(content_json)='object' AND length(content_json)<=100000),
  author_id TEXT NOT NULL,
  author_name TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX consultation_summary_version ON consultation_summary_events(appointment_id,version);
CREATE TRIGGER consultation_summary_deletion_barrier BEFORE INSERT ON consultation_summary_events
WHEN EXISTS(SELECT 1 FROM care_appointments a JOIN account_deletions d ON d.user_id=a.client_id WHERE a.id=NEW.appointment_id)
BEGIN SELECT RAISE(ABORT,'account deletion write barrier'); END;
