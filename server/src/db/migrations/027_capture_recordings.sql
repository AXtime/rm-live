-- SPDX-License-Identifier: AGPL-3.0-only
-- Event-day recordings from RM's event page (RM Phase 17, Chris 2026-12-17) arrive as captures
-- with mode 'recording'. The table is made again to widen the mode CHECK; no other table or
-- trigger names it.
CREATE TABLE captures_new (
  id           TEXT PRIMARY KEY,
  mode         TEXT NOT NULL CHECK (mode IN ('guided', 'event-day', 'live', 'recording')),
  timer        TEXT NOT NULL DEFAULT '',
  club_name    TEXT NOT NULL DEFAULT '',
  note         TEXT NOT NULL DEFAULT '',
  rm_version   TEXT NOT NULL DEFAULT '',
  files        TEXT NOT NULL,
  size         INTEGER NOT NULL,
  sha256       TEXT NOT NULL,
  storage_key  TEXT NOT NULL UNIQUE,
  created_at   INTEGER NOT NULL,
  downloaded_at INTEGER
);
INSERT INTO captures_new (id, mode, timer, club_name, note, rm_version, files, size, sha256,
  storage_key, created_at, downloaded_at)
SELECT id, mode, timer, club_name, note, rm_version, files, size, sha256, storage_key, created_at,
  downloaded_at FROM captures;
DROP TABLE captures;
ALTER TABLE captures_new RENAME TO captures;
CREATE INDEX captures_created ON captures(created_at);
