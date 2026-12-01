-- Append-only patient-reported state scoped to the exact published snapshot.
CREATE TABLE consultation_patient_events (
 id TEXT PRIMARY KEY NOT NULL,
 summary_id TEXT NOT NULL REFERENCES consultation_summary_events(id) ON DELETE CASCADE,
 item_id TEXT NOT NULL,
 revision INTEGER NOT NULL CHECK(revision > 0),
 action TEXT NOT NULL CHECK(action IN ('acknowledge','report','attach','detach')),
 reported_done INTEGER NOT NULL CHECK(reported_done IN (0,1)),
 documents_json TEXT NOT NULL CHECK(json_valid(documents_json) AND json_type(documents_json)='array' AND json_array_length(documents_json)<=5 AND length(documents_json)<=250),
 changed_document_id TEXT,
 actor_id TEXT NOT NULL,
 created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX consultation_patient_revision ON consultation_patient_events(summary_id,item_id,revision);
CREATE TRIGGER consultation_patient_deletion_barrier BEFORE INSERT ON consultation_patient_events
WHEN EXISTS(SELECT 1 FROM consultation_summary_events s JOIN care_appointments a ON a.id=s.appointment_id JOIN account_deletions d ON d.user_id=a.client_id WHERE s.id=NEW.summary_id)
BEGIN SELECT RAISE(ABORT,'account deletion write barrier'); END;
