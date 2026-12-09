-- SPDX-License-Identifier: AGPL-3.0-only
-- L3b: each event's update number. It goes up by one for every ingest request that changed the
-- event; pushes to viewers carry it, so a viewer that misses one reloads the event.
ALTER TABLE events ADD COLUMN seq INTEGER NOT NULL DEFAULT 0;
