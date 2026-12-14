-- SPDX-License-Identifier: AGPL-3.0-only
-- L18 (RM 3 phase 13): public photos from RM. Files travel beside the ingest, by fingerprint;
-- the record is an ingest kind (`photo`). Only approved photos the club shows on live arrive.

-- A photo file a club sent: the display copy or the thumbnail, stored once per club under a
-- random key in the photo bucket (served from photos.axti.me). Usage per club is their sum.
CREATE TABLE photo_blobs (
  club_id      INTEGER NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  sha256       TEXT NOT NULL,          -- lowercase hex, checked against the bytes
  size_name    TEXT NOT NULL CHECK (size_name IN ('display', 'thumb')),
  bytes        INTEGER NOT NULL,
  storage_key  TEXT NOT NULL UNIQUE,
  created_at   INTEGER NOT NULL,
  PRIMARY KEY (club_id, sha256)
) WITHOUT ROWID;

-- A photo record of an event, in RM's shape, with marks like event_rows: a removed photo keeps
-- its mark, with no data, so an older change that arrives late can't bring it back. The two
-- fingerprints are copied out of `data` for joins with photo_blobs.
CREATE TABLE event_photos (
  event_id      INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  row_id        INTEGER NOT NULL,      -- RM's photo id
  mark          INTEGER NOT NULL,
  data          TEXT,                  -- JSON, null when removed
  sha256        TEXT,
  thumb_sha256  TEXT,
  PRIMARY KEY (event_id, row_id)
) WITHOUT ROWID;

-- A photo a club admin hid on live (L20), by its display copy's fingerprint, so it stays hidden
-- whatever RM sends later, even after RM restores a backup and the photo comes back as new.
CREATE TABLE photo_hides (
  club_id     INTEGER NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  sha256      TEXT NOT NULL,
  hidden_at   INTEGER NOT NULL,
  PRIMARY KEY (club_id, sha256)
) WITHOUT ROWID;
