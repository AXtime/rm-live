-- SPDX-License-Identifier: AGPL-3.0-only
-- Announcements and the run group on course (iOS and iPadOS app plan A6): RM sends both in the
-- event's own row. `announcements` is kept as RM sent it, newest first, JSON
-- `[{ id, text, runGroupId, at, showUntil }]`; an RM that doesn't send them has none.
ALTER TABLE events ADD COLUMN current_run_group_id INTEGER;
ALTER TABLE events ADD COLUMN announcements TEXT NOT NULL DEFAULT '[]';
