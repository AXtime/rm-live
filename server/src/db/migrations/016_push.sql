-- SPDX-License-Identifier: AGPL-3.0-only
-- A1 (iOS and iPadOS app plan): notifications for followed drivers, by web push first and the
-- native app later. No accounts: a device is a push subscription, and a follow is a car number at
-- one event. Nothing here names a person.

-- One browser (or later one app install) that can receive notifications. A web push subscription
-- belongs to one site, so the device belongs to the club address it subscribed on. `endpoint` and
-- the two keys are what the browser gave us to send to it: they are useless without our VAPID
-- private key (environment only), so they are kept as they are. `secret_hash` is the SHA-256 of
-- the secret the browser keeps to change its follows.
CREATE TABLE push_devices (
  id           INTEGER PRIMARY KEY,
  club_id      INTEGER NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  platform     TEXT NOT NULL,          -- 'webpush' ('apns' later)
  endpoint     TEXT NOT NULL UNIQUE,
  p256dh       TEXT NOT NULL,
  auth         TEXT NOT NULL,
  secret_hash  TEXT NOT NULL,
  created_at   INTEGER NOT NULL,
  used_at      INTEGER NOT NULL
);
CREATE INDEX push_devices_used ON push_devices(used_at);

-- A car number a device follows at one event. Removed a week after the event.
CREATE TABLE push_follows (
  device_id   INTEGER NOT NULL REFERENCES push_devices(id) ON DELETE CASCADE,
  event_id    INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  car_number  TEXT NOT NULL,           -- as RM shows it, trimmed and upper-cased
  created_at  INTEGER NOT NULL,
  PRIMARY KEY (device_id, event_id, car_number)
) WITHOUT ROWID;
CREATE INDEX push_follows_event ON push_follows(event_id, car_number);

-- What each device was last told about each run: never twice, and a follow-up only to a device
-- that was told about the run and only when it changes (more cones, a DNF). `state` is raw time,
-- cones and penalty.
CREATE TABLE push_runs (
  device_id  INTEGER NOT NULL REFERENCES push_devices(id) ON DELETE CASCADE,
  event_id   INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  run_id     INTEGER NOT NULL,
  state      TEXT NOT NULL,
  sent_at    INTEGER NOT NULL,
  PRIMARY KEY (event_id, run_id, device_id)
) WITHOUT ROWID;
