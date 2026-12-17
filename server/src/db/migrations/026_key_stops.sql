-- SPDX-License-Identifier: AGPL-3.0-only
-- A key a site admin stopped (a leaked key, L25) stays stopped: entering it to claim old RM 2.3
-- backups still gives the club those backups but never makes the key live again, as it does for
-- a key the club only rotated away.
ALTER TABLE club_keys ADD COLUMN stopped_at INTEGER;
