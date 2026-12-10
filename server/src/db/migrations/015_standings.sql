-- SPDX-License-Identifier: AGPL-3.0-only
-- Season standings RM 3 works out and sends whole (L14, conversion/sync-protocol.md "Season
-- standings"): one row per club and season year. `data` is the validated JSON RM sent: the counting
-- events and the class, PAX, ladies and rookie boards, with names and points only. A removed season
-- keeps its row with `data` NULL, so a send that left RM earlier can't bring it back.
CREATE TABLE season_standings (
  club_id     INTEGER NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  year        INTEGER NOT NULL,
  name        TEXT NOT NULL DEFAULT '',
  epoch       TEXT NOT NULL,             -- RM's sync epoch when this was sent
  seq         INTEGER NOT NULL,          -- increases with each send within an epoch
  data        TEXT,                      -- JSON; NULL once RM removed the season
  updated_at  INTEGER NOT NULL,
  PRIMARY KEY (club_id, year)
);
