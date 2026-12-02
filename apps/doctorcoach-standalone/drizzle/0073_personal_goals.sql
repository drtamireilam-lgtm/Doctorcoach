-- Personal measurement intentions; independent of weekly goals and training prescriptions.
CREATE TABLE personal_goals (
 id TEXT PRIMARY KEY NOT NULL,
 owner_id TEXT NOT NULL,
 author_id TEXT NOT NULL,
 author_email TEXT NOT NULL DEFAULT '',
 workspace_id TEXT NOT NULL DEFAULT '',
 program_id TEXT,
 kind TEXT NOT NULL CHECK(kind IN ('strength','workouts','duration','distance','rom')),
 selector_json TEXT NOT NULL CHECK(json_valid(selector_json) AND json_type(selector_json)='object' AND length(selector_json)<=2000),
 target REAL NOT NULL CHECK(target>0 AND target<=1000000),
 start_day TEXT NOT NULL CHECK(length(start_day)=10),
 end_day TEXT NOT NULL CHECK(length(end_day)=10 AND end_day>=start_day),
 status TEXT NOT NULL CHECK(status IN ('active','proposed','archived')),
 version INTEGER NOT NULL DEFAULT 1 CHECK(version>0),
 created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL,
 CHECK((author_id=owner_id AND program_id IS NULL AND workspace_id='' AND author_email='' AND status<>'proposed') OR (author_id<>owner_id AND program_id IS NOT NULL AND kind IN ('strength','workouts')))
);
CREATE INDEX personal_goals_owner ON personal_goals(owner_id,status,updated_at);
CREATE INDEX personal_goals_author ON personal_goals(author_id,owner_id,workspace_id,program_id);
CREATE TRIGGER personal_goals_delete_insert BEFORE INSERT ON personal_goals
WHEN EXISTS(SELECT 1 FROM account_deletions WHERE user_id IN(NEW.owner_id,NEW.author_id))
BEGIN SELECT RAISE(ABORT,'account deletion write barrier'); END;
CREATE TRIGGER personal_goals_delete_update BEFORE UPDATE ON personal_goals
WHEN EXISTS(SELECT 1 FROM account_deletions WHERE user_id IN(NEW.owner_id,NEW.author_id,OLD.owner_id,OLD.author_id))
BEGIN SELECT RAISE(ABORT,'account deletion write barrier'); END;
