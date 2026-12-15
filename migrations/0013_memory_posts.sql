-- A cover must belong to this post. Check the pair after all photos are attached.
CREATE TABLE memory_posts (
  id TEXT PRIMARY KEY NOT NULL,
  marker_id TEXT REFERENCES markers(id),
  date TEXT CHECK (date IS NULL OR (date(date, '+0 days') IS NOT NULL AND date = date(date, '+0 days'))),
  body TEXT NOT NULL DEFAULT '',
  cover_media_id TEXT NOT NULL,
  liked INTEGER NOT NULL DEFAULT 0 CHECK (liked IN (0, 1)),
  created_at TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 0,
  FOREIGN KEY (id, cover_media_id) REFERENCES memory_post_media(post_id, media_id)
    DEFERRABLE INITIALLY DEFERRED
) STRICT;

CREATE TABLE memory_post_media (
  post_id TEXT NOT NULL REFERENCES memory_posts(id) ON DELETE CASCADE,
  media_id TEXT NOT NULL REFERENCES media(id),
  position INTEGER NOT NULL CHECK (position >= 0),
  PRIMARY KEY (post_id, media_id)
) STRICT;

CREATE INDEX idx_memory_posts_feed ON memory_posts(date, created_at);
CREATE INDEX idx_memory_posts_marker ON memory_posts(marker_id, date, created_at);
CREATE INDEX idx_memory_posts_fuzzy ON memory_posts(created_at) WHERE date IS NULL OR marker_id IS NULL;
CREATE INDEX idx_memory_post_media_order ON memory_post_media(post_id, position);
CREATE INDEX idx_memory_post_media_file ON memory_post_media(media_id);

-- All release paths, including scheduled cleanup, must check the same references.
CREATE VIEW retained_media AS
  SELECT media_id FROM media_links
  UNION ALL SELECT thumbnail_media_id FROM markers WHERE thumbnail_media_id IS NOT NULL
  UNION ALL SELECT media_id FROM memory_post_media;

CREATE TRIGGER retain_memory_photo AFTER INSERT ON memory_post_media
BEGIN
  DELETE FROM media_cleanup WHERE object_key IN (
    SELECT object_key FROM media WHERE id=NEW.media_id
    UNION ALL SELECT thumb_object_key FROM media WHERE id=NEW.media_id AND thumb_object_key IS NOT NULL
  );
END;

CREATE TRIGGER release_memory_photo AFTER DELETE ON memory_post_media
BEGIN
  DELETE FROM media WHERE id=OLD.media_id
    AND NOT EXISTS (SELECT 1 FROM retained_media WHERE media_id=OLD.media_id);
END;

DROP TRIGGER release_marker_thumbnail;
CREATE TRIGGER release_marker_thumbnail AFTER UPDATE OF thumbnail_media_id ON markers
WHEN OLD.thumbnail_media_id IS NOT NULL AND OLD.thumbnail_media_id IS NOT NEW.thumbnail_media_id
BEGIN
  DELETE FROM media WHERE id=OLD.thumbnail_media_id
    AND NOT EXISTS (SELECT 1 FROM retained_media WHERE media_id=OLD.thumbnail_media_id);
END;

-- Preserve the cover, equipment and marker fallback rules from migration 0008.
DROP TRIGGER release_media_link;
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
    AND NOT EXISTS (SELECT 1 FROM retained_media WHERE media_id=OLD.media_id);
END;
