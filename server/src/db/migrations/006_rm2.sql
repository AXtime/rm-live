-- SPDX-License-Identifier: AGPL-3.0-only
-- Results from RM 2.3 (L4) go into the same events and event_rows as RM 3's, with source 'rm2'.
-- RM 2.3 names rows by MongoDB ids (24 hex characters); this table gives each one the whole-number
-- row id that event_rows uses, per event.
CREATE TABLE event_legacy_ids (
  event_id   INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  legacy_id  TEXT NOT NULL,
  row_id     INTEGER NOT NULL,
  PRIMARY KEY (event_id, legacy_id),
  UNIQUE (event_id, row_id)
) WITHOUT ROWID;
