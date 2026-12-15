CREATE TABLE trails (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL CHECK(length(trim(name))>0),
  url TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1
) STRICT;
CREATE INDEX trails_updated ON trails(updated_at DESC,id);
CREATE TABLE trail_markers (
  trail_id TEXT NOT NULL REFERENCES trails(id) ON DELETE CASCADE,
  marker_id TEXT NOT NULL REFERENCES markers(id),
  position INTEGER NOT NULL,
  PRIMARY KEY(trail_id,marker_id)
) STRICT;
CREATE TABLE trail_posts (
  trail_id TEXT NOT NULL REFERENCES trails(id) ON DELETE CASCADE,
  post_id TEXT NOT NULL REFERENCES memory_posts(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  PRIMARY KEY(trail_id,post_id)
) STRICT;
CREATE TABLE trail_equipment (
  trail_id TEXT NOT NULL REFERENCES trails(id) ON DELETE CASCADE,
  equipment_id TEXT NOT NULL REFERENCES equipment(id),
  position INTEGER NOT NULL,
  PRIMARY KEY(trail_id,equipment_id)
) STRICT;
CREATE TABLE trail_lists (
  trail_id TEXT NOT NULL REFERENCES trails(id) ON DELETE CASCADE,
  list_id TEXT NOT NULL REFERENCES techniques(id),
  position INTEGER NOT NULL,
  PRIMARY KEY(trail_id,list_id)
) STRICT;
CREATE INDEX trails_by_marker ON trail_markers(marker_id,trail_id);
CREATE INDEX trails_by_post ON trail_posts(post_id,trail_id);
CREATE INDEX trails_by_item ON trail_equipment(equipment_id,trail_id);
CREATE INDEX trails_by_list ON trail_lists(list_id,trail_id);
CREATE VIEW trail_gear AS
  SELECT trail_id,equipment_id FROM trail_equipment
  UNION SELECT l.trail_id,c.equipment_id FROM trail_lists l JOIN rig_components c ON c.technique_id=l.list_id
  WHERE c.equipment_id IS NOT NULL;
