-- SPDX-License-Identifier: AGPL-3.0-only
-- L33: timer captures sent from RM's timer test ("Send to AXti.me"), with no account. Each is a
-- zip of recordings (cap-*.axtcap) with the draft truth and report, kept encrypted in the
-- private file storage like cloud backups. Only site admins see them; they are never published.
-- Nothing about the sender is kept (no address, no account): only what they chose to type.
-- Numbered 022 so it never shares a number with L23's 021 on its own branch.
CREATE TABLE captures (
  id           TEXT PRIMARY KEY,       -- the receipt the club quotes, e.g. CAP-7K3Q-M9XA
  mode         TEXT NOT NULL CHECK (mode IN ('guided', 'event-day', 'live')),
  timer        TEXT NOT NULL DEFAULT '',
  club_name    TEXT NOT NULL DEFAULT '',
  note         TEXT NOT NULL DEFAULT '',
  rm_version   TEXT NOT NULL DEFAULT '',
  files        TEXT NOT NULL,          -- JSON array of the zip's entry names
  size         INTEGER NOT NULL,
  sha256       TEXT NOT NULL,          -- of the zip as sent, before encryption
  storage_key  TEXT NOT NULL UNIQUE,
  created_at   INTEGER NOT NULL,
  downloaded_at INTEGER                -- first download by a site admin
);
CREATE INDEX captures_created ON captures(created_at);
