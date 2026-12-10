-- SPDX-License-Identifier: AGPL-3.0-only
-- Site admin (L9, Q-12): club Admins can stop the site admin's announcements with the link in
-- each one. The link carries a random token; only its hash is kept, and each announcement makes
-- a new one.
ALTER TABLE users ADD COLUMN announcements_off INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN unsubscribe_hash TEXT;
CREATE UNIQUE INDEX users_unsubscribe_hash ON users(unsubscribe_hash);
