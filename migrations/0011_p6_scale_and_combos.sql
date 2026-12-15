-- P6-A: Thumbnails, unified combo kinds (rod_reel / full_set), receipt pruning, and scaling indexes.
ALTER TABLE media ADD COLUMN thumb_object_key TEXT;
CREATE UNIQUE INDEX uq_media_thumb_key ON media(thumb_object_key) WHERE thumb_object_key IS NOT NULL;

-- Replace the four media cleanup triggers in-place so both original and thumbnail R2 objects stay protected and get cleaned up atomically.
DROP TRIGGER initial_media_cover;
CREATE TRIGGER initial_media_cover AFTER INSERT ON media_links
BEGIN
  DELETE FROM media_cleanup WHERE object_key IN (
    SELECT object_key FROM media WHERE id = NEW.media_id
    UNION
    SELECT thumb_object_key FROM media WHERE id = NEW.media_id AND thumb_object_key IS NOT NULL
  );
  UPDATE groups SET cover_media_link_id = NEW.id WHERE id = NEW.group_id AND cover_media_link_id IS NULL;
  UPDATE markers SET thumbnail_media_id = NEW.media_id WHERE id = NEW.marker_id AND thumbnail_media_id IS NULL;
  UPDATE media_links SET role = 'main' WHERE id = NEW.id AND NEW.equipment_id IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM media_links WHERE equipment_id = NEW.equipment_id AND role = 'main');
END;

DROP TRIGGER enqueue_removed_media;
CREATE TRIGGER enqueue_removed_media AFTER DELETE ON media
BEGIN
  INSERT INTO media_cleanup(object_key, media_id, ready_at) VALUES(OLD.object_key, OLD.id, 0)
    ON CONFLICT(object_key) DO UPDATE SET ready_at = 0;
  INSERT INTO media_cleanup(object_key, media_id, ready_at)
    SELECT k, OLD.id, 0 FROM (SELECT OLD.thumb_object_key k WHERE OLD.thumb_object_key IS NOT NULL) WHERE 1
    ON CONFLICT(object_key) DO UPDATE SET ready_at = 0;
END;

DROP TRIGGER retain_initial_marker_thumbnail;
CREATE TRIGGER retain_initial_marker_thumbnail AFTER INSERT ON markers
WHEN NEW.thumbnail_media_id IS NOT NULL
BEGIN
  DELETE FROM media_cleanup WHERE object_key IN (
    SELECT object_key FROM media WHERE id = NEW.thumbnail_media_id
    UNION
    SELECT thumb_object_key FROM media WHERE id = NEW.thumbnail_media_id AND thumb_object_key IS NOT NULL
  );
END;

DROP TRIGGER retain_marker_thumbnail;
CREATE TRIGGER retain_marker_thumbnail AFTER UPDATE OF thumbnail_media_id ON markers
WHEN NEW.thumbnail_media_id IS NOT NULL
BEGIN
  DELETE FROM media_cleanup WHERE object_key IN (
    SELECT object_key FROM media WHERE id = NEW.thumbnail_media_id
    UNION
    SELECT thumb_object_key FROM media WHERE id = NEW.thumbnail_media_id AND thumb_object_key IS NOT NULL
  );
END;

ALTER TABLE loadouts ADD COLUMN kind TEXT NOT NULL DEFAULT 'full_set' CHECK (kind IN ('rod_reel', 'full_set'));

ALTER TABLE request_receipts ADD COLUMN created_at INTEGER NOT NULL DEFAULT 0;
CREATE INDEX idx_request_receipts_created ON request_receipts(created_at);

CREATE INDEX idx_catches_occurred_id ON catches(occurred_at DESC, id);
CREATE INDEX idx_markers_active_created ON markers(removed_at, created_at DESC, id);
CREATE INDEX idx_equipment_active_title ON equipment(removed_at, title, id);
CREATE INDEX idx_techniques_created ON techniques(created_at DESC, name);
