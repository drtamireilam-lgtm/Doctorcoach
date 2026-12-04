-- Patient-authored feedback tied to an approved plan, not an automated plan change.
CREATE TABLE nutrition_plan_followups (
 id TEXT PRIMARY KEY NOT NULL, client_id TEXT NOT NULL, dietitian_email TEXT NOT NULL,
 plan_id TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('read','question','change','checkin')),
 goal TEXT, experience TEXT CHECK(experience IN ('comfortable','mixed','difficult','not-reported')),
 note TEXT NOT NULL CHECK(length(note)<=2000), state TEXT NOT NULL CHECK(state IN ('pending','reviewed','withdrawn')),
 version INTEGER NOT NULL DEFAULT 1 CHECK(version>0), created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
 reviewer_id TEXT, response TEXT, reviewed_at TEXT, withdrawn_at TEXT,
 CHECK((reviewer_id IS NULL AND response IS NULL AND reviewed_at IS NULL) OR (reviewer_id IS NOT NULL AND reviewer_id<>client_id AND response IS NOT NULL AND reviewed_at IS NOT NULL)),
 CHECK((state='pending' AND reviewed_at IS NULL AND withdrawn_at IS NULL) OR (state='reviewed' AND reviewed_at IS NOT NULL AND withdrawn_at IS NULL) OR (state='withdrawn' AND withdrawn_at IS NOT NULL))
);
CREATE INDEX nutrition_plan_followups_client ON nutrition_plan_followups(client_id,created_at);
CREATE INDEX nutrition_plan_followups_queue ON nutrition_plan_followups(dietitian_email,state,client_id);
CREATE UNIQUE INDEX nutrition_plan_followups_read ON nutrition_plan_followups(client_id,plan_id) WHERE kind='read' AND state<>'withdrawn';
CREATE TRIGGER nutrition_plan_followups_insert_barrier BEFORE INSERT ON nutrition_plan_followups
WHEN EXISTS(SELECT 1 FROM account_deletions WHERE user_id IN (NEW.client_id,NEW.reviewer_id))
BEGIN SELECT RAISE(ABORT,'account deletion write barrier'); END;
CREATE TRIGGER nutrition_plan_followups_update_barrier BEFORE UPDATE ON nutrition_plan_followups
WHEN EXISTS(SELECT 1 FROM account_deletions WHERE user_id IN (OLD.client_id,NEW.client_id,NEW.reviewer_id))
BEGIN SELECT RAISE(ABORT,'account deletion write barrier'); END;
CREATE TRIGGER nutrition_plan_followups_transition BEFORE UPDATE ON nutrition_plan_followups
WHEN NEW.id<>OLD.id OR NEW.client_id<>OLD.client_id OR NEW.dietitian_email<>OLD.dietitian_email OR NEW.plan_id<>OLD.plan_id OR NEW.kind<>OLD.kind OR NEW.goal IS NOT OLD.goal OR NEW.experience IS NOT OLD.experience OR NEW.note<>OLD.note OR NEW.created_at<>OLD.created_at OR NEW.version<>OLD.version+1 OR NOT ((OLD.state='pending' AND NEW.state='reviewed') OR (OLD.state<>'withdrawn' AND NEW.state='withdrawn' AND NEW.reviewer_id IS OLD.reviewer_id AND NEW.response IS OLD.response AND NEW.reviewed_at IS OLD.reviewed_at))
BEGIN SELECT RAISE(ABORT,'invalid nutrition followup transition'); END;

-- Manually recorded observations, not a diagnostic or reference-range engine.
CREATE TABLE medical_lab_records (
 id TEXT PRIMARY KEY NOT NULL, client_id TEXT NOT NULL, analyte TEXT NOT NULL, day TEXT NOT NULL,
 numeric_value REAL, text_value TEXT, unit TEXT NOT NULL, source_note TEXT NOT NULL,
 version INTEGER NOT NULL DEFAULT 1 CHECK(version>0), created_at TEXT NOT NULL,
 state TEXT NOT NULL CHECK(state IN ('pending','reviewed','withdrawn')),
 reviewer_id TEXT, review_note TEXT, reviewed_at TEXT, withdrawn_at TEXT,
 CHECK((numeric_value IS NOT NULL AND text_value IS NULL AND length(unit)>0) OR (numeric_value IS NULL AND text_value IS NOT NULL)),
 CHECK((reviewer_id IS NULL AND review_note IS NULL AND reviewed_at IS NULL) OR (reviewer_id IS NOT NULL AND reviewer_id<>client_id AND review_note IS NOT NULL AND reviewed_at IS NOT NULL)),
 CHECK((state='pending' AND reviewed_at IS NULL AND withdrawn_at IS NULL) OR (state='reviewed' AND reviewed_at IS NOT NULL AND withdrawn_at IS NULL) OR (state='withdrawn' AND withdrawn_at IS NOT NULL))
);
CREATE INDEX medical_lab_records_client ON medical_lab_records(client_id,day,created_at);
CREATE INDEX medical_lab_records_queue ON medical_lab_records(state,client_id,day);
CREATE TRIGGER medical_lab_records_insert_barrier BEFORE INSERT ON medical_lab_records
WHEN EXISTS(SELECT 1 FROM account_deletions WHERE user_id IN (NEW.client_id,NEW.reviewer_id))
BEGIN SELECT RAISE(ABORT,'account deletion write barrier'); END;
CREATE TRIGGER medical_lab_records_update_barrier BEFORE UPDATE ON medical_lab_records
WHEN EXISTS(SELECT 1 FROM account_deletions WHERE user_id IN (OLD.client_id,NEW.client_id,NEW.reviewer_id))
BEGIN SELECT RAISE(ABORT,'account deletion write barrier'); END;
CREATE TRIGGER medical_lab_records_transition BEFORE UPDATE ON medical_lab_records
WHEN NEW.id<>OLD.id OR NEW.client_id<>OLD.client_id OR NEW.analyte<>OLD.analyte OR NEW.day<>OLD.day OR NEW.numeric_value IS NOT OLD.numeric_value OR NEW.text_value IS NOT OLD.text_value OR NEW.unit<>OLD.unit OR NEW.source_note<>OLD.source_note OR NEW.created_at<>OLD.created_at OR NEW.version<>OLD.version+1 OR NOT ((OLD.state='pending' AND NEW.state='reviewed') OR (OLD.state<>'withdrawn' AND NEW.state='withdrawn' AND NEW.reviewer_id IS OLD.reviewer_id AND NEW.review_note IS OLD.review_note AND NEW.reviewed_at IS OLD.reviewed_at))
BEGIN SELECT RAISE(ABORT,'invalid medical result transition'); END;
