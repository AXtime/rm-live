-- SPDX-License-Identifier: AGPL-3.0-only
-- L17: the one-time set-password link that `npm run db -- site-admin <email>` prints for an
-- account with no confirmed address. The account becomes a site admin only when the link is
-- used, so a mistyped address or an unused link never leaves a site admin waiting for whoever
-- gets that mailbox. Kept apart from email_tokens so a password reset asked for on the site
-- can't replace it. Only a hash of the link's token is stored.
CREATE TABLE site_admin_links (
  id          TEXT PRIMARY KEY,              -- SHA-256 of the token in the link
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  email       TEXT NOT NULL,                 -- the account's address when the link was made
  created_at  INTEGER NOT NULL,
  expires_at  INTEGER NOT NULL,
  used_at     INTEGER
);
CREATE INDEX site_admin_links_user ON site_admin_links(user_id);
