-- Provider-selected documentation pathways, not automated clinical care.
CREATE TABLE condition_pathways (
 id TEXT PRIMARY KEY NOT NULL,
 client_id TEXT NOT NULL,
 author_id TEXT NOT NULL,
 author_role TEXT NOT NULL CHECK(author_role IN ('physician','dietitian')),
 physician_email TEXT NOT NULL,
 dietitian_email TEXT NOT NULL,
 condition_key TEXT NOT NULL CHECK(condition_key IN ('diabetes','crohn','ulcerative-colitis','pku','homocystinuria','other')),
 focus TEXT NOT NULL CHECK(length(focus) BETWEEN 2 AND 1500),
 due_day TEXT,
 consent_state TEXT NOT NULL CHECK(consent_state IN ('pending','shared','declined','revoked','cancelled')),
 version INTEGER NOT NULL DEFAULT 1 CHECK(version>0),
 created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL,
 consent_at TEXT,
 CHECK(client_id<>author_id),
 CHECK(physician_email<>dietitian_email),
 CHECK(consent_state NOT IN ('shared','revoked') OR consent_at IS NOT NULL),
 UNIQUE(id,client_id)
);
CREATE INDEX condition_pathways_client ON condition_pathways(client_id,updated_at);
CREATE TABLE condition_pathway_checkins (
 id TEXT PRIMARY KEY NOT NULL,
 pathway_id TEXT NOT NULL,
 client_id TEXT NOT NULL,
 observations TEXT NOT NULL CHECK(length(observations) BETWEEN 2 AND 1500),
 questions TEXT NOT NULL CHECK(length(questions)<=1500),
 context TEXT NOT NULL CHECK(length(context)<=1500),
 state TEXT NOT NULL DEFAULT 'shared' CHECK(state IN ('shared','withdrawn')),
 version INTEGER NOT NULL DEFAULT 1 CHECK(version>0),
 created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL,
 FOREIGN KEY(pathway_id,client_id) REFERENCES condition_pathways(id,client_id) ON DELETE CASCADE
);
CREATE INDEX condition_checkins_pathway ON condition_pathway_checkins(pathway_id,created_at);
CREATE INDEX condition_checkins_client ON condition_pathway_checkins(client_id);
CREATE TRIGGER condition_pathways_insert_barrier BEFORE INSERT ON condition_pathways
WHEN EXISTS(SELECT 1 FROM account_deletions WHERE user_id IN (NEW.client_id,NEW.author_id))
BEGIN SELECT RAISE(ABORT,'account deletion write barrier'); END;
CREATE TRIGGER condition_pathways_update_barrier BEFORE UPDATE ON condition_pathways
WHEN EXISTS(SELECT 1 FROM account_deletions WHERE user_id IN (NEW.client_id,NEW.author_id,OLD.client_id,OLD.author_id))
BEGIN SELECT RAISE(ABORT,'account deletion write barrier'); END;
CREATE TRIGGER condition_checkins_insert_barrier BEFORE INSERT ON condition_pathway_checkins
WHEN EXISTS(SELECT 1 FROM account_deletions WHERE user_id=NEW.client_id)
BEGIN SELECT RAISE(ABORT,'account deletion write barrier'); END;
CREATE TRIGGER condition_checkins_update_barrier BEFORE UPDATE ON condition_pathway_checkins
WHEN EXISTS(SELECT 1 FROM account_deletions WHERE user_id IN (NEW.client_id,OLD.client_id))
BEGIN SELECT RAISE(ABORT,'account deletion write barrier'); END;
