-- General professional education, never linked to a patient record.
CREATE TABLE nutrition_knowledge (
 id TEXT PRIMARY KEY NOT NULL,
 previous_id TEXT UNIQUE REFERENCES nutrition_knowledge(id),
 physician_email TEXT NOT NULL,
 dietitian_email TEXT NOT NULL,
 author_id TEXT NOT NULL,
 author_role TEXT NOT NULL CHECK(author_role IN ('physician','dietitian')),
 reviewer_id TEXT,
 reviewer_role TEXT CHECK(reviewer_role IN ('physician','dietitian')),
 title TEXT NOT NULL CHECK(length(title) BETWEEN 2 AND 160),
 topic TEXT NOT NULL CHECK(topic IN ('general','food-literacy','appointments','condition-education','other')),
 body TEXT NOT NULL CHECK(length(body) BETWEEN 2 AND 8000),
 sources TEXT NOT NULL CHECK(length(sources) BETWEEN 2 AND 1500),
 state TEXT NOT NULL DEFAULT 'draft' CHECK(state IN ('draft','approved','published','withdrawn')),
 version INTEGER NOT NULL DEFAULT 1 CHECK(version>0),
 created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL,
 reviewed_at TEXT,
 publisher_id TEXT,
 publisher_role TEXT CHECK(publisher_role IN ('physician','dietitian')),
 withdrawer_id TEXT,
 withdrawer_role TEXT CHECK(withdrawer_role IN ('physician','dietitian')),
 published_at TEXT,
 withdrawn_at TEXT,
 CHECK(physician_email<>dietitian_email),
 CHECK(reviewer_id IS NULL OR reviewer_id<>author_id),
 CHECK(reviewer_role IS NULL OR reviewer_role<>author_role),
 CHECK(state='draft' OR (reviewer_id IS NOT NULL AND reviewer_role IS NOT NULL AND reviewed_at IS NOT NULL)),
 CHECK(state NOT IN ('published','withdrawn') OR (published_at IS NOT NULL AND publisher_id IS NOT NULL AND publisher_role IS NOT NULL)),
 CHECK(state<>'withdrawn' OR (withdrawn_at IS NOT NULL AND withdrawer_id IS NOT NULL AND withdrawer_role IS NOT NULL))
);
CREATE INDEX nutrition_knowledge_pair ON nutrition_knowledge(physician_email,dietitian_email,state,updated_at);
-- The published text and its signoff remain immutable even after withdrawal.
CREATE TRIGGER nutrition_knowledge_immutable BEFORE UPDATE ON nutrition_knowledge
WHEN OLD.state IN ('published','withdrawn') AND (
 NEW.title<>OLD.title OR NEW.topic<>OLD.topic OR NEW.body<>OLD.body OR NEW.sources<>OLD.sources
 OR NEW.author_id<>OLD.author_id OR NEW.author_role<>OLD.author_role
 OR NEW.physician_email<>OLD.physician_email OR NEW.dietitian_email<>OLD.dietitian_email
 OR NEW.reviewer_id IS NOT OLD.reviewer_id OR NEW.reviewer_role IS NOT OLD.reviewer_role
 OR NEW.reviewed_at IS NOT OLD.reviewed_at OR NEW.published_at IS NOT OLD.published_at
 OR NEW.publisher_id IS NOT OLD.publisher_id OR NEW.publisher_role IS NOT OLD.publisher_role
 OR NEW.previous_id IS NOT OLD.previous_id OR NEW.id<>OLD.id OR NEW.created_at<>OLD.created_at
 OR OLD.state='withdrawn' OR NEW.state<>'withdrawn')
BEGIN SELECT RAISE(ABORT,'published knowledge is immutable'); END;
