-- SPDX-License-Identifier: AGPL-3.0-only
-- Posted results reports (PR-01, PR-02): the HTML results sheet RM 2.3 makes at the end of an
-- event. The HTML itself is in file storage under `storage_key`; one report per club and RM event,
-- so posting the event again replaces the file and keeps the report's address.
CREATE TABLE reports (
  id            TEXT PRIMARY KEY,          -- the public id in /results/<id>
  club_id       INTEGER NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  rm_event_id   TEXT NOT NULL,             -- RM 2.3's event id
  name          TEXT NOT NULL DEFAULT '',
  season        TEXT NOT NULL DEFAULT '',
  event_number  INTEGER NOT NULL DEFAULT 0,
  event_date    TEXT NOT NULL DEFAULT '',  -- YYYY-MM-DD, or '' when RM didn't say
  storage_key   TEXT NOT NULL,
  size          INTEGER NOT NULL,          -- bytes of HTML, before compression
  created_at    INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL,
  UNIQUE (club_id, rm_event_id)
);
CREATE INDEX reports_club_updated ON reports(club_id, updated_at);
