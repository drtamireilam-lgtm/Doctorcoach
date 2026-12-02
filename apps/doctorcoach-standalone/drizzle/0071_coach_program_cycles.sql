-- Private coach planning records; never change assigned programs or workouts.
CREATE TABLE coach_program_cycles (
 id TEXT PRIMARY KEY NOT NULL,
 owner_id TEXT NOT NULL,
 client_id TEXT NOT NULL,
 workspace_id TEXT NOT NULL DEFAULT '',
 title TEXT NOT NULL CHECK(length(title) BETWEEN 3 AND 100),
 start_day TEXT NOT NULL CHECK(length(start_day)=10),
 blocks_json TEXT NOT NULL CHECK(json_valid(blocks_json) AND json_type(blocks_json)='array' AND json_array_length(blocks_json) BETWEEN 1 AND 12 AND length(CAST(blocks_json AS BLOB))<=256000),
 version INTEGER NOT NULL CHECK(version>0),
 created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL,
 CHECK(owner_id<>client_id)
);
CREATE INDEX coach_program_cycles_scope ON coach_program_cycles(owner_id,client_id,workspace_id,updated_at);
CREATE TRIGGER coach_program_cycles_deletion_insert BEFORE INSERT ON coach_program_cycles
WHEN EXISTS(SELECT 1 FROM account_deletions WHERE user_id IN (NEW.owner_id,NEW.client_id))
BEGIN SELECT RAISE(ABORT,'account deletion write barrier'); END;
CREATE TRIGGER coach_program_cycles_deletion_update BEFORE UPDATE ON coach_program_cycles
WHEN EXISTS(SELECT 1 FROM account_deletions WHERE user_id IN (NEW.owner_id,NEW.client_id,OLD.owner_id,OLD.client_id))
BEGIN SELECT RAISE(ABORT,'account deletion write barrier'); END;
