-- SPDX-License-Identifier: AGPL-3.0-only
-- RM 2.3 cloud backups brought over from the old site (L7, NR-12, D-01). Each is filed under a
-- hash of the club's old cloud key, read from inside the zip. A club claims them by entering
-- that key, which copies them into `backups` (same stored file) and makes the key its RM 2.3
-- key. Until then only the site admin sees them. Rows stay after a claim, so running the import
-- again never brings a file back twice.
CREATE TABLE old_backups (
  id               TEXT PRIMARY KEY,
  key_hash         TEXT,                  -- SHA-256 of the old cloud key; NULL if the zip had none
  old_club_id      TEXT NOT NULL DEFAULT '',  -- the old site's club id (the bucket folder)
  club_name        TEXT NOT NULL DEFAULT '',  -- from the zip, to help the site admin
  label            TEXT NOT NULL DEFAULT '',
  file_name        TEXT NOT NULL,
  size             INTEGER NOT NULL,
  sha256           TEXT NOT NULL UNIQUE,  -- of the zip; an import skips files it already has
  storage_key      TEXT NOT NULL,
  made_at          INTEGER NOT NULL,      -- when RM made it, from the file name
  imported_at      INTEGER NOT NULL,
  claimed_club_id  INTEGER REFERENCES clubs(id) ON DELETE SET NULL,
  claimed_at       INTEGER
);
CREATE INDEX old_backups_key ON old_backups(key_hash);
