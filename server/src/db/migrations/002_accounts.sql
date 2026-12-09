-- SPDX-License-Identifier: AGPL-3.0-only
-- Accounts (L1): one account per email, separate from club roles (NR-07). Club memberships come
-- in L2.

CREATE TABLE users (
  id                 INTEGER PRIMARY KEY,
  email              TEXT NOT NULL COLLATE NOCASE UNIQUE,  -- stored trimmed and lower-cased
  name               TEXT NOT NULL,
  password_hash      TEXT NOT NULL,                        -- scrypt$N$r$p$salt$hash
  email_verified_at  INTEGER,                              -- null until the link is followed
  is_site_admin      INTEGER NOT NULL DEFAULT 0,
  disabled           INTEGER NOT NULL DEFAULT 0,
  last_login_at      INTEGER,
  created_at         INTEGER NOT NULL,
  updated_at         INTEGER NOT NULL
);

-- The cookie holds a random token; only its SHA-256 is stored. A session belongs to the host it
-- was created on (cookies are host-only), so a copied cookie can't be replayed on another club's
-- subdomain.
CREATE TABLE sessions (
  id            TEXT PRIMARY KEY,
  user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  host          TEXT NOT NULL,
  user_agent    TEXT,
  created_at    INTEGER NOT NULL,
  expires_at    INTEGER NOT NULL,
  last_seen_at  INTEGER NOT NULL
);
CREATE INDEX sessions_user ON sessions(user_id);
CREATE INDEX sessions_expires ON sessions(expires_at);

-- Single-use links sent by email: verify an address, reset a password. Only the SHA-256 of the
-- token is stored. Sending a new one of the same purpose replaces the old.
CREATE TABLE email_tokens (
  id          TEXT PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose     TEXT NOT NULL CHECK (purpose IN ('verify', 'reset')),
  email       TEXT NOT NULL,                 -- the address the link was sent to
  created_at  INTEGER NOT NULL,
  expires_at  INTEGER NOT NULL,
  used_at     INTEGER
);
CREATE INDEX email_tokens_user ON email_tokens(user_id, purpose);
