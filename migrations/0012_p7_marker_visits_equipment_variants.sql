-- P7: nullable visit override and independently selectable equipment variants.
ALTER TABLE markers ADD COLUMN visited INTEGER CHECK (visited IN (0,1));
ALTER TABLE equipment ADD COLUMN variant_of TEXT REFERENCES equipment(id) CHECK (variant_of IS NULL OR variant_of<>id);
ALTER TABLE equipment ADD COLUMN variant_name TEXT NOT NULL DEFAULT '' CHECK (length(variant_name)<=80);
CREATE INDEX idx_equipment_variant_of ON equipment(variant_of);
CREATE INDEX idx_media_links_marker_time ON media_links(marker_id,created_at);

CREATE TRIGGER valid_equipment_variant_insert BEFORE INSERT ON equipment
WHEN NEW.variant_of IS NOT NULL AND NOT EXISTS(
  SELECT 1 FROM equipment p WHERE p.id=NEW.variant_of AND p.variant_of IS NULL AND p.removed_at IS NULL AND p.equipment_type=NEW.equipment_type)
BEGIN SELECT RAISE(ABORT,'invalid equipment variant'); END;
CREATE TRIGGER valid_equipment_variant_update BEFORE UPDATE OF variant_of,equipment_type ON equipment
WHEN (OLD.variant_of IS NOT NEW.variant_of OR OLD.equipment_type<>NEW.equipment_type) AND (
  EXISTS(SELECT 1 FROM equipment WHERE variant_of=OLD.id) OR
  (NEW.variant_of IS NOT NULL AND NOT EXISTS(SELECT 1 FROM equipment p WHERE p.id=NEW.variant_of AND p.variant_of IS NULL AND p.removed_at IS NULL AND p.equipment_type=NEW.equipment_type)))
BEGIN SELECT RAISE(ABORT,'invalid equipment variant'); END;
