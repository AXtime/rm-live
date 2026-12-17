-- SPDX-License-Identifier: AGPL-3.0-only
-- L27: what mail went out, for the site admin's Mail tab (Chris, 2026-12-15: 90 days of sends,
-- kind and result, no bodies). No address, subject or link is kept: only which template, when,
-- and whether SES took it (and the error's name when it didn't).
CREATE TABLE mail_sends (
  id       INTEGER PRIMARY KEY,
  sent_at  INTEGER NOT NULL,
  kind     TEXT NOT NULL,
  ok       INTEGER NOT NULL CHECK (ok IN (0, 1)),
  error    TEXT
);
CREATE INDEX mail_sends_sent ON mail_sends(sent_at);
