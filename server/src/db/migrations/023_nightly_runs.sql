-- SPDX-License-Identifier: AGPL-3.0-only
-- L23: each night's jobs (database copy, file removals, certificate check), so the site admin's
-- Overview can say when the last copy ran and whether it worked. Kept 60 days.
CREATE TABLE nightly_runs (
  id           INTEGER PRIMARY KEY,
  started_at   INTEGER NOT NULL,
  finished_at  INTEGER NOT NULL,
  copy_key     TEXT,                 -- where the database copy went, or NULL when it failed
  copy_bytes   INTEGER,
  problems     TEXT NOT NULL         -- JSON array of the problems emailed, empty when all was well
);
CREATE INDEX nightly_runs_started ON nightly_runs(started_at);
