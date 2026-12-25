-- Isolated LAB only. A release may arrive before the signed issuance.
-- Store only an opaque SHA-256 digest and bounded expiry, never owner, session,
-- source, raw capability, account metadata or a step observation.
CREATE TABLE activity_steps_release_cancellations (
  token_hash TEXT PRIMARY KEY NOT NULL CHECK(length(token_hash)=64 AND token_hash NOT GLOB '*[^0-9a-f]*'),
  expires_at INTEGER NOT NULL CHECK(typeof(expires_at)='integer' AND expires_at>0)
);
CREATE INDEX activity_steps_release_cancellations_expiry
  ON activity_steps_release_cancellations(expires_at);
