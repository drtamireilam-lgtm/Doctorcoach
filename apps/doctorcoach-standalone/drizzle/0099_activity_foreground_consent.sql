-- Retire in-flight foreground reads when a required consent changes.
-- No grants, background scheduling or existing records are introduced here.
CREATE TRIGGER IF NOT EXISTS activity_foreground_consent_insert AFTER INSERT ON user_consents
WHEN NEW.consent_id IN ('terms','privacy','health','team')
BEGIN
  UPDATE activity_connections SET version=version+1 WHERE owner_id=NEW.user_id AND enabled=1;
END;
CREATE TRIGGER IF NOT EXISTS activity_foreground_consent_update AFTER UPDATE ON user_consents
WHEN OLD.consent_id IN ('terms','privacy','health','team') OR NEW.consent_id IN ('terms','privacy','health','team')
BEGIN
  UPDATE activity_connections SET version=version+1 WHERE owner_id IN (OLD.user_id,NEW.user_id) AND enabled=1;
END;
CREATE TRIGGER IF NOT EXISTS activity_foreground_consent_delete AFTER DELETE ON user_consents
WHEN OLD.consent_id IN ('terms','privacy','health','team')
BEGIN
  UPDATE activity_connections SET version=version+1 WHERE owner_id=OLD.user_id AND enabled=1;
END;
