-- SPDX-License-Identifier: AGPL-3.0-only
-- Notifications for announcements (L36): which of an event's announcements each device was told
-- about, so none goes twice. `sent` is 0 for one it has without a notification: announced before it
-- followed, or over the most a device gets in a few minutes. An RM restored from a backup can give an id out again, so `at` (RM's
-- time of sending) is part of what names one. Removed with the event's follows, a week after it.
CREATE TABLE push_announcements (
  device_id        INTEGER NOT NULL REFERENCES push_devices(id) ON DELETE CASCADE,
  event_id         INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  announcement_id  INTEGER NOT NULL,
  at               INTEGER NOT NULL,
  told_at          INTEGER NOT NULL,
  sent             INTEGER NOT NULL,
  PRIMARY KEY (event_id, announcement_id, at, device_id)
) WITHOUT ROWID;
