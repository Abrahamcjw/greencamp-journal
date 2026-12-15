-- Stage 02: initial schema for design/business-contract.md.
CREATE TABLE media (
  id TEXT PRIMARY KEY NOT NULL,
  object_key TEXT NOT NULL UNIQUE,
  filename TEXT,
  content_type TEXT NOT NULL CHECK (content_type LIKE 'image/%'),
  width INTEGER CHECK (width > 0),
  height INTEGER CHECK (height > 0),
  time TEXT,
  lat REAL CHECK (lat BETWEEN -90 AND 90),
  lon REAL CHECK (lon BETWEEN -180 AND 180),
  CHECK ((lat IS NULL) = (lon IS NULL))
) STRICT;

CREATE TABLE equipment_owners (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 80)
) STRICT;

CREATE TABLE equipment (
  id TEXT PRIMARY KEY NOT NULL,
  title TEXT NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 160),
  equipment_type TEXT NOT NULL CHECK (equipment_type IN ('pack','shelter','sleep','kitchen','clothing','footwear','trekking','lighting','other','rod','reel','main_line','leader','lure','accessory')),
  owner_id TEXT REFERENCES equipment_owners(id),
  brand TEXT NOT NULL DEFAULT '',
  model TEXT NOT NULL DEFAULT '',
  parameters TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(parameters) AND json_type(parameters) = 'object'),
  custom_parameters TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(custom_parameters) AND json_type(custom_parameters) = 'array'),
  purchased_at TEXT,
  price_minor INTEGER CHECK (price_minor >= 0),
  currency TEXT NOT NULL DEFAULT 'CNY' CHECK (currency = 'CNY'),
  purchase_url TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','maintenance','retired','sold','lost')),
  removed_at TEXT
) STRICT;

CREATE TABLE equipment_events (
  id TEXT PRIMARY KEY NOT NULL,
  equipment_id TEXT NOT NULL REFERENCES equipment(id),
  event_type TEXT NOT NULL CHECK (event_type IN ('purchased','maintenance','repaired','retired','sold','lost','reactivated')),
  occurred_at TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  status_after TEXT NOT NULL CHECK (status_after IN ('active','maintenance','retired','sold','lost')),
  CHECK (status_after = CASE event_type WHEN 'purchased' THEN 'active' WHEN 'repaired' THEN 'active' WHEN 'reactivated' THEN 'active' ELSE event_type END)
) STRICT;

CREATE TABLE loadouts (
  id TEXT PRIMARY KEY NOT NULL,
  title TEXT NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 160),
  notes TEXT NOT NULL DEFAULT ''
) STRICT;

CREATE TABLE loadout_versions (
  id TEXT PRIMARY KEY NOT NULL,
  loadout_id TEXT NOT NULL REFERENCES loadouts(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL CHECK (version_number >= 1),
  title_snapshot TEXT NOT NULL CHECK (length(trim(title_snapshot)) BETWEEN 1 AND 160),
  notes_snapshot TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  UNIQUE (loadout_id, version_number)
) STRICT;

CREATE TABLE loadout_version_items (
  version_id TEXT NOT NULL REFERENCES loadout_versions(id) ON DELETE CASCADE,
  slot TEXT NOT NULL CHECK (slot IN ('rod','reel','main_line','leader','lure')),
  equipment_id TEXT NOT NULL REFERENCES equipment(id),
  snapshot TEXT NOT NULL CHECK (json_valid(snapshot) AND json_type(snapshot) = 'object'),
  PRIMARY KEY (version_id, slot)
) STRICT;

CREATE TABLE groups (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  date TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  location_snapshots TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(location_snapshots) AND json_type(location_snapshots) = 'array'),
  loadout_version_id TEXT REFERENCES loadout_versions(id)
) STRICT;

CREATE TABLE markers (
  id TEXT PRIMARY KEY NOT NULL,
  group_id TEXT NOT NULL REFERENCES groups(id),
  name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 80),
  kind TEXT NOT NULL CHECK (kind IN ('pin','parking','fish','camp','walk','flag','star','car','mountain','waves')),
  color TEXT NOT NULL CHECK (
    length(CAST(color AS BLOB)) = 7 AND color GLOB '#??????'
    AND substr(color, 2) NOT GLOB '*[^0-9a-fA-F]*'
  ),
  lat REAL NOT NULL CHECK (lat BETWEEN -90 AND 90),
  lon REAL NOT NULL CHECK (lon BETWEEN -180 AND 180),
  thumbnail_media_id TEXT REFERENCES media(id),
  removed_at TEXT
) STRICT;

CREATE TABLE group_location_links (
  group_id TEXT NOT NULL REFERENCES groups(id),
  marker_id TEXT NOT NULL REFERENCES markers(id),
  PRIMARY KEY (group_id, marker_id)
) STRICT;

CREATE TABLE species (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL UNIQUE CHECK (length(trim(name)) > 0 AND name = trim(name))
) STRICT;

CREATE TABLE techniques (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL UNIQUE CHECK (length(trim(name)) > 0 AND name = trim(name))
) STRICT;

CREATE TABLE catches (
  id TEXT PRIMARY KEY NOT NULL,
  group_id TEXT NOT NULL REFERENCES groups(id),
  name TEXT NOT NULL DEFAULT '',
  species_id TEXT REFERENCES species(id),
  length_cm REAL CHECK (length_cm >= 0),
  weight_g REAL CHECK (weight_g >= 0),
  spot_id TEXT REFERENCES markers(id),
  spot_snapshot TEXT CHECK (json_valid(spot_snapshot) AND json_type(spot_snapshot) = 'object'),
  note TEXT NOT NULL DEFAULT '',
  loadout_version_id TEXT REFERENCES loadout_versions(id),
  CHECK ((spot_id IS NULL) = (spot_snapshot IS NULL))
) STRICT;

CREATE TABLE group_equipment (
  id TEXT PRIMARY KEY NOT NULL,
  group_id TEXT NOT NULL REFERENCES groups(id),
  equipment_id TEXT NOT NULL REFERENCES equipment(id),
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  note TEXT NOT NULL DEFAULT '',
  UNIQUE (group_id, equipment_id)
) STRICT;

CREATE TABLE group_techniques (
  id TEXT PRIMARY KEY NOT NULL,
  group_id TEXT NOT NULL REFERENCES groups(id),
  technique_id TEXT NOT NULL REFERENCES techniques(id),
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  note TEXT NOT NULL DEFAULT '',
  UNIQUE (group_id, technique_id)
) STRICT;

CREATE TABLE media_links (
  id TEXT PRIMARY KEY NOT NULL,
  media_id TEXT NOT NULL REFERENCES media(id),
  group_id TEXT REFERENCES groups(id),
  catch_id TEXT REFERENCES catches(id) ON DELETE CASCADE,
  equipment_id TEXT REFERENCES equipment(id),
  group_equipment_id TEXT REFERENCES group_equipment(id) ON DELETE CASCADE,
  group_technique_id TEXT REFERENCES group_techniques(id) ON DELETE CASCADE,
  version_id TEXT,
  slot TEXT,
  marker_id TEXT REFERENCES markers(id),
  role TEXT CHECK (role IN ('main','angle','detail')),
  caption TEXT,
  position INTEGER NOT NULL CHECK (position >= 0),
  FOREIGN KEY (version_id, slot) REFERENCES loadout_version_items(version_id, slot) ON DELETE CASCADE,
  CHECK ((version_id IS NULL) = (slot IS NULL)),
  CHECK ((group_id IS NOT NULL) + (catch_id IS NOT NULL) + (equipment_id IS NOT NULL) + (group_equipment_id IS NOT NULL) + (group_technique_id IS NOT NULL) + (version_id IS NOT NULL) = 1),
  CHECK (marker_id IS NULL OR group_id IS NOT NULL),
  CHECK (((equipment_id IS NOT NULL OR version_id IS NOT NULL) AND role IS NOT NULL) OR ((equipment_id IS NULL AND version_id IS NULL) AND role IS NULL AND caption IS NULL))
) STRICT;

-- Indexes for current lists, reverse references, history and media cleanup.
CREATE INDEX idx_equipment_list ON equipment(removed_at, equipment_type, owner_id);
CREATE INDEX idx_equipment_owner ON equipment(owner_id);
CREATE INDEX idx_equipment_events ON equipment_events(equipment_id, occurred_at DESC);
CREATE INDEX idx_version_items_equipment ON loadout_version_items(equipment_id);
CREATE INDEX idx_groups_date ON groups(date DESC);
CREATE INDEX idx_groups_version ON groups(loadout_version_id);
CREATE INDEX idx_markers_group ON markers(group_id, removed_at, kind);
CREATE INDEX idx_markers_thumbnail ON markers(thumbnail_media_id);
CREATE INDEX idx_location_links_marker ON group_location_links(marker_id);
CREATE INDEX idx_catches_group ON catches(group_id);
CREATE INDEX idx_catches_species ON catches(species_id);
CREATE INDEX idx_catches_spot ON catches(spot_id);
CREATE INDEX idx_catches_version ON catches(loadout_version_id);
CREATE INDEX idx_group_equipment_reverse ON group_equipment(equipment_id);
CREATE INDEX idx_group_techniques_reverse ON group_techniques(technique_id);
CREATE INDEX idx_media_links_media ON media_links(media_id);
CREATE INDEX idx_media_links_group ON media_links(group_id, position);
CREATE INDEX idx_media_links_catch ON media_links(catch_id, position);
CREATE INDEX idx_media_links_equipment ON media_links(equipment_id, position);
CREATE INDEX idx_media_links_version ON media_links(version_id, slot, position);
CREATE INDEX idx_media_links_marker ON media_links(marker_id);
CREATE UNIQUE INDEX uq_equipment_main ON media_links(equipment_id) WHERE role = 'main' AND equipment_id IS NOT NULL;
CREATE UNIQUE INDEX uq_version_item_main ON media_links(version_id, slot) WHERE role = 'main' AND version_id IS NOT NULL;
CREATE UNIQUE INDEX uq_group_equipment_photo ON media_links(group_equipment_id) WHERE group_equipment_id IS NOT NULL;
CREATE UNIQUE INDEX uq_group_technique_photo ON media_links(group_technique_id) WHERE group_technique_id IS NOT NULL;

-- Historical records must survive removal of a current marker or equipment.
CREATE TRIGGER protect_group_delete BEFORE DELETE ON groups
BEGIN SELECT RAISE(ABORT, 'group history must be retained'); END;
CREATE TRIGGER protect_marker_delete BEFORE DELETE ON markers
BEGIN SELECT RAISE(ABORT, 'use marker soft delete'); END;
CREATE TRIGGER protect_equipment_delete BEFORE DELETE ON equipment
BEGIN SELECT RAISE(ABORT, 'use equipment soft delete'); END;

CREATE TRIGGER valid_location_link_insert BEFORE INSERT ON group_location_links
WHEN NOT EXISTS (SELECT 1 FROM markers WHERE id = NEW.marker_id AND removed_at IS NULL AND group_id <> NEW.group_id)
BEGIN SELECT RAISE(ABORT, 'invalid cross-group location'); END;
CREATE TRIGGER valid_location_link_update BEFORE UPDATE ON group_location_links
WHEN NOT EXISTS (SELECT 1 FROM markers WHERE id = NEW.marker_id AND removed_at IS NULL AND group_id <> NEW.group_id)
BEGIN SELECT RAISE(ABORT, 'invalid cross-group location'); END;
CREATE TRIGGER cleanup_marker_links AFTER UPDATE OF group_id, removed_at ON markers
BEGIN
  DELETE FROM group_location_links WHERE marker_id = NEW.id AND (NEW.removed_at IS NOT NULL OR group_id = NEW.group_id);
END;
