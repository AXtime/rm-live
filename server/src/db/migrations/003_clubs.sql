-- SPDX-License-Identifier: AGPL-3.0-only
-- Clubs and the people who run them (L2): registration with a duplicate check, memberships with
-- roles, invitations, club keys, the site admin's approval queue and an audit log.

-- status: 'pending' waits for the site admin (a near-duplicate or a sanctioning-body name),
-- 'active' is served on its subdomain, 'suspended' is not served and its keys stop working.
CREATE TABLE clubs (
  id              INTEGER PRIMARY KEY,
  slug            TEXT NOT NULL UNIQUE,
  name            TEXT NOT NULL,
  short_name      TEXT NOT NULL,
  website         TEXT,
  national_body   TEXT,
  time_zone       TEXT NOT NULL,
  status          TEXT NOT NULL CHECK (status IN ('pending', 'active', 'suspended')),
  name_key        TEXT NOT NULL,   -- name lower-cased, punctuation and filler words removed
  short_name_key  TEXT NOT NULL,
  website_host    TEXT,            -- host of the website without www., for the duplicate check
  created_by      INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at      INTEGER NOT NULL,
  updated_at      INTEGER NOT NULL
);
CREATE INDEX clubs_name_key ON clubs(name_key);
CREATE INDEX clubs_short_name_key ON clubs(short_name_key);
CREATE INDEX clubs_website_host ON clubs(website_host);

-- Slugs a club used before a rename (L8): they redirect for 12 months and no other club can take
-- them meanwhile.
CREATE TABLE club_slug_history (
  slug         TEXT PRIMARY KEY,
  club_id      INTEGER NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  released_at  INTEGER NOT NULL
);

-- Keys RM uses to send results and backups. Only the SHA-256 is stored; `prefix` is the start
-- of the key, shown so people can tell keys apart. 'rm2-legacy' keys are RM 2.3 cloud keys
-- (L4, L7).
CREATE TABLE club_keys (
  id            INTEGER PRIMARY KEY,
  club_id       INTEGER NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  kind          TEXT NOT NULL CHECK (kind IN ('rm3', 'rm2-legacy')),
  key_hash      TEXT NOT NULL UNIQUE,
  prefix        TEXT NOT NULL,
  created_by    INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at    INTEGER NOT NULL,
  last_used_at  INTEGER,
  revoked_at    INTEGER
);
CREATE INDEX club_keys_club ON club_keys(club_id);

-- One account can belong to several clubs, with one role in each. 'member' is kept for later
-- (NR-08).
CREATE TABLE memberships (
  club_id     INTEGER NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role        TEXT NOT NULL CHECK (role IN ('admin', 'manager', 'member')),
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL,
  PRIMARY KEY (club_id, user_id)
);
CREATE INDEX memberships_user ON memberships(user_id);

-- An invitation to join a club, sent by email. Only the SHA-256 of the link's token is stored.
-- It works once, for 7 days, and only for an account with the invited address.
CREATE TABLE invitations (
  id           INTEGER PRIMARY KEY,
  token_hash   TEXT NOT NULL UNIQUE,
  club_id      INTEGER NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  email        TEXT NOT NULL COLLATE NOCASE,
  role         TEXT NOT NULL CHECK (role IN ('admin', 'manager')),
  invited_by   INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at   INTEGER NOT NULL,
  expires_at   INTEGER NOT NULL,
  accepted_at  INTEGER,
  accepted_by  INTEGER REFERENCES users(id) ON DELETE SET NULL,
  revoked_at   INTEGER
);
CREATE INDEX invitations_club ON invitations(club_id);

-- Clubs waiting for the site admin: near-duplicates and sanctioning-body names.
CREATE TABLE club_approvals (
  id               INTEGER PRIMARY KEY,
  club_id          INTEGER NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  reason           TEXT NOT NULL,
  matched_club_id  INTEGER REFERENCES clubs(id) ON DELETE SET NULL,
  created_at       INTEGER NOT NULL,
  decided_at       INTEGER,
  decided_by       INTEGER REFERENCES users(id) ON DELETE SET NULL,
  decision         TEXT CHECK (decision IN ('approved', 'rejected'))
);
CREATE INDEX club_approvals_open ON club_approvals(decided_at);

-- Who did what to a club and when. `detail` is JSON with names and roles only, never secrets.
CREATE TABLE audit_log (
  id          INTEGER PRIMARY KEY,
  club_id     INTEGER REFERENCES clubs(id) ON DELETE CASCADE,
  user_id     INTEGER REFERENCES users(id) ON DELETE SET NULL,
  action      TEXT NOT NULL,
  detail      TEXT NOT NULL DEFAULT '{}',
  ip          TEXT,
  created_at  INTEGER NOT NULL
);
CREATE INDEX audit_log_club ON audit_log(club_id, created_at);

-- One-time tokens that carry a login from the platform to a club's subdomain (cookies are
-- host-only, so each host has its own session). They last a minute and work once.
CREATE TABLE login_handoffs (
  id          TEXT PRIMARY KEY,   -- SHA-256 of the token
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  host        TEXT NOT NULL,      -- the club host it is for
  created_at  INTEGER NOT NULL,
  expires_at  INTEGER NOT NULL,
  used_at     INTEGER
);
