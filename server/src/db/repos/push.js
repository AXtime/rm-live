// SPDX-License-Identifier: AGPL-3.0-only

// Notifications for followed drivers (A1): devices, their follows, and what followers were last
// told about each run and announcement. See migrations 016 and 031.

const DAY = 24 * 60 * 60 * 1000;

/** Follows (and what was sent) are kept this long after the event's date. */
export const FOLLOW_DAYS = 7;

/** A device with no follows is forgotten after this long without use. */
export const IDLE_DEVICE_DAYS = 30;

/**
 * @typedef {object} PushDevice
 * @property {number} id
 * @property {number} clubId The club address it subscribed on.
 * @property {'webpush'} platform
 * @property {string} endpoint
 * @property {string} p256dh
 * @property {string} auth
 * @property {string} secretHash
 */

/**
 * A device following a car at an event, with what it takes to send to it.
 * @typedef {object} PushFollower
 * @property {number} deviceId
 * @property {string} carNumber
 * @property {'webpush'} platform
 * @property {string} endpoint
 * @property {string} p256dh
 * @property {string} auth
 */

/** @param {Record<string, any>} row @returns {PushDevice} */
function toDevice(row) {
  return {
    id: Number(row.id),
    clubId: Number(row.club_id),
    platform: /** @type {'webpush'} */ (String(row.platform)),
    endpoint: String(row.endpoint),
    p256dh: String(row.p256dh),
    auth: String(row.auth),
    secretHash: String(row.secret_hash),
  };
}

/** @param {import('../sqlite.js').Db} db */
export function pushRepo(db) {
  return {
    /**
     * The device with this endpoint, if one is registered.
     * @param {string} endpoint
     * @returns {number | null}
     */
    deviceByEndpoint(endpoint) {
      const row = db.prepare('SELECT id FROM push_devices WHERE endpoint = ?').get(endpoint);
      return row ? Number(row.id) : null;
    },

    /**
     * Change a device's keys and secret (its owner registering again with its old credential).
     * @param {number} id
     * @param {{ p256dh: string, auth: string, secretHash: string }} d
     */
    renewDevice(id, d) {
      db.prepare(
        'UPDATE push_devices SET p256dh = ?, auth = ?, secret_hash = ?, used_at = ? WHERE id = ?',
      ).run(d.p256dh, d.auth, d.secretHash, db.clock(), id);
    },

    /**
     * Add a device. Its endpoint must not be registered yet.
     * @param {{ clubId: number, platform: 'webpush', endpoint: string, p256dh: string, auth: string, secretHash: string }} d
     * @returns {number} The device id.
     */
    addDevice(d) {
      const now = db.clock();
      const result = db
        .prepare(
          `INSERT INTO push_devices (club_id, platform, endpoint, p256dh, auth, secret_hash,
             created_at, used_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(d.clubId, d.platform, d.endpoint, d.p256dh, d.auth, d.secretHash, now, now);
      return Number(result.lastInsertRowid);
    },

    /** @param {number} id @returns {PushDevice | null} */
    device(id) {
      const row = db
        .prepare(
          'SELECT id, club_id, platform, endpoint, p256dh, auth, secret_hash FROM push_devices WHERE id = ?',
        )
        .get(id);
      return row ? toDevice(row) : null;
    },

    /** @param {number} id */
    touch(id) {
      db.prepare('UPDATE push_devices SET used_at = ? WHERE id = ?').run(db.clock(), id);
    },

    /** Forget a device and its follows. @param {number} id */
    removeDevice(id) {
      db.prepare('DELETE FROM push_devices WHERE id = ?').run(id);
    },

    /**
     * Car numbers a device follows at an event.
     * @param {number} deviceId
     * @param {number} eventId
     * @returns {string[]}
     */
    follows(deviceId, eventId) {
      return db
        .prepare(
          'SELECT car_number FROM push_follows WHERE device_id = ? AND event_id = ? ORDER BY created_at',
        )
        .all(deviceId, eventId)
        .map((r) => String(r.car_number));
    },

    /** How many follows a device has, at every event. @param {number} deviceId */
    countFollows(deviceId) {
      const row = db
        .prepare('SELECT COUNT(*) AS n FROM push_follows WHERE device_id = ?')
        .get(deviceId);
      return Number(row?.n ?? 0);
    },

    /** @param {number} deviceId @param {number} eventId @param {string} carNumber */
    follow(deviceId, eventId, carNumber) {
      db.prepare(
        `INSERT INTO push_follows (device_id, event_id, car_number, created_at) VALUES (?, ?, ?, ?)
         ON CONFLICT DO NOTHING`,
      ).run(deviceId, eventId, carNumber, db.clock());
    },

    /** @param {number} deviceId @param {number} eventId @param {string} carNumber */
    unfollow(deviceId, eventId, carNumber) {
      db.prepare(
        'DELETE FROM push_follows WHERE device_id = ? AND event_id = ? AND car_number = ?',
      ).run(deviceId, eventId, carNumber);
    },

    /**
     * Everyone following a car at the event, with what it takes to reach them. Only devices on
     * the event's own club's address count.
     * @param {number} eventId
     * @returns {PushFollower[]}
     */
    followers(eventId) {
      return db
        .prepare(
          `SELECT f.device_id, f.car_number, d.platform, d.endpoint, d.p256dh, d.auth
           FROM push_follows f
           JOIN push_devices d ON d.id = f.device_id
           JOIN events e ON e.id = f.event_id AND e.club_id = d.club_id
           WHERE f.event_id = ?`,
        )
        .all(eventId)
        .map((r) => ({
          deviceId: Number(r.device_id),
          carNumber: String(r.car_number),
          platform: /** @type {'webpush'} */ (String(r.platform)),
          endpoint: String(r.endpoint),
          p256dh: String(r.p256dh),
          auth: String(r.auth),
        }));
    },

    /**
     * What a notification about the event needs: its address, name and club, what it announced,
     * and whether the public can see it now (not hidden or removed, the club active).
     * @param {number} eventId
     * @returns {{ pathId: string, name: string, date: string, clubSlug: string,
     *   timeZone: string, visible: boolean,
     *   runGroups: { id: number, name: string }[],
     *   announcements: import('./events.js').Announcement[] } | null}
     */
    eventInfo(eventId) {
      const row = db
        .prepare(
          `SELECT e.path_id, e.name, e.date, e.hidden, e.removed_at, e.run_groups, e.announcements,
             c.slug, c.status, c.time_zone
           FROM events e JOIN clubs c ON c.id = e.club_id WHERE e.id = ?`,
        )
        .get(eventId);
      if (!row) return null;
      return {
        pathId: String(row.path_id),
        name: String(row.name),
        date: String(row.date),
        clubSlug: String(row.slug),
        timeZone: String(row.time_zone),
        visible: row.hidden === 0 && row.removed_at == null && row.status === 'active',
        runGroups: JSON.parse(String(row.run_groups)),
        announcements: JSON.parse(String(row.announcements)),
      };
    },

    /**
     * What each device was last told about the event's runs, by `<device id>:<run id>`.
     * @param {number} eventId
     * @returns {Map<string, string>}
     */
    runStates(eventId) {
      const rows = db
        .prepare('SELECT device_id, run_id, state FROM push_runs WHERE event_id = ?')
        .all(eventId);
      return new Map(rows.map((r) => [`${r.device_id}:${r.run_id}`, String(r.state)]));
    },

    /** @param {number} deviceId @param {number} eventId @param {number} runId @param {string} state */
    setRunState(deviceId, eventId, runId, state) {
      db.prepare(
        `INSERT INTO push_runs (device_id, event_id, run_id, state, sent_at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (event_id, run_id, device_id)
         DO UPDATE SET state = excluded.state, sent_at = excluded.sent_at`,
      ).run(deviceId, eventId, runId, state, db.clock());
    },

    /**
     * The event's announcements each device was told about, as `<device id>:<id>:<at>`.
     * @param {number} eventId
     * @returns {Set<string>}
     */
    toldAnnouncements(eventId) {
      const rows = db
        .prepare('SELECT device_id, announcement_id, at FROM push_announcements WHERE event_id = ?')
        .all(eventId);
      return new Set(rows.map((r) => `${r.device_id}:${r.announcement_id}:${r.at}`));
    },

    /**
     * How many of the event's announcements each device was sent since `since`.
     * @param {number} eventId
     * @param {number} since
     * @returns {Map<number, number>}
     */
    sentAnnouncements(eventId, since) {
      const rows = db
        .prepare(
          `SELECT device_id, COUNT(*) AS n FROM push_announcements
           WHERE event_id = ? AND sent = 1 AND told_at >= ? GROUP BY device_id`,
        )
        .all(eventId, since);
      return new Map(rows.map((r) => [Number(r.device_id), Number(r.n)]));
    },

    /**
     * @param {number} deviceId
     * @param {number} eventId
     * @param {{ id: number, at: number }} a
     * @param {boolean} sent False for one it isn't notified of (it's on the page already).
     */
    setAnnouncementTold(deviceId, eventId, a, sent) {
      db.prepare(
        `INSERT INTO push_announcements (device_id, event_id, announcement_id, at, told_at, sent)
         VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`,
      ).run(deviceId, eventId, a.id, a.at, db.clock(), sent ? 1 : 0);
    },

    /**
     * Forget follows and what was sent about events more than FOLLOW_DAYS old, and devices with no
     * follows that haven't been used for IDLE_DEVICE_DAYS.
     * @returns {{ follows: number, devices: number }}
     */
    purge() {
      const now = db.clock();
      const cutoff = new Date(now - FOLLOW_DAYS * DAY).toISOString().slice(0, 10);
      const old = 'SELECT id FROM events WHERE date < ?';
      const follows = db
        .prepare(`DELETE FROM push_follows WHERE event_id IN (${old})`)
        .run(cutoff).changes;
      db.prepare(`DELETE FROM push_runs WHERE event_id IN (${old})`).run(cutoff);
      db.prepare(`DELETE FROM push_announcements WHERE event_id IN (${old})`).run(cutoff);
      const devices = db
        .prepare(
          `DELETE FROM push_devices WHERE used_at < ?
           AND NOT EXISTS (SELECT 1 FROM push_follows f WHERE f.device_id = push_devices.id)`,
        )
        .run(now - IDLE_DEVICE_DAYS * DAY).changes;
      return { follows: Number(follows), devices: Number(devices) };
    },
  };
}
