-- Calendar intentions are separate from recorded training and medical appointments.
CREATE TABLE training_calendar_entries (
 id TEXT PRIMARY KEY NOT NULL,
 owner_id TEXT NOT NULL,
 day TEXT NOT NULL CHECK(length(day)=10),
 kind TEXT NOT NULL CHECK(kind IN ('workout','rest')),
 day_id TEXT,
 plan_mode TEXT NOT NULL CHECK(plan_mode IN ('self','coached')),
 program_id TEXT,
 reminder INTEGER NOT NULL DEFAULT 0 CHECK(reminder IN (0,1)),
 version INTEGER NOT NULL DEFAULT 1 CHECK(version>0),
 created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL,
 UNIQUE(owner_id,day),
 CHECK((kind='workout' AND day_id IS NOT NULL) OR (kind='rest' AND day_id IS NULL AND reminder=0)),
 CHECK(plan_mode='coached' OR program_id IS NULL)
);
CREATE TRIGGER training_calendar_deletion_insert BEFORE INSERT ON training_calendar_entries
WHEN EXISTS(SELECT 1 FROM account_deletions WHERE user_id=NEW.owner_id)
BEGIN SELECT RAISE(ABORT,'account deletion write barrier'); END;
CREATE TRIGGER training_calendar_deletion_update BEFORE UPDATE ON training_calendar_entries
WHEN EXISTS(SELECT 1 FROM account_deletions WHERE user_id IN (NEW.owner_id,OLD.owner_id))
BEGIN SELECT RAISE(ABORT,'account deletion write barrier'); END;
