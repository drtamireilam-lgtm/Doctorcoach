-- Consent-scoped care-plan items. No automatic nutrition prescriptions or record transfer.
CREATE TABLE joint_care_items (
 id TEXT PRIMARY KEY NOT NULL,
 client_id TEXT NOT NULL,
 author_id TEXT NOT NULL,
 author_role TEXT NOT NULL CHECK(author_role IN ('physician','dietitian')),
 physician_email TEXT NOT NULL,
 dietitian_email TEXT NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN ('goal','task')),
 assignee TEXT NOT NULL CHECK(assignee IN ('patient','physician','dietitian')),
 title TEXT NOT NULL CHECK(length(title) BETWEEN 2 AND 180),
 detail TEXT NOT NULL CHECK(length(detail) BETWEEN 2 AND 2000),
 due_day TEXT,
 consent_state TEXT NOT NULL CHECK(consent_state IN ('pending','shared','declined','revoked','cancelled')),
 progress TEXT NOT NULL DEFAULT 'not-started' CHECK(progress IN ('not-started','in-progress','needs-review','done')),
 version INTEGER NOT NULL DEFAULT 1 CHECK(version>0),
 created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL,
 consent_at TEXT,
 progress_at TEXT,
 CHECK(client_id<>author_id),
 CHECK(physician_email<>dietitian_email),
 CHECK(consent_state NOT IN ('shared','revoked') OR consent_at IS NOT NULL),
 CHECK(progress='not-started' OR consent_at IS NOT NULL)
);
CREATE INDEX joint_care_items_client ON joint_care_items(client_id,updated_at);
CREATE TRIGGER joint_care_items_insert_barrier BEFORE INSERT ON joint_care_items
WHEN EXISTS(SELECT 1 FROM account_deletions WHERE user_id IN (NEW.client_id,NEW.author_id))
BEGIN SELECT RAISE(ABORT,'account deletion write barrier'); END;
CREATE TRIGGER joint_care_items_update_barrier BEFORE UPDATE ON joint_care_items
WHEN EXISTS(SELECT 1 FROM account_deletions WHERE user_id IN (NEW.client_id,NEW.author_id,OLD.client_id,OLD.author_id))
BEGIN SELECT RAISE(ABORT,'account deletion write barrier'); END;
