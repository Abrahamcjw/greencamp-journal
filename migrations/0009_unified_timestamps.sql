-- P2-2: Unified timestamp fields across markers, catches, media_links and equipment.
ALTER TABLE markers ADD COLUMN created_at TEXT;
ALTER TABLE catches ADD COLUMN occurred_at TEXT;
ALTER TABLE catches ADD COLUMN created_at TEXT;
ALTER TABLE media_links ADD COLUMN created_at TEXT;
ALTER TABLE equipment ADD COLUMN created_at TEXT;

UPDATE markers
SET created_at = (SELECT date FROM groups WHERE id = markers.group_id)
WHERE created_at IS NULL;

UPDATE catches
SET occurred_at = COALESCE(
  (SELECT m.time FROM media_links l JOIN media m ON m.id = l.media_id WHERE l.catch_id = catches.id AND m.time IS NOT NULL ORDER BY l.position, l.id LIMIT 1),
  (SELECT date FROM groups WHERE id = catches.group_id)
),
created_at = (SELECT date FROM groups WHERE id = catches.group_id)
WHERE created_at IS NULL;

UPDATE media_links
SET created_at = COALESCE(
  (SELECT time FROM media WHERE id = media_links.media_id AND time IS NOT NULL),
  (SELECT date FROM groups WHERE id = media_links.group_id)
)
WHERE created_at IS NULL;

UPDATE equipment
SET created_at = COALESCE(
  purchased_at,
  (SELECT min(occurred_at) FROM equipment_events WHERE equipment_id = equipment.id)
)
WHERE created_at IS NULL;

CREATE INDEX idx_catches_occurred ON catches(occurred_at DESC);
CREATE INDEX idx_markers_created ON markers(created_at DESC);
