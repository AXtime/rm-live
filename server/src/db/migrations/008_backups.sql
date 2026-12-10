-- SPDX-License-Identifier: AGPL-3.0-only
-- Cloud backups (BK-01..04, D-05, D-06, NR-05): a club's RM data files, uploaded by RM 3
-- (`axtbak`) or RM 2.3 (`rm2`, a zip). The file is in file storage under `storage_key`,
-- encrypted (backups/crypto.js); `size` and `sha256` describe the file as RM sent it.
CREATE TABLE backups (
  id           TEXT PRIMARY KEY,
  club_id      INTEGER NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  format       TEXT NOT NULL CHECK (format IN ('axtbak', 'rm2')),
  label        TEXT NOT NULL DEFAULT '',
  file_name    TEXT NOT NULL,             -- the name RM restores it by
  size         INTEGER NOT NULL,
  sha256       TEXT NOT NULL,
  storage_key  TEXT NOT NULL,
  created_at   INTEGER NOT NULL,
  UNIQUE (club_id, file_name)
);
CREATE INDEX backups_club_created ON backups(club_id, created_at);
