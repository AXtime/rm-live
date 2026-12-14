-- SPDX-License-Identifier: AGPL-3.0-only
-- L20: the club admin's Photos page. Viewers report a photo; admins hide, unhide or delete one.

-- A deleted photo stays hidden like any other (RM may send it again), and its files are gone,
-- so it can't be shown again on live.
ALTER TABLE photo_hides ADD COLUMN files_removed INTEGER NOT NULL DEFAULT 0;

-- A viewer's report of a photo, until an admin hides it or dismisses the report. Nothing about
-- the person reporting is kept: reports are limited per address in memory instead.
CREATE TABLE photo_reports (
  id          INTEGER PRIMARY KEY,
  club_id     INTEGER NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  event_id    INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  row_id      INTEGER NOT NULL,        -- RM's photo id, at the time of the report
  sha256      TEXT NOT NULL,           -- the display copy, as hides are kept
  reason      TEXT NOT NULL CHECK (reason IN ('me', 'inappropriate', 'other')),
  note        TEXT NOT NULL DEFAULT '',
  created_at  INTEGER NOT NULL,
  closed_at   INTEGER
);
CREATE INDEX photo_reports_open ON photo_reports (club_id, closed_at);
