DROP TRIGGER IF EXISTS next_marker_record_cover;
CREATE TRIGGER next_marker_record_cover AFTER DELETE ON media_links WHEN OLD.marker_id IS NOT NULL
BEGIN
  UPDATE markers SET cover_media_link_id=(SELECT id FROM media_links WHERE marker_id=OLD.marker_id
    ORDER BY (position < OLD.position OR (position=OLD.position AND id<OLD.id)), position, id LIMIT 1)
  WHERE id=OLD.marker_id AND cover_media_link_id IS NULL;
END;
