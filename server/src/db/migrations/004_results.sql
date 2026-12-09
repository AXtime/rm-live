-- SPDX-License-Identifier: AGPL-3.0-only
-- Results sent by RM 3 (L3), per conversion/sync-protocol.md. Rows keep RM's own ids and the
-- change id that last set them ("marks"), so retries, duplicates and late batches are harmless.

-- What RM last told us about itself (Q-07: only the version and when).
ALTER TABLE clubs ADD COLUMN rm_version TEXT;
ALTER TABLE clubs ADD COLUMN rm_seen_at INTEGER;

-- One published event. `epoch` is the sending install's epoch: change ids only compare within
-- one. `max_mark` is the highest change id applied to the event, removals included, which a
-- whole-event send must reach to be applied. `removed_at` is set when RM removes the event:
-- changes with an id at or below it are ignored. `snapshot_mark` is the id of the last whole-event
-- send: it covers every row, including rows it didn't hold and the server never saw.
CREATE TABLE events (
  id                   INTEGER PRIMARY KEY,
  club_id              INTEGER NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  source               TEXT NOT NULL DEFAULT 'rm3',
  live_id              TEXT NOT NULL,
  path_id              TEXT NOT NULL,     -- the event's address on the club site: /e/<path_id>
  epoch                TEXT NOT NULL,
  max_mark             INTEGER NOT NULL DEFAULT 0,
  event_mark           INTEGER NOT NULL DEFAULT 0,
  snapshot_mark        INTEGER NOT NULL DEFAULT 0,
  removed_at           INTEGER,
  name                 TEXT NOT NULL DEFAULT '',
  date                 TEXT NOT NULL DEFAULT '',
  season_name          TEXT NOT NULL DEFAULT '',
  event_number         INTEGER NOT NULL DEFAULT 0,
  location_name        TEXT NOT NULL DEFAULT '',
  cone_penalty_ms      INTEGER NOT NULL DEFAULT 0,
  max_runs_per_driver  INTEGER NOT NULL DEFAULT 0,
  sessions             INTEGER NOT NULL DEFAULT 1,
  current_session      INTEGER NOT NULL DEFAULT 1,
  run_groups           TEXT NOT NULL DEFAULT '[]',   -- JSON [{ id, name, color, label }]
  hidden               INTEGER NOT NULL DEFAULT 0,   -- hidden by a club Admin or Manager (L8)
  created_at           INTEGER NOT NULL,
  updated_at           INTEGER NOT NULL,
  UNIQUE (club_id, live_id),
  UNIQUE (club_id, path_id)
);
CREATE INDEX events_club_date ON events(club_id, date);

-- Participants, runs and the stats of an event, in RM's shape (only the results-sheet fields
-- the protocol lists, checked on the way in). A removed row keeps its mark, with no data, so an
-- older change that arrives late can't bring it back.
CREATE TABLE event_rows (
  event_id  INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  kind      TEXT NOT NULL CHECK (kind IN ('participant', 'run', 'stats')),
  row_id    INTEGER NOT NULL,
  mark      INTEGER NOT NULL,
  data      TEXT,                -- JSON, null when removed
  PRIMARY KEY (event_id, kind, row_id)
) WITHOUT ROWID;
