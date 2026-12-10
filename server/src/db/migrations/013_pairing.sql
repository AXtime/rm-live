-- SPDX-License-Identifier: AGPL-3.0-only
-- Connecting RM to a club on RM Live without copying keys (L12, the pairing plan).
--
-- One key per club, shared by every computer the club connects (Chris, 2026-12-09). To hand the
-- same key to the club's next computer, live keeps it sealed with the server's secret (as backups
-- are), beside the hash every request is checked against.
ALTER TABLE club_keys ADD COLUMN key_sealed BLOB;

-- A pairing that an RM install started (path A). RM's server holds the poll secret; the person
-- sees only the pairing code. Both are stored as hashes. `prefill` is what RM sent to fill in
-- live's forms (club name and short name, the admin's name and email), cleared when the pairing
-- ends. An install that came from RM 2.3 sends its old cloud key: only its hash (and, as for any
-- RM 2.3 key, its first 6 characters) is kept, to find the club's old backups and data.
CREATE TABLE rm_links (
  id            INTEGER PRIMARY KEY,
  code_hash     TEXT NOT NULL UNIQUE,
  poll_hash     TEXT NOT NULL UNIQUE,
  prefill       TEXT NOT NULL DEFAULT '{}',
  install_id    TEXT NOT NULL,
  install_name  TEXT NOT NULL,
  rm_version    TEXT NOT NULL DEFAULT '',
  rm2_key_hash  TEXT,
  rm2_key_prefix TEXT,
  club_id       INTEGER REFERENCES clubs(id) ON DELETE CASCADE,
  approved_by   INTEGER REFERENCES users(id) ON DELETE SET NULL,
  status        TEXT NOT NULL DEFAULT 'waiting'
                CHECK (status IN ('waiting', 'review', 'linked', 'delivered', 'cancelled')),
  created_at    INTEGER NOT NULL,
  expires_at    INTEGER NOT NULL,
  last_poll_at  INTEGER
);
CREATE INDEX rm_links_expires ON rm_links(expires_at);

-- A connect code an Admin made on live for an RM that couldn't reach live (path B): 7 days,
-- one use, stored as a hash.
CREATE TABLE link_codes (
  id          INTEGER PRIMARY KEY,
  code_hash   TEXT NOT NULL UNIQUE,
  club_id     INTEGER NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  created_by  INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at  INTEGER NOT NULL,
  expires_at  INTEGER NOT NULL,
  used_at     INTEGER
);
CREATE INDEX link_codes_expires ON link_codes(expires_at);

-- The computers a club connected, for its admin page. `install_id` is the random id RM keeps
-- in its data folder.
CREATE TABLE rm_installs (
  id            INTEGER PRIMARY KEY,
  club_id       INTEGER NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  install_id    TEXT NOT NULL,
  name          TEXT NOT NULL,
  rm_version    TEXT NOT NULL DEFAULT '',
  connected_at  INTEGER NOT NULL,
  last_seen_at  INTEGER,
  UNIQUE (club_id, install_id)
);
