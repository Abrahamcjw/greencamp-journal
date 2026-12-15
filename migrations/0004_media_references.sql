-- Group cover is a link, not a second independent reference to a file.
ALTER TABLE groups ADD COLUMN cover_media_link_id TEXT REFERENCES media_links(id) ON DELETE SET NULL;
CREATE INDEX idx_groups_cover ON groups(cover_media_link_id);
CREATE UNIQUE INDEX uq_group_media ON media_links(group_id, media_id, coalesce(marker_id, '')) WHERE group_id IS NOT NULL;
CREATE UNIQUE INDEX uq_equipment_media ON media_links(equipment_id, media_id) WHERE equipment_id IS NOT NULL;

-- Durable R2 cleanup tasks: ready_at=0 means delete now; future values reserve an upload.
CREATE TABLE media_cleanup (
  object_key TEXT PRIMARY KEY NOT NULL,
  media_id TEXT NOT NULL,
  ready_at INTEGER NOT NULL
) STRICT;
CREATE INDEX idx_media_cleanup_ready ON media_cleanup(ready_at);
CREATE INDEX idx_media_cleanup_id ON media_cleanup(media_id, ready_at);

CREATE TRIGGER valid_group_cover BEFORE UPDATE OF cover_media_link_id ON groups
WHEN NEW.cover_media_link_id IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM media_links WHERE id=NEW.cover_media_link_id AND group_id=NEW.id
)
BEGIN SELECT RAISE(ABORT, 'cover must belong to group'); END;

CREATE TRIGGER valid_group_photo BEFORE INSERT ON media_links
WHEN NEW.marker_id IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM markers WHERE id=NEW.marker_id AND group_id=NEW.group_id AND removed_at IS NULL
)
BEGIN SELECT RAISE(ABORT, 'invalid photo marker'); END;

CREATE TRIGGER valid_equipment_photo BEFORE INSERT ON media_links
WHEN NEW.equipment_id IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM equipment WHERE id=NEW.equipment_id AND removed_at IS NULL
)
BEGIN SELECT RAISE(ABORT, 'invalid photo equipment'); END;

-- Link identity is stable; replacement adds the new link before removing the old one.
CREATE TRIGGER stable_media_link BEFORE UPDATE OF media_id, group_id, catch_id, equipment_id, group_equipment_id, group_technique_id, version_id, slot, marker_id ON media_links
WHEN OLD.media_id IS NOT NEW.media_id OR OLD.group_id IS NOT NEW.group_id OR OLD.catch_id IS NOT NEW.catch_id OR OLD.equipment_id IS NOT NEW.equipment_id OR OLD.group_equipment_id IS NOT NEW.group_equipment_id OR OLD.group_technique_id IS NOT NEW.group_technique_id OR OLD.version_id IS NOT NEW.version_id OR OLD.slot IS NOT NEW.slot OR OLD.marker_id IS NOT NEW.marker_id
BEGIN SELECT RAISE(ABORT, 'replace media link instead of changing its identity'); END;

CREATE TRIGGER initial_media_cover AFTER INSERT ON media_links
BEGIN
  DELETE FROM media_cleanup WHERE object_key=(SELECT object_key FROM media WHERE id=NEW.media_id);
  UPDATE groups SET cover_media_link_id=NEW.id WHERE id=NEW.group_id AND cover_media_link_id IS NULL;
  UPDATE markers SET thumbnail_media_id=NEW.media_id WHERE id=NEW.marker_id AND thumbnail_media_id IS NULL;
  UPDATE media_links SET role='main' WHERE id=NEW.id AND NEW.equipment_id IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM media_links WHERE equipment_id=NEW.equipment_id AND role='main');
END;

CREATE TRIGGER enqueue_removed_media AFTER DELETE ON media
BEGIN
  INSERT INTO media_cleanup(object_key, media_id, ready_at) VALUES(OLD.object_key, OLD.id, 0)
    ON CONFLICT(object_key) DO UPDATE SET ready_at=0;
END;

CREATE TRIGGER retain_initial_marker_thumbnail AFTER INSERT ON markers
WHEN NEW.thumbnail_media_id IS NOT NULL
BEGIN
  DELETE FROM media_cleanup WHERE object_key=(SELECT object_key FROM media WHERE id=NEW.thumbnail_media_id);
END;

CREATE TRIGGER retain_marker_thumbnail AFTER UPDATE OF thumbnail_media_id ON markers
WHEN NEW.thumbnail_media_id IS NOT NULL
BEGIN
  DELETE FROM media_cleanup WHERE object_key=(SELECT object_key FROM media WHERE id=NEW.thumbnail_media_id);
END;

CREATE TRIGGER release_marker_thumbnail AFTER UPDATE OF thumbnail_media_id ON markers
WHEN OLD.thumbnail_media_id IS NOT NULL AND OLD.thumbnail_media_id IS NOT NEW.thumbnail_media_id
BEGIN
  DELETE FROM media WHERE id=OLD.thumbnail_media_id
    AND NOT EXISTS (SELECT 1 FROM media_links WHERE media_id=OLD.thumbnail_media_id)
    AND NOT EXISTS (SELECT 1 FROM markers WHERE thumbnail_media_id=OLD.thumbnail_media_id);
END;

CREATE TRIGGER release_media_link AFTER DELETE ON media_links
BEGIN
  -- The cover FK clears the deleted link before this trigger runs.
  UPDATE groups SET cover_media_link_id=(SELECT id FROM media_links WHERE group_id=OLD.group_id
    ORDER BY (position < OLD.position OR (position=OLD.position AND id<OLD.id)), position, id LIMIT 1)
    WHERE id=OLD.group_id AND cover_media_link_id IS NULL;
  UPDATE media_links SET role='main' WHERE id=(SELECT id FROM media_links WHERE equipment_id=OLD.equipment_id
    ORDER BY (position < OLD.position OR (position=OLD.position AND id<OLD.id)), position, id LIMIT 1)
    AND OLD.role='main' AND NOT EXISTS (SELECT 1 FROM media_links WHERE equipment_id=OLD.equipment_id AND role='main');
  UPDATE markers SET thumbnail_media_id=(SELECT media_id FROM media_links WHERE marker_id=OLD.marker_id
    ORDER BY (position < OLD.position OR (position=OLD.position AND id<OLD.id)), position, id LIMIT 1)
    WHERE id=OLD.marker_id AND thumbnail_media_id=OLD.media_id
    AND NOT EXISTS (SELECT 1 FROM media_links WHERE marker_id=OLD.marker_id AND media_id=OLD.media_id);
  DELETE FROM media WHERE id=OLD.media_id
    AND NOT EXISTS (SELECT 1 FROM media_links WHERE media_id=OLD.media_id)
    AND NOT EXISTS (SELECT 1 FROM markers WHERE thumbnail_media_id=OLD.media_id);
END;
