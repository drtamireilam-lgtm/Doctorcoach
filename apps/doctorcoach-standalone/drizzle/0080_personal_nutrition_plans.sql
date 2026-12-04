-- Explicit, human-authored patient care plans. Drafts are never patient-visible.
CREATE TABLE personal_nutrition_plans (
 id TEXT PRIMARY KEY NOT NULL,
 client_id TEXT NOT NULL,
 dietitian_email TEXT NOT NULL,
 author_id TEXT NOT NULL CHECK(author_id<>client_id),
 revision INTEGER NOT NULL CHECK(revision>0),
 edit_version INTEGER NOT NULL DEFAULT 1 CHECK(edit_version>0),
 previous_id TEXT,
 state TEXT NOT NULL CHECK(state IN ('draft','published','withdrawn','discarded')),
 content_json TEXT NOT NULL CHECK(json_valid(content_json)),
 created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL,
 published_at TEXT,
 withdrawn_at TEXT,
 CHECK((state IN ('draft','discarded') AND published_at IS NULL AND withdrawn_at IS NULL) OR
       (state='published' AND published_at IS NOT NULL AND withdrawn_at IS NULL) OR
       (state='withdrawn' AND published_at IS NOT NULL AND withdrawn_at IS NOT NULL))
);
CREATE UNIQUE INDEX personal_nutrition_plans_revision ON personal_nutrition_plans(client_id,dietitian_email,revision);
CREATE UNIQUE INDEX personal_nutrition_plans_draft ON personal_nutrition_plans(client_id,dietitian_email) WHERE state='draft';
CREATE INDEX personal_nutrition_plans_client ON personal_nutrition_plans(client_id,published_at);
CREATE TRIGGER personal_nutrition_plans_insert_barrier BEFORE INSERT ON personal_nutrition_plans
WHEN EXISTS(SELECT 1 FROM account_deletions WHERE user_id IN (NEW.client_id,NEW.author_id))
BEGIN SELECT RAISE(ABORT,'account deletion write barrier'); END;
CREATE TRIGGER personal_nutrition_plans_update_barrier BEFORE UPDATE ON personal_nutrition_plans
WHEN EXISTS(SELECT 1 FROM account_deletions WHERE user_id IN (OLD.client_id,OLD.author_id,NEW.client_id,NEW.author_id))
BEGIN SELECT RAISE(ABORT,'account deletion write barrier'); END;
CREATE TRIGGER personal_nutrition_plans_transition BEFORE UPDATE ON personal_nutrition_plans
WHEN NEW.id<>OLD.id OR NEW.client_id<>OLD.client_id OR NEW.dietitian_email<>OLD.dietitian_email OR NEW.author_id<>OLD.author_id OR NEW.revision<>OLD.revision OR NEW.previous_id IS NOT OLD.previous_id OR NEW.created_at<>OLD.created_at OR NEW.edit_version<>OLD.edit_version+1 OR NOT (
 (OLD.state='draft' AND NEW.state='draft') OR
 (OLD.state='draft' AND NEW.state IN ('published','discarded') AND NEW.content_json=OLD.content_json) OR
 (OLD.state='published' AND NEW.state='withdrawn' AND NEW.content_json=OLD.content_json AND NEW.published_at=OLD.published_at)
)
BEGIN SELECT RAISE(ABORT,'invalid nutrition plan transition'); END;
