-- Keep the equipment table itself in place. Other tables reference it with
-- ON DELETE SET NULL and would lose their historical links on a table rebuild.
ALTER TABLE equipment ADD COLUMN current_status TEXT NOT NULL DEFAULT 'active'
  CHECK (current_status IN ('active','maintenance','retired','sold','lost','idle','damaged'));
UPDATE equipment SET current_status=status;
ALTER TABLE equipment DROP COLUMN status;
ALTER TABLE equipment RENAME COLUMN current_status TO status;

CREATE TABLE equipment_events_new (
  id TEXT PRIMARY KEY NOT NULL,
  equipment_id TEXT NOT NULL REFERENCES equipment(id),
  event_type TEXT NOT NULL CHECK (event_type IN ('purchased','maintenance','repaired','retired','sold','lost','reactivated','idle','damaged')),
  occurred_at TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  status_after TEXT NOT NULL CHECK (status_after IN ('active','maintenance','retired','sold','lost','idle','damaged')),
  CHECK (status_after = CASE event_type WHEN 'purchased' THEN 'active' WHEN 'repaired' THEN 'active' WHEN 'reactivated' THEN 'active' ELSE event_type END)
) STRICT;
INSERT INTO equipment_events_new SELECT * FROM equipment_events ORDER BY rowid;
DROP TABLE equipment_events;
ALTER TABLE equipment_events_new RENAME TO equipment_events;
CREATE INDEX idx_equipment_events ON equipment_events(equipment_id,occurred_at DESC);

ALTER TABLE techniques ADD COLUMN leader_length_cm REAL CHECK(leader_length_cm>=0);
ALTER TABLE techniques ADD COLUMN hook_distance_cm REAL CHECK(hook_distance_cm>=0);
ALTER TABLE techniques ADD COLUMN custom_parameters TEXT NOT NULL DEFAULT '[]'
  CHECK(json_valid(custom_parameters) AND json_type(custom_parameters)='array');
ALTER TABLE techniques ADD COLUMN revision INTEGER NOT NULL DEFAULT 0;
CREATE TABLE rig_components (
  technique_id TEXT NOT NULL REFERENCES techniques(id),
  slot TEXT NOT NULL CHECK(slot IN ('pack','shelter','sleep','kitchen','clothing','footwear','trekking','lighting','other','lure','hook','weight','jighead','leader','accessories')),
  position INTEGER NOT NULL CHECK(position>=0),
  equipment_id TEXT REFERENCES equipment(id),
  manual_text TEXT CHECK(length(trim(manual_text))>0),
  PRIMARY KEY(technique_id,slot,position),
  UNIQUE(technique_id,slot,equipment_id),
  CHECK((equipment_id IS NULL)<>(manual_text IS NULL))
) STRICT;
CREATE INDEX idx_rig_components_equipment ON rig_components(equipment_id,technique_id);
-- Keep every old column intact. An explicit lure ID outranks any descriptive
-- lure text. No text, including the legacy line field, is matched to equipment.
INSERT INTO rig_components(technique_id,slot,position,equipment_id,manual_text)
  SELECT id,'lure',0,lure_equipment_id,CASE WHEN lure_equipment_id IS NULL THEN trim(lure) END
    FROM techniques WHERE lure_equipment_id IS NOT NULL OR trim(lure)<>''
  UNION ALL SELECT id,CASE WHEN rig_type='jighead' THEN 'jighead' ELSE 'hook' END,1,NULL,trim(hook) FROM techniques WHERE trim(hook)<>''
  UNION ALL SELECT id,'weight',2,NULL,trim(weight) FROM techniques WHERE trim(weight)<>''
  UNION ALL SELECT id,'leader',3,NULL,trim(line) FROM techniques WHERE trim(line)<>''
  UNION ALL SELECT id,'accessories',4,NULL,trim(accessories) FROM techniques WHERE trim(accessories)<>'';

-- Existing rod/reel links are historical only. All editable components use
-- rig_components, so changing a lure immediately updates previous catches.
DROP VIEW catch_equipment_usage;
CREATE VIEW catch_equipment_usage AS
  SELECT catch_id,equipment_id FROM catch_equipment
  UNION SELECT c.id,i.equipment_id FROM catches c JOIN loadout_version_items i ON i.version_id=c.loadout_version_id
  UNION SELECT r.catch_id,p.equipment_id FROM catch_rigs r JOIN rig_components p ON p.technique_id=r.technique_id WHERE p.equipment_id IS NOT NULL
  UNION SELECT r.catch_id,t.rod_equipment_id FROM catch_rigs r JOIN techniques t ON t.id=r.technique_id WHERE t.rod_equipment_id IS NOT NULL
  UNION SELECT r.catch_id,t.reel_equipment_id FROM catch_rigs r JOIN techniques t ON t.id=r.technique_id WHERE t.reel_equipment_id IS NOT NULL;

CREATE TABLE rig_media (
  technique_id TEXT NOT NULL REFERENCES techniques(id),
  media_id TEXT NOT NULL REFERENCES media(id),
  position INTEGER NOT NULL CHECK(position>=0),
  is_cover INTEGER NOT NULL DEFAULT 0 CHECK(is_cover IN (0,1)),
  PRIMARY KEY(technique_id,media_id)
) STRICT;
CREATE UNIQUE INDEX idx_rig_media_cover ON rig_media(technique_id) WHERE is_cover=1;
CREATE INDEX idx_rig_media_order ON rig_media(technique_id,position);
CREATE INDEX idx_rig_media_file ON rig_media(media_id);

DROP VIEW retained_media;
CREATE VIEW retained_media AS
  SELECT media_id FROM media_links
  UNION ALL SELECT thumbnail_media_id FROM markers WHERE thumbnail_media_id IS NOT NULL
  UNION ALL SELECT media_id FROM memory_post_media
  UNION ALL SELECT media_id FROM rig_media;
CREATE TRIGGER retain_rig_photo AFTER INSERT ON rig_media
BEGIN
  DELETE FROM media_cleanup WHERE object_key IN (
    SELECT object_key FROM media WHERE id=NEW.media_id
    UNION ALL SELECT thumb_object_key FROM media WHERE id=NEW.media_id AND thumb_object_key IS NOT NULL
  );
END;
CREATE TRIGGER release_rig_photo AFTER DELETE ON rig_media
BEGIN
  DELETE FROM media WHERE id=OLD.media_id
    AND NOT EXISTS (SELECT 1 FROM retained_media WHERE media_id=OLD.media_id);
END;
