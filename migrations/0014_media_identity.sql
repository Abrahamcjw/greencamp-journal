-- Existing uploads have no reliable original EXIF. Leave them unclassified.
ALTER TABLE media ADD COLUMN capture_exif TEXT CHECK (capture_exif IS NULL OR json_valid(capture_exif));
CREATE INDEX idx_media_exif_uid ON media(json_extract(capture_exif, '$.exif_uid'))
  WHERE capture_exif IS NOT NULL;
CREATE INDEX idx_media_exif_camera ON media(
  json_extract(capture_exif, '$.exif_serial'), json_extract(capture_exif, '$.exif_original')
) WHERE capture_exif IS NOT NULL;

CREATE TABLE media_identity_locks (
  identity TEXT PRIMARY KEY NOT NULL,
  owner TEXT NOT NULL,
  expires_at INTEGER NOT NULL
) STRICT;
CREATE INDEX idx_media_identity_expiry ON media_identity_locks(expires_at);
