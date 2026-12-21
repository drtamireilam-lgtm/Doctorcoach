-- Dedicated isolated-LAB pin registry. No self-enrollment HTTP route.
-- One reviewed public key per owner and one owner per canonical key.
CREATE TABLE activity_steps_enrollments (
  id TEXT NOT NULL UNIQUE,
  owner_id TEXT PRIMARY KEY NOT NULL,
  session_hash TEXT NOT NULL CHECK(length(session_hash)=64),
  connection_id TEXT NOT NULL,
  generation TEXT NOT NULL,
  platform TEXT NOT NULL CHECK(platform IN ('healthkit','health_connect')),
  public_x TEXT NOT NULL CHECK(length(public_x)=43),
  public_y TEXT NOT NULL CHECK(length(public_y)=43),
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL CHECK(expires_at>created_at AND expires_at<=created_at+3600000),
  UNIQUE(public_x,public_y)
);
ALTER TABLE activity_background_grants ADD COLUMN enrollment_id TEXT;

-- Existing grants have never been authorized by the registry. Fail closed on
-- migration rather than upgrading old capabilities implicitly.
DELETE FROM activity_background_grants;

-- Rotation/registration consumes the exact source version (not the observed
-- revision) and invalidates any previously active grant atomically.
CREATE TRIGGER activity_steps_enrollment_insert AFTER INSERT ON activity_steps_enrollments
BEGIN
  DELETE FROM activity_background_grants WHERE owner_id=NEW.owner_id;
  UPDATE activity_connections SET version=version+1
    WHERE owner_id=NEW.owner_id AND id=NEW.connection_id AND generation=NEW.generation;
END;
CREATE TRIGGER activity_steps_enrollment_rotate AFTER UPDATE ON activity_steps_enrollments
BEGIN
  DELETE FROM activity_background_grants WHERE owner_id IN (OLD.owner_id,NEW.owner_id);
  UPDATE activity_connections SET version=version+1
    WHERE owner_id=NEW.owner_id AND id=NEW.connection_id AND generation=NEW.generation;
END;
CREATE TRIGGER activity_steps_enrollment_delete AFTER DELETE ON activity_steps_enrollments
BEGIN
  DELETE FROM activity_background_grants WHERE owner_id=OLD.owner_id AND enrollment_id=OLD.id;
END;
CREATE TRIGGER activity_steps_enrollment_source_change AFTER UPDATE OF owner_id,generation,platform,enabled,status ON activity_connections
WHEN NEW.owner_id<>OLD.owner_id OR NEW.generation<>OLD.generation OR NEW.platform<>OLD.platform OR NEW.enabled<>1 OR NEW.status<>'connected'
BEGIN
  DELETE FROM activity_steps_enrollments WHERE owner_id=OLD.owner_id AND connection_id=OLD.id;
  -- Invalidate pending, not-yet-consumed operator approvals even if a direct
  -- status change is later reversed. Ordinary API updates already bump version.
  UPDATE activity_connections SET version=version+1 WHERE id=NEW.id AND version=OLD.version;
END;
CREATE TRIGGER activity_steps_enrollment_source_delete AFTER DELETE ON activity_connections
BEGIN
  DELETE FROM activity_steps_enrollments WHERE owner_id=OLD.owner_id AND connection_id=OLD.id;
END;
CREATE TRIGGER activity_steps_enrollment_consent_insert AFTER INSERT ON user_consents
WHEN NEW.consent_id IN ('terms','privacy','health','team')
BEGIN
  DELETE FROM activity_steps_enrollments WHERE owner_id=NEW.user_id;
  -- Reconsent must not restore a pending approval signed before withdrawal.
  UPDATE activity_connections SET version=version+1 WHERE owner_id=NEW.user_id AND enabled=1;
END;
CREATE TRIGGER activity_steps_enrollment_consent_update AFTER UPDATE ON user_consents
WHEN OLD.consent_id IN ('terms','privacy','health','team') OR NEW.consent_id IN ('terms','privacy','health','team')
BEGIN
  DELETE FROM activity_steps_enrollments WHERE owner_id IN (OLD.user_id,NEW.user_id);
  UPDATE activity_connections SET version=version+1 WHERE owner_id IN (OLD.user_id,NEW.user_id) AND enabled=1;
END;
CREATE TRIGGER activity_steps_enrollment_consent_delete AFTER DELETE ON user_consents
WHEN OLD.consent_id IN ('terms','privacy','health','team')
BEGIN
  DELETE FROM activity_steps_enrollments WHERE owner_id=OLD.user_id;
  UPDATE activity_connections SET version=version+1 WHERE owner_id=OLD.user_id AND enabled=1;
END;
