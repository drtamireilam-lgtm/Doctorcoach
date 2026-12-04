-- Immutable professional review proposal, patient-controlled disclosure and second professional sign-off.
CREATE TABLE joint_care_reviews (
 id TEXT PRIMARY KEY NOT NULL, client_id TEXT NOT NULL, author_id TEXT NOT NULL,
 author_role TEXT NOT NULL CHECK(author_role IN ('physician','dietitian')),
 physician_email TEXT NOT NULL, dietitian_email TEXT NOT NULL,
 title TEXT NOT NULL CHECK(length(title) BETWEEN 2 AND 180), period_from TEXT NOT NULL, period_to TEXT NOT NULL,
 meeting_day TEXT, next_review_day TEXT, summary TEXT NOT NULL CHECK(length(summary) BETWEEN 2 AND 3000),
 next_steps TEXT NOT NULL CHECK(length(next_steps)<=2000),
 state TEXT NOT NULL CHECK(state IN ('pending','shared','published','declined','revoked','cancelled')),
 version INTEGER NOT NULL DEFAULT 1 CHECK(version>0), created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
 consent_at TEXT, reviewer_id TEXT, reviewer_role TEXT CHECK(reviewer_role IN ('physician','dietitian')), reviewed_at TEXT, closed_at TEXT,
 CHECK(author_id<>client_id AND physician_email<>dietitian_email AND period_from<=period_to),
 CHECK((reviewer_id IS NULL AND reviewer_role IS NULL AND reviewed_at IS NULL) OR (reviewer_id IS NOT NULL AND reviewer_id<>author_id AND reviewer_id<>client_id AND reviewer_role IS NOT NULL AND reviewer_role<>author_role AND reviewed_at IS NOT NULL)),
 CHECK((state='pending' AND consent_at IS NULL AND reviewed_at IS NULL AND closed_at IS NULL) OR (state='shared' AND consent_at IS NOT NULL AND reviewed_at IS NULL AND closed_at IS NULL) OR (state='published' AND consent_at IS NOT NULL AND reviewed_at IS NOT NULL AND closed_at IS NULL) OR (state='declined' AND consent_at IS NULL AND reviewed_at IS NULL AND closed_at IS NOT NULL) OR (state='revoked' AND consent_at IS NOT NULL AND closed_at IS NOT NULL) OR (state='cancelled' AND closed_at IS NOT NULL)),
 CHECK(reviewed_at IS NULL OR consent_at IS NOT NULL)
);
CREATE INDEX joint_care_reviews_client ON joint_care_reviews(client_id,created_at);
CREATE INDEX joint_care_reviews_queue ON joint_care_reviews(physician_email,dietitian_email,state,client_id);
CREATE TRIGGER joint_care_reviews_insert_barrier BEFORE INSERT ON joint_care_reviews
WHEN EXISTS(SELECT 1 FROM account_deletions WHERE user_id IN (NEW.client_id,NEW.author_id,NEW.reviewer_id))
BEGIN SELECT RAISE(ABORT,'account deletion write barrier'); END;
CREATE TRIGGER joint_care_reviews_update_barrier BEFORE UPDATE ON joint_care_reviews
WHEN EXISTS(SELECT 1 FROM account_deletions WHERE user_id IN (NEW.client_id,NEW.author_id,NEW.reviewer_id,OLD.reviewer_id))
BEGIN SELECT RAISE(ABORT,'account deletion write barrier'); END;
CREATE TRIGGER joint_care_reviews_transition BEFORE UPDATE ON joint_care_reviews
WHEN NEW.id<>OLD.id OR NEW.client_id<>OLD.client_id OR NEW.author_id<>OLD.author_id OR NEW.author_role<>OLD.author_role OR NEW.physician_email<>OLD.physician_email OR NEW.dietitian_email<>OLD.dietitian_email OR NEW.title<>OLD.title OR NEW.period_from<>OLD.period_from OR NEW.period_to<>OLD.period_to OR NEW.meeting_day IS NOT OLD.meeting_day OR NEW.next_review_day IS NOT OLD.next_review_day OR NEW.summary<>OLD.summary OR NEW.next_steps<>OLD.next_steps OR NEW.created_at<>OLD.created_at OR NEW.version<>OLD.version+1 OR NOT (
 (OLD.state='pending' AND NEW.state IN ('shared','declined','cancelled') AND NEW.reviewer_id IS OLD.reviewer_id AND NEW.reviewer_role IS OLD.reviewer_role AND NEW.reviewed_at IS OLD.reviewed_at AND (NEW.state='shared' OR NEW.consent_at IS OLD.consent_at)) OR
 (OLD.state='shared' AND NEW.state='published' AND NEW.consent_at IS OLD.consent_at) OR
 (OLD.state IN ('shared','published') AND NEW.state IN ('revoked','cancelled') AND NEW.consent_at IS OLD.consent_at AND NEW.reviewer_id IS OLD.reviewer_id AND NEW.reviewer_role IS OLD.reviewer_role AND NEW.reviewed_at IS OLD.reviewed_at))
BEGIN SELECT RAISE(ABORT,'invalid joint review transition'); END;
