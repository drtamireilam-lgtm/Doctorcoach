-- Human-authored review of a specific patient journal revision; never overwrite the journal.
CREATE TABLE nutrition_journal_reviews (
 id TEXT PRIMARY KEY NOT NULL,
 client_id TEXT NOT NULL,
 dietitian_email TEXT NOT NULL,
 reviewer_id TEXT NOT NULL CHECK(reviewer_id<>client_id),
 record_id TEXT NOT NULL,
 record_version INTEGER NOT NULL CHECK(record_version>0),
 day TEXT NOT NULL,
 note TEXT NOT NULL CHECK(length(note) BETWEEN 2 AND 2000),
 created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX nutrition_journal_reviews_version ON nutrition_journal_reviews(client_id,dietitian_email,record_id,record_version);
CREATE INDEX nutrition_journal_reviews_client ON nutrition_journal_reviews(client_id,day);
CREATE TRIGGER nutrition_journal_reviews_insert_barrier BEFORE INSERT ON nutrition_journal_reviews
WHEN EXISTS(SELECT 1 FROM account_deletions WHERE user_id IN (NEW.client_id,NEW.reviewer_id))
BEGIN SELECT RAISE(ABORT,'account deletion write barrier'); END;
CREATE TRIGGER nutrition_journal_reviews_immutable BEFORE UPDATE ON nutrition_journal_reviews
BEGIN SELECT RAISE(ABORT,'nutrition journal reviews are immutable'); END;
