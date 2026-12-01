-- Additive medical document review history; existing documents start pending.
CREATE TABLE document_review_events (
  id TEXT PRIMARY KEY NOT NULL,
  document_id TEXT NOT NULL REFERENCES private_documents(id) ON DELETE CASCADE,
  version INTEGER NOT NULL CHECK (version > 0),
  state TEXT NOT NULL CHECK (state IN ('in_review','reviewed')),
  reviewer_id TEXT NOT NULL,
  reviewer_name TEXT NOT NULL,
  shared_note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  CHECK (length(shared_note) <= 4000)
);
CREATE UNIQUE INDEX document_review_version ON document_review_events(document_id,version);
