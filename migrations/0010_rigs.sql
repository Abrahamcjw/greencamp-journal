-- P3-3: Upgrade techniques into structured Rigs (钓组) with optional weak links to equipment.
ALTER TABLE techniques ADD COLUMN rig_type TEXT NOT NULL DEFAULT '';
ALTER TABLE techniques ADD COLUMN lure TEXT NOT NULL DEFAULT '';
ALTER TABLE techniques ADD COLUMN hook TEXT NOT NULL DEFAULT '';
ALTER TABLE techniques ADD COLUMN weight TEXT NOT NULL DEFAULT '';
ALTER TABLE techniques ADD COLUMN line TEXT NOT NULL DEFAULT '';
ALTER TABLE techniques ADD COLUMN accessories TEXT NOT NULL DEFAULT '';
ALTER TABLE techniques ADD COLUMN notes TEXT NOT NULL DEFAULT '';
ALTER TABLE techniques ADD COLUMN rod_equipment_id TEXT REFERENCES equipment(id) ON DELETE SET NULL;
ALTER TABLE techniques ADD COLUMN reel_equipment_id TEXT REFERENCES equipment(id) ON DELETE SET NULL;
ALTER TABLE techniques ADD COLUMN lure_equipment_id TEXT REFERENCES equipment(id) ON DELETE SET NULL;
ALTER TABLE techniques ADD COLUMN created_at TEXT;

UPDATE techniques
SET created_at = COALESCE(
  (SELECT min(g.date) FROM group_techniques gt JOIN groups g ON g.id = gt.group_id WHERE gt.technique_id = techniques.id),
  '2026-01-01T00:00:00.000Z'
)
WHERE created_at IS NULL;

ALTER TABLE catches ADD COLUMN technique_id TEXT REFERENCES techniques(id) ON DELETE SET NULL;
CREATE INDEX idx_catches_technique ON catches(technique_id);
