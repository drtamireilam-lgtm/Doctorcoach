-- Two-professional handoffs. No automatic sharing of medical or nutrition files.
CREATE TABLE coordinated_care_referrals (
 id TEXT PRIMARY KEY NOT NULL,
 client_id TEXT NOT NULL,
 sender_id TEXT NOT NULL,
 sender_email TEXT NOT NULL,
 recipient_email TEXT NOT NULL,
 direction TEXT NOT NULL CHECK(direction IN ('physician-to-dietitian','dietitian-to-physician')),
 category TEXT NOT NULL DEFAULT 'general' CHECK(category IN ('general','sports-nutrition','medical-nutrition','food-tolerance','follow-up')),
 summary TEXT NOT NULL CHECK(length(summary) BETWEEN 2 AND 3000),
 question TEXT NOT NULL CHECK(length(question) BETWEEN 2 AND 1000),
 state TEXT NOT NULL CHECK(state IN ('awaiting-consent','shared','completed','declined','revoked')),
 version INTEGER NOT NULL DEFAULT 1 CHECK(version>0),
 created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL,
 consent_at TEXT,
 CHECK(sender_email<>recipient_email),
 CHECK(client_id<>sender_id),
 CHECK(state NOT IN ('shared','completed') OR consent_at IS NOT NULL)
);
CREATE INDEX coordinated_referrals_client ON coordinated_care_referrals(client_id,updated_at);
CREATE TRIGGER coordinated_referrals_insert_barrier BEFORE INSERT ON coordinated_care_referrals
WHEN EXISTS(SELECT 1 FROM account_deletions WHERE user_id IN (NEW.client_id,NEW.sender_id))
BEGIN SELECT RAISE(ABORT,'account deletion write barrier'); END;
CREATE TRIGGER coordinated_referrals_update_barrier BEFORE UPDATE ON coordinated_care_referrals
WHEN EXISTS(SELECT 1 FROM account_deletions WHERE user_id IN (NEW.client_id,NEW.sender_id,OLD.client_id,OLD.sender_id))
BEGIN SELECT RAISE(ABORT,'account deletion write barrier'); END;
