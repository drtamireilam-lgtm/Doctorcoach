CREATE TABLE home_layouts (
 user_id TEXT PRIMARY KEY NOT NULL,
 arrangement_json TEXT NOT NULL,
 version INTEGER DEFAULT 1 NOT NULL,
 updated_at TEXT NOT NULL
);
--> statement-breakpoint
CREATE TRIGGER deletion_guard_home_layouts_insert BEFORE INSERT ON home_layouts
WHEN EXISTS(SELECT 1 FROM account_deletions WHERE user_id=NEW.user_id)
BEGIN SELECT RAISE(ABORT,'account deletion write barrier'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_guard_home_layouts_update BEFORE UPDATE ON home_layouts
WHEN EXISTS(SELECT 1 FROM account_deletions WHERE user_id=NEW.user_id OR user_id=OLD.user_id)
BEGIN SELECT RAISE(ABORT,'account deletion write barrier'); END;
