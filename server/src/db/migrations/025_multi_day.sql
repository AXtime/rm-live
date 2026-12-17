-- SPDX-License-Identifier: AGPL-3.0-only
-- Multi-day events (L22, RM 3 phase 14): each day is its own event; RM sends the whole event's
-- name, rules and every day (by live id) with each day's event row. Kept as RM sent it, JSON
-- `{ name, dayNumber, pointsFrom, missingDay, days: [{ liveId, date, name }] }`, or null for an
-- event that isn't a day. The combined results ride on the participant rows (event_rows.data).
ALTER TABLE events ADD COLUMN multi_day TEXT;
