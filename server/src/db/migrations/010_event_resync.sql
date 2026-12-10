-- SPDX-License-Identifier: AGPL-3.0-only
-- A club Admin or Manager can ask RM to send an event whole again (L8). Set here, it makes the
-- next change for the event answer `resync` (RM 3) or `action: 'full'` (RM 2.3); a whole send
-- clears it.
ALTER TABLE events ADD COLUMN resync_requested INTEGER NOT NULL DEFAULT 0;
