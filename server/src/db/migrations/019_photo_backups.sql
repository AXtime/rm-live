-- SPDX-License-Identifier: AGPL-3.0-only
-- L21: photo backups from RM 3, the private channel. Originals, and the copies of photos the club
-- doesn't show on live, kept encrypted in file storage like cloud backups and never served
-- publicly. Stored once per club by fingerprint.
CREATE TABLE photo_backups (
  club_id      INTEGER NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  sha256       TEXT NOT NULL,          -- of the file RM sent, before encryption
  bytes        INTEGER NOT NULL,
  storage_key  TEXT NOT NULL UNIQUE,
  created_at   INTEGER NOT NULL,
  PRIMARY KEY (club_id, sha256)
) WITHOUT ROWID;
