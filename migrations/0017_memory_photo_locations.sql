-- Keep the original post, media order and cover. A null association uses the photo coordinates.
ALTER TABLE memory_post_media ADD COLUMN marker_id TEXT REFERENCES markers(id);
UPDATE memory_post_media
SET marker_id = (SELECT marker_id FROM memory_posts WHERE id=post_id)
WHERE EXISTS (SELECT 1 FROM memory_posts WHERE id=post_id AND marker_id IS NOT NULL);
CREATE INDEX idx_memory_photo_marker ON memory_post_media(marker_id,post_id,media_id);
CREATE INDEX idx_memory_photo_coordinates ON media(lat,lon) WHERE lat IS NOT NULL AND lon IS NOT NULL;
DROP INDEX idx_memory_posts_fuzzy;
