-- SPDX-License-Identifier: AGPL-3.0-only
-- The old live.axti.me's data (L11): its clubs, their RM 2.3 cloud keys (as hashes, like every
-- key), past events, posted results and accounts.
--
-- An imported club waits, unserved, until someone claims it (`unclaimed` = 1, status 'pending'):
-- one of its old Admins after confirming their email, or anyone with its old cloud key. Even then
-- nothing it brought from the old site is shown until an Admin chooses to (`old_results_shown`).
ALTER TABLE clubs ADD COLUMN legacy_id TEXT;
ALTER TABLE clubs ADD COLUMN unclaimed INTEGER NOT NULL DEFAULT 0;
ALTER TABLE clubs ADD COLUMN old_results_shown INTEGER NOT NULL DEFAULT 0;
CREATE UNIQUE INDEX clubs_legacy_id ON clubs(legacy_id);

ALTER TABLE events ADD COLUMN imported INTEGER NOT NULL DEFAULT 0;
ALTER TABLE reports ADD COLUMN imported INTEGER NOT NULL DEFAULT 0;

-- Imported accounts have no usable password and an unconfirmed email: the owner takes the
-- account over with a password-reset link, which proves the mailbox is theirs.
ALTER TABLE users ADD COLUMN legacy_id TEXT;
CREATE UNIQUE INDEX users_legacy_id ON users(legacy_id);
