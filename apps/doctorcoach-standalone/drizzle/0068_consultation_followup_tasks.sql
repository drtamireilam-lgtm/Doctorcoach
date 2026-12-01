-- Existing task identities and history stay intact; NULL denotes an ordinary task.
ALTER TABLE care_tasks ADD COLUMN followup_appointment_id TEXT REFERENCES care_appointments(id) ON DELETE CASCADE;
CREATE UNIQUE INDEX care_task_followup_channel ON care_tasks(followup_appointment_id,channel);
