-- Dedicated LAB steps workstream. A single rotating credential per owner.
-- No raw credential, health sample, provider token, or email is stored here.
CREATE TABLE activity_background_grants (
  owner_id TEXT PRIMARY KEY NOT NULL,
  token_hash TEXT UNIQUE NOT NULL CHECK(length(token_hash)=64),
  session_hash TEXT NOT NULL CHECK(length(session_hash)=64),
  connection_id TEXT NOT NULL,
  generation TEXT NOT NULL,
  platform TEXT NOT NULL CHECK(platform IN ('healthkit','health_connect')),
  consent_revision TEXT NOT NULL CHECK(consent_revision='steps-background-v1'),
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL CHECK(expires_at>=created_at)
);

-- A source transition must never make an old grant usable again, even after
-- reconnect or a subsequent successful foreground read.
CREATE TRIGGER activity_background_source_change AFTER UPDATE OF owner_id,generation,platform,enabled,status ON activity_connections
WHEN NEW.owner_id<>OLD.owner_id OR NEW.generation<>OLD.generation OR NEW.platform<>OLD.platform OR NEW.enabled<>1 OR NEW.status<>'connected'
BEGIN
  DELETE FROM activity_background_grants WHERE owner_id=OLD.owner_id AND connection_id=OLD.id;
END;
CREATE TRIGGER activity_background_source_delete AFTER DELETE ON activity_connections
BEGIN
  DELETE FROM activity_background_grants WHERE owner_id=OLD.owner_id AND connection_id=OLD.id;
END;
-- Reconsent cannot resurrect a grant that existed before the consent change.
-- Conservative: any new/modified/deleted relevant consent requires a new grant.
CREATE TRIGGER activity_background_consent_insert AFTER INSERT ON user_consents
WHEN NEW.consent_id IN ('terms','privacy','health','team')
BEGIN
  DELETE FROM activity_background_grants WHERE owner_id=NEW.user_id;
END;
CREATE TRIGGER activity_background_consent_update AFTER UPDATE ON user_consents
WHEN OLD.consent_id IN ('terms','privacy','health','team') OR NEW.consent_id IN ('terms','privacy','health','team')
BEGIN
  DELETE FROM activity_background_grants WHERE owner_id IN (OLD.user_id,NEW.user_id);
END;
CREATE TRIGGER activity_background_consent_delete AFTER DELETE ON user_consents
WHEN OLD.consent_id IN ('terms','privacy','health','team')
BEGIN
  DELETE FROM activity_background_grants WHERE owner_id=OLD.user_id;
END;
