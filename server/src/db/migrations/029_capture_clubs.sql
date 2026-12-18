-- SPDX-License-Identifier: AGPL-3.0-only
-- Timer captures come only from an RM paired with a club now (Chris, 2026-12-18): the upload
-- carries the club's key, so each capture notes which club sent it, and a site admin can stop
-- one club from sending more. Captures from before this have no club.
ALTER TABLE captures ADD COLUMN club_id INTEGER REFERENCES clubs(id) ON DELETE SET NULL;
CREATE INDEX captures_club ON captures(club_id, created_at);

CREATE TABLE capture_blocks (
  club_id     INTEGER PRIMARY KEY REFERENCES clubs(id) ON DELETE CASCADE,
  blocked_at  INTEGER NOT NULL,
  blocked_by  INTEGER REFERENCES users(id) ON DELETE SET NULL
);
