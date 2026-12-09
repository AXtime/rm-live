-- SPDX-License-Identifier: AGPL-3.0-only
-- Foundations (L0): site-wide settings. Tables for accounts, clubs and results come in later
-- chunks, each in its own migration.

CREATE TABLE settings (
  key         TEXT PRIMARY KEY,
  value_json  TEXT NOT NULL,
  updated_at  INTEGER NOT NULL
);
