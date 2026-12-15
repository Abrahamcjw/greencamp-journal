PRAGMA defer_foreign_keys=ON;
ALTER TABLE groups ADD COLUMN deleted_at TEXT;
ALTER TABLE markers ADD COLUMN notes TEXT NOT NULL DEFAULT '';
ALTER TABLE markers ADD COLUMN cover_media_link_id TEXT REFERENCES media_links(id) ON DELETE SET NULL;
ALTER TABLE catches ADD COLUMN marker_id TEXT REFERENCES markers(id);
CREATE INDEX idx_catches_marker ON catches(marker_id);
CREATE TABLE migration_usage_photos AS SELECT * FROM media_links WHERE group_equipment_id IS NOT NULL OR group_technique_id IS NOT NULL;
DROP TRIGGER release_media_link;
CREATE TABLE new_group_equipment (id TEXT PRIMARY KEY NOT NULL, group_id TEXT NOT NULL REFERENCES groups(id), equipment_id TEXT NOT NULL REFERENCES equipment(id), name TEXT NOT NULL CHECK(length(trim(name))>0), note TEXT NOT NULL DEFAULT '', marker_id TEXT REFERENCES markers(id)) STRICT;
INSERT INTO new_group_equipment SELECT id,group_id,equipment_id,name,note,(SELECT id FROM markers WHERE group_id=group_equipment.group_id ORDER BY id LIMIT 1) FROM group_equipment;
DROP TABLE group_equipment;
ALTER TABLE new_group_equipment RENAME TO group_equipment;
CREATE INDEX idx_group_equipment_reverse ON group_equipment(equipment_id);
CREATE UNIQUE INDEX uq_group_equipment_marker ON group_equipment(marker_id,equipment_id) WHERE marker_id IS NOT NULL;
CREATE UNIQUE INDEX uq_group_equipment_legacy ON group_equipment(group_id,equipment_id) WHERE marker_id IS NULL;
CREATE TABLE new_group_techniques (id TEXT PRIMARY KEY NOT NULL, group_id TEXT NOT NULL REFERENCES groups(id), technique_id TEXT NOT NULL REFERENCES techniques(id), name TEXT NOT NULL CHECK(length(trim(name))>0), note TEXT NOT NULL DEFAULT '', marker_id TEXT REFERENCES markers(id)) STRICT;
INSERT INTO new_group_techniques SELECT id,group_id,technique_id,name,note,(SELECT id FROM markers WHERE group_id=group_techniques.group_id ORDER BY id LIMIT 1) FROM group_techniques;
DROP TABLE group_techniques;
ALTER TABLE new_group_techniques RENAME TO group_techniques;
CREATE INDEX idx_group_techniques_reverse ON group_techniques(technique_id);
CREATE UNIQUE INDEX uq_group_techniques_marker ON group_techniques(marker_id,technique_id) WHERE marker_id IS NOT NULL;
CREATE UNIQUE INDEX uq_group_techniques_legacy ON group_techniques(group_id,technique_id) WHERE marker_id IS NULL;
INSERT INTO media_links SELECT * FROM migration_usage_photos;
DROP TABLE migration_usage_photos;
DROP TRIGGER stable_media_link;
-- Previously a group and its first marker could both link the same file.
-- Preserve both link IDs and positions. Enforce uniqueness on future inserts.
DROP INDEX uq_group_media;
CREATE INDEX idx_group_media_owner ON media_links(group_id,media_id,marker_id);
CREATE TRIGGER unique_group_photo BEFORE INSERT ON media_links
WHEN NEW.group_id IS NOT NULL AND EXISTS(SELECT 1 FROM media_links WHERE group_id=NEW.group_id AND media_id=NEW.media_id AND marker_id IS NEW.marker_id)
BEGIN SELECT RAISE(ABORT,'UNIQUE constraint failed: group photo'); END;
UPDATE media_links SET marker_id=(SELECT id FROM markers WHERE group_id=media_links.group_id ORDER BY id LIMIT 1) WHERE group_id IS NOT NULL AND marker_id IS NULL AND EXISTS(SELECT 1 FROM markers WHERE group_id=media_links.group_id);
UPDATE catches SET marker_id=(SELECT id FROM markers WHERE group_id=catches.group_id ORDER BY id LIMIT 1);
-- Keep the original cover link even when its source marker differs.
UPDATE markers SET notes=(SELECT notes FROM groups WHERE id=markers.group_id),
  cover_media_link_id=(SELECT cover_media_link_id FROM groups WHERE id=markers.group_id)
WHERE id=(SELECT min(m.id) FROM markers m WHERE m.group_id=markers.group_id);
CREATE TRIGGER initial_marker_record_cover AFTER INSERT ON media_links WHEN NEW.marker_id IS NOT NULL
BEGIN UPDATE markers SET cover_media_link_id=NEW.id WHERE id=NEW.marker_id AND cover_media_link_id IS NULL; END;
CREATE TRIGGER next_marker_record_cover AFTER DELETE ON media_links WHEN OLD.marker_id IS NOT NULL
BEGIN UPDATE markers SET cover_media_link_id=(SELECT id FROM media_links WHERE marker_id=OLD.marker_id ORDER BY position,id LIMIT 1)
WHERE id=OLD.marker_id AND cover_media_link_id IS NULL; END;
CREATE TRIGGER stable_media_link BEFORE UPDATE OF media_id, group_id, catch_id, equipment_id, group_equipment_id, group_technique_id, version_id, slot, marker_id ON media_links
WHEN OLD.media_id IS NOT NEW.media_id OR OLD.group_id IS NOT NEW.group_id OR OLD.catch_id IS NOT NEW.catch_id OR OLD.equipment_id IS NOT NEW.equipment_id OR OLD.group_equipment_id IS NOT NEW.group_equipment_id OR OLD.group_technique_id IS NOT NEW.group_technique_id OR OLD.version_id IS NOT NEW.version_id OR OLD.slot IS NOT NEW.slot OR OLD.marker_id IS NOT NEW.marker_id
BEGIN SELECT RAISE(ABORT, 'replace media link instead of changing its identity'); END;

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
