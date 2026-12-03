-- Private, explicit patient/dietitian exchanges. No clinical decision or automated delivery.
CREATE TABLE nutrition_exchanges (
 id TEXT PRIMARY KEY NOT NULL,
 client_id TEXT NOT NULL,
 dietitian_email TEXT NOT NULL,
 author_id TEXT NOT NULL,
 author_role TEXT NOT NULL CHECK(author_role IN ('patient','dietitian')),
 kind TEXT NOT NULL CHECK(kind IN ('question','checkin','feedback')),
 prompt TEXT NOT NULL CHECK(length(prompt) BETWEEN 2 AND 2000),
 due_day TEXT,
 response TEXT CHECK(response IS NULL OR length(response) BETWEEN 2 AND 2000),
 responder_id TEXT,
 feedback_choice TEXT CHECK(feedback_choice IN ('helpful','needs-clarification','not-applicable')),
 state TEXT NOT NULL DEFAULT 'open' CHECK(state IN ('open','answered','closed','withdrawn')),
 version INTEGER NOT NULL DEFAULT 1 CHECK(version>0),
 created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL,
 responded_at TEXT,
 closed_at TEXT,
 withdrawn_at TEXT,
 CHECK((author_role='patient' AND author_id=client_id) OR (author_role='dietitian' AND author_id<>client_id)),
 CHECK((kind='question' AND author_role='patient') OR (kind='checkin' AND author_role='dietitian') OR kind='feedback'),
 CHECK(due_day IS NULL OR author_role='dietitian'),
 CHECK((response IS NULL AND responder_id IS NULL AND responded_at IS NULL) OR
       (response IS NOT NULL AND responder_id IS NOT NULL AND responded_at IS NOT NULL AND responder_id<>author_id AND ((author_role='patient' AND responder_id<>client_id) OR (author_role='dietitian' AND responder_id=client_id)))),
 CHECK(state<>'open' OR response IS NULL),
 CHECK(state<>'answered' OR response IS NOT NULL),
 CHECK(state<>'closed' OR closed_at IS NOT NULL),
 CHECK(state<>'withdrawn' OR withdrawn_at IS NOT NULL),
 CHECK((kind<>'feedback' AND feedback_choice IS NULL) OR (kind='feedback' AND (
   (author_role='patient' AND feedback_choice IS NOT NULL) OR
   (author_role='dietitian' AND ((response IS NULL AND feedback_choice IS NULL) OR (response IS NOT NULL AND feedback_choice IS NOT NULL)))
  )))
);
CREATE INDEX nutrition_exchanges_client ON nutrition_exchanges(client_id,updated_at);
CREATE INDEX nutrition_exchanges_dietitian ON nutrition_exchanges(dietitian_email,state,client_id);
CREATE TRIGGER nutrition_exchanges_insert_barrier BEFORE INSERT ON nutrition_exchanges
WHEN EXISTS(SELECT 1 FROM account_deletions WHERE user_id IN (NEW.client_id,NEW.author_id,NEW.responder_id))
BEGIN SELECT RAISE(ABORT,'account deletion write barrier'); END;
CREATE TRIGGER nutrition_exchanges_update_barrier BEFORE UPDATE ON nutrition_exchanges
WHEN EXISTS(SELECT 1 FROM account_deletions WHERE user_id IN (NEW.client_id,OLD.client_id)) OR (EXISTS(SELECT 1 FROM account_deletions WHERE user_id IN (NEW.author_id,NEW.responder_id,OLD.author_id,OLD.responder_id)) AND NOT (NEW.state='withdrawn' AND OLD.state<>'withdrawn' AND NEW.id=OLD.id AND NEW.client_id=OLD.client_id AND NEW.dietitian_email=OLD.dietitian_email AND NEW.author_id=OLD.author_id AND NEW.author_role=OLD.author_role AND NEW.kind=OLD.kind AND NEW.prompt=OLD.prompt AND NEW.due_day IS OLD.due_day AND NEW.response IS OLD.response AND NEW.responder_id IS OLD.responder_id AND NEW.feedback_choice IS OLD.feedback_choice AND NEW.created_at=OLD.created_at AND NEW.responded_at IS OLD.responded_at AND NEW.closed_at IS OLD.closed_at AND NEW.version=OLD.version+1))
BEGIN SELECT RAISE(ABORT,'account deletion write barrier'); END;
