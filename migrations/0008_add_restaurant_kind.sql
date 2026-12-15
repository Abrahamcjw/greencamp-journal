PRAGMA defer_foreign_keys=ON;

DROP TRIGGER IF EXISTS valid_location_link_insert;
DROP TRIGGER IF EXISTS valid_location_link_update;
DROP TRIGGER IF EXISTS valid_group_photo;
DROP TRIGGER IF EXISTS stable_media_link;
DROP TRIGGER IF EXISTS initial_media_cover;
DROP TRIGGER IF EXISTS initial_marker_record_cover;
DROP TRIGGER IF EXISTS next_marker_record_cover;
DROP TRIGGER IF EXISTS release_media_link;
DROP INDEX IF EXISTS uq_group_equipment_legacy;
DROP INDEX IF EXISTS uq_group_techniques_legacy;

CREATE TABLE mig_0008_gll AS SELECT group_id, marker_id FROM group_location_links;
DELETE FROM group_location_links;

CREATE TABLE mig_0008_catches AS SELECT id, spot_id, spot_snapshot, marker_id FROM catches WHERE spot_id IS NOT NULL OR marker_id IS NOT NULL;
UPDATE catches SET spot_id = NULL, spot_snapshot = NULL, marker_id = NULL WHERE spot_id IS NOT NULL OR marker_id IS NOT NULL;

CREATE TABLE mig_0008_ml AS SELECT id, marker_id FROM media_links WHERE marker_id IS NOT NULL;
UPDATE media_links SET marker_id = NULL WHERE marker_id IS NOT NULL;

CREATE TABLE mig_0008_ge AS SELECT id, marker_id FROM group_equipment WHERE marker_id IS NOT NULL;
UPDATE group_equipment SET marker_id = NULL WHERE marker_id IS NOT NULL;

CREATE TABLE mig_0008_gt AS SELECT id, marker_id FROM group_techniques WHERE marker_id IS NOT NULL;
UPDATE group_techniques SET marker_id = NULL WHERE marker_id IS NOT NULL;

CREATE TABLE new_markers (
  id TEXT PRIMARY KEY NOT NULL,
  group_id TEXT NOT NULL REFERENCES groups(id),
  name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 80),
  kind TEXT NOT NULL CHECK (kind IN (
    'pin','parking','fish','camp','walk','flag','star','car','mountain','waves',
    'dog','home','office','shop','restaurant','hike','toilet','gas','thumbup','thumbdown',
    'hospital','charge','camera','coffee','hotel','inn'
  )),
  color TEXT NOT NULL CHECK (
    length(CAST(color AS BLOB)) = 7 AND color GLOB '#??????'
    AND substr(color, 2) NOT GLOB '*[^0-9a-fA-F]*'
  ),
  lat REAL NOT NULL CHECK (lat BETWEEN -90 AND 90),
  lon REAL NOT NULL CHECK (lon BETWEEN -180 AND 180),
  thumbnail_media_id TEXT REFERENCES media(id),
  removed_at TEXT,
  notes TEXT NOT NULL DEFAULT '',
  cover_media_link_id TEXT REFERENCES media_links(id) ON DELETE SET NULL
) STRICT;

INSERT INTO new_markers(id,group_id,name,kind,color,lat,lon,thumbnail_media_id,removed_at,notes,cover_media_link_id)
SELECT id,group_id,name,kind,color,lat,lon,thumbnail_media_id,removed_at,notes,cover_media_link_id FROM markers;

DROP TABLE markers;
ALTER TABLE new_markers RENAME TO markers;

INSERT INTO group_location_links(group_id, marker_id) SELECT group_id, marker_id FROM mig_0008_gll;
DROP TABLE mig_0008_gll;

UPDATE catches
SET spot_id = (SELECT spot_id FROM mig_0008_catches WHERE mig_0008_catches.id = catches.id),
    spot_snapshot = (SELECT spot_snapshot FROM mig_0008_catches WHERE mig_0008_catches.id = catches.id),
    marker_id = (SELECT marker_id FROM mig_0008_catches WHERE mig_0008_catches.id = catches.id)
WHERE id IN (SELECT id FROM mig_0008_catches);
DROP TABLE mig_0008_catches;

UPDATE media_links
SET marker_id = (SELECT marker_id FROM mig_0008_ml WHERE mig_0008_ml.id = media_links.id)
WHERE id IN (SELECT id FROM mig_0008_ml);
DROP TABLE mig_0008_ml;

UPDATE group_equipment
SET marker_id = (SELECT marker_id FROM mig_0008_ge WHERE mig_0008_ge.id = group_equipment.id)
WHERE id IN (SELECT id FROM mig_0008_ge);
DROP TABLE mig_0008_ge;

UPDATE group_techniques
SET marker_id = (SELECT marker_id FROM mig_0008_gt WHERE mig_0008_gt.id = group_techniques.id)
WHERE id IN (SELECT id FROM mig_0008_gt);
DROP TABLE mig_0008_gt;

CREATE INDEX idx_markers_group ON markers(group_id, removed_at, kind);
CREATE INDEX idx_markers_thumbnail ON markers(thumbnail_media_id);
CREATE UNIQUE INDEX uq_group_equipment_legacy ON group_equipment(group_id,equipment_id) WHERE marker_id IS NULL;
CREATE UNIQUE INDEX uq_group_techniques_legacy ON group_techniques(group_id,technique_id) WHERE marker_id IS NULL;

CREATE TRIGGER protect_marker_delete BEFORE DELETE ON markers
BEGIN SELECT RAISE(ABORT, 'use marker soft delete'); END;

CREATE TRIGGER cleanup_marker_links AFTER UPDATE OF group_id, removed_at ON markers
BEGIN
  DELETE FROM group_location_links WHERE marker_id = NEW.id AND (NEW.removed_at IS NOT NULL OR group_id = NEW.group_id);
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

CREATE TRIGGER valid_location_link_insert BEFORE INSERT ON group_location_links
WHEN NOT EXISTS (SELECT 1 FROM markers WHERE id = NEW.marker_id AND removed_at IS NULL AND group_id <> NEW.group_id)
BEGIN SELECT RAISE(ABORT, 'invalid cross-group location'); END;

CREATE TRIGGER valid_location_link_update BEFORE UPDATE ON group_location_links
WHEN NOT EXISTS (SELECT 1 FROM markers WHERE id = NEW.marker_id AND removed_at IS NULL AND group_id <> NEW.group_id)
BEGIN SELECT RAISE(ABORT, 'invalid cross-group location'); END;

CREATE TRIGGER valid_group_photo BEFORE INSERT ON media_links
WHEN NEW.marker_id IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM markers WHERE id=NEW.marker_id AND group_id=NEW.group_id AND removed_at IS NULL
)
BEGIN SELECT RAISE(ABORT, 'invalid photo marker'); END;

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

CREATE TRIGGER initial_marker_record_cover AFTER INSERT ON media_links WHEN NEW.marker_id IS NOT NULL
BEGIN UPDATE markers SET cover_media_link_id=NEW.id WHERE id=NEW.marker_id AND cover_media_link_id IS NULL; END;

CREATE TRIGGER next_marker_record_cover AFTER DELETE ON media_links WHEN OLD.marker_id IS NOT NULL
BEGIN
  UPDATE markers SET cover_media_link_id=(SELECT id FROM media_links WHERE marker_id=OLD.marker_id
    ORDER BY (position < OLD.position OR (position=OLD.position AND id<OLD.id)), position, id LIMIT 1)
  WHERE id=OLD.marker_id AND cover_media_link_id IS NULL;
END;

CREATE TRIGGER release_media_link AFTER DELETE ON media_links
BEGIN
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
