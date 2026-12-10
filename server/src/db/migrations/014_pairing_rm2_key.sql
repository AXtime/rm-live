-- SPDX-License-Identifier: AGPL-3.0-only
-- An install that came from RM 2.3 sends its old cloud key with a pairing (L12, pairing plan chunk 6).
-- Only its hash (and, as for any RM 2.3 key, its first 6 characters) is kept, to find the club's
-- old backups and old-site data when the pairing is approved.
ALTER TABLE rm_links ADD COLUMN rm2_key_hash TEXT;
ALTER TABLE rm_links ADD COLUMN rm2_key_prefix TEXT;
