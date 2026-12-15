-- Only project migrations supply route geometry. Retain earlier linked routes as-is.
-- The track is a WGS84 LineString coordinate array in [longitude, latitude] order.
ALTER TABLE trails ADD COLUMN location TEXT NOT NULL DEFAULT '';
ALTER TABLE trails ADD COLUMN track TEXT CHECK(track IS NULL OR
  (json_valid(track) AND json_type(track)='array' AND json_array_length(track)>=2));
ALTER TABLE trails ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0;
ALTER TABLE trails ADD COLUMN distance_km REAL CHECK(distance_km>0);
ALTER TABLE trails ADD COLUMN ascent_m INTEGER CHECK(ascent_m>=0);
ALTER TABLE trails ADD COLUMN unlocked_on TEXT;
ALTER TABLE trails ADD COLUMN hikers TEXT NOT NULL DEFAULT '';

CREATE TABLE trail_media (
  trail_id TEXT NOT NULL REFERENCES trails(id) ON DELETE CASCADE,
  media_id TEXT NOT NULL REFERENCES media(id),
  position INTEGER NOT NULL CHECK(position>=0),
  PRIMARY KEY(trail_id,media_id)
) STRICT;
CREATE INDEX trail_media_file ON trail_media(media_id);

DROP VIEW retained_media;
CREATE VIEW retained_media AS
  SELECT media_id FROM media_links
  UNION ALL SELECT thumbnail_media_id FROM markers WHERE thumbnail_media_id IS NOT NULL
  UNION ALL SELECT media_id FROM memory_post_media
  UNION ALL SELECT media_id FROM rig_media
  UNION ALL SELECT media_id FROM trail_media;
CREATE TRIGGER retain_trail_photo AFTER INSERT ON trail_media
BEGIN
  DELETE FROM media_cleanup WHERE object_key IN (
    SELECT object_key FROM media WHERE id=NEW.media_id
    UNION ALL SELECT thumb_object_key FROM media WHERE id=NEW.media_id AND thumb_object_key IS NOT NULL
  );
END;
CREATE TRIGGER release_trail_photo AFTER DELETE ON trail_media
BEGIN
  DELETE FROM media WHERE id=OLD.media_id
    AND NOT EXISTS (SELECT 1 FROM retained_media WHERE media_id=OLD.media_id);
END;
