-- Patient-submitted preparation is clinical data, separate from scheduling and feedback.
CREATE TABLE consultation_preparation_events (
 id TEXT PRIMARY KEY NOT NULL,
 appointment_id TEXT NOT NULL REFERENCES care_appointments(id) ON DELETE CASCADE,
 actor_id TEXT NOT NULL,
 version INTEGER NOT NULL CHECK(version>0),
 changes_text TEXT NOT NULL CHECK(length(changes_text)<=2000),
 questions_text TEXT NOT NULL CHECK(length(questions_text)<=2000),
 documents_json TEXT NOT NULL CHECK(json_valid(documents_json) AND json_type(documents_json)='array' AND json_array_length(documents_json)<=5 AND length(documents_json)<=250),
 created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX consultation_preparation_revision ON consultation_preparation_events(appointment_id,version);
CREATE TRIGGER consultation_preparation_deletion_barrier BEFORE INSERT ON consultation_preparation_events
WHEN EXISTS(SELECT 1 FROM care_appointments a JOIN account_deletions d ON d.user_id=a.client_id WHERE a.id=NEW.appointment_id)
BEGIN SELECT RAISE(ABORT,'account deletion write barrier'); END;
