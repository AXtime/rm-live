// SPDX-License-Identifier: AGPL-3.0-only

// Photos from RM (L18): the files each club sent, the photo records of each event, and the
// photos a club hid on live. See migration 017.

/**
 * @typedef {object} PhotoBlob
 * @property {number} clubId
 * @property {string} sha256
 * @property {'display' | 'thumb'} sizeName
 * @property {number} bytes
 * @property {string} storageKey
 */

/**
 * A photo record as RM sent it (the protocol's `photo` data).
 * @typedef {object} PhotoData
 * @property {'event' | 'vehicle'} photoKind
 * @property {string} sha256 The display copy.
 * @property {string} thumbSha256
 * @property {number} width
 * @property {number} height
 * @property {string} caption
 * @property {string} credit
 * @property {number | null} takenAt
 * @property {number[]} participantIds RM's entry ids of the cars in it (a car photo: its car).
 */

/**
 * A photo ready to show: both files are here and the club hasn't hidden it.
 * @typedef {PhotoData & { rowId: number, displayKey: string, thumbKey: string }} ShownPhoto
 */

/** @param {Record<string, any>} row @returns {PhotoBlob} */
function toBlob(row) {
  return {
    clubId: Number(row.club_id),
    sha256: String(row.sha256),
    sizeName: /** @type {PhotoBlob['sizeName']} */ (String(row.size_name)),
    bytes: Number(row.bytes),
    storageKey: String(row.storage_key),
  };
}

/** @param {import('../sqlite.js').Db} db */
export function photosRepo(db) {
  return {
    /**
     * The fingerprints of `sha256s` the club hasn't sent yet.
     * @param {number} clubId
     * @param {readonly string[]} sha256s
     * @returns {string[]}
     */
    missing(clubId, sha256s) {
      const held = db.prepare('SELECT 1 FROM photo_blobs WHERE club_id = ? AND sha256 = ?');
      return [...new Set(sha256s)].filter((sha) => !held.get(clubId, sha));
    },

    /**
     * @param {number} clubId
     * @param {string} sha256
     * @returns {PhotoBlob | null}
     */
    blob(clubId, sha256) {
      const row = db
        .prepare('SELECT * FROM photo_blobs WHERE club_id = ? AND sha256 = ?')
        .get(clubId, sha256);
      return row ? toBlob(row) : null;
    },

    /**
     * Record a stored file. A second record of the same file changes nothing.
     * @param {Omit<PhotoBlob, never>} blob
     * @returns {boolean} Whether it was new.
     */
    addBlob({ clubId, sha256, sizeName, bytes, storageKey }) {
      const result = db
        .prepare(
          `INSERT INTO photo_blobs (club_id, sha256, size_name, bytes, storage_key, created_at)
           VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (club_id, sha256) DO NOTHING`,
        )
        .run(clubId, sha256, sizeName, bytes, storageKey, db.clock());
      return Number(result.changes) > 0;
    },

    /**
     * Bytes of photo files the club holds on live.
     * @param {number} clubId
     */
    usage(clubId) {
      const row = db
        .prepare('SELECT COALESCE(SUM(bytes), 0) AS n FROM photo_blobs WHERE club_id = ?')
        .get(clubId);
      return Number(row?.n ?? 0);
    },

    /**
     * The mark of a photo record, or null when the event never had it.
     * @param {number} eventId
     * @param {number} rowId
     * @returns {number | null}
     */
    mark(eventId, rowId) {
      const row = db
        .prepare('SELECT mark FROM event_photos WHERE event_id = ? AND row_id = ?')
        .get(eventId, rowId);
      return row ? Number(row.mark) : null;
    },

    /**
     * Store a photo record (or its removal, with `data` null) at `mark`.
     * @param {number} eventId
     * @param {number} rowId
     * @param {number} mark
     * @param {PhotoData | null} data
     */
    put(eventId, rowId, mark, data) {
      db.prepare(
        `INSERT INTO event_photos (event_id, row_id, mark, data, sha256, thumb_sha256)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (event_id, row_id) DO UPDATE SET mark = excluded.mark, data = excluded.data,
           sha256 = excluded.sha256, thumb_sha256 = excluded.thumb_sha256`,
      ).run(
        eventId,
        rowId,
        mark,
        data ? JSON.stringify(data) : null,
        data?.sha256 ?? null,
        data?.thumbSha256 ?? null,
      );
    },

    /**
     * A whole-event send: every photo it doesn't hold is removed at its id.
     * @param {number} eventId
     * @param {number} mark
     */
    removeAll(eventId, mark) {
      db.prepare(
        'UPDATE event_photos SET mark = ?, data = NULL, sha256 = NULL, thumb_sha256 = NULL WHERE event_id = ?',
      ).run(mark, eventId);
    },

    /**
     * Forget the event's photo records (RM started a new epoch).
     * @param {number} eventId
     */
    clear(eventId) {
      db.prepare('DELETE FROM event_photos WHERE event_id = ?').run(eventId);
    },

    /**
     * The event's photos that can be shown: the event and the photo not removed, both files
     * here, not hidden by the club. Newest RM id first.
     * @param {number} clubId
     * @param {number} eventId
     * @returns {ShownPhoto[]}
     */
    shown(clubId, eventId) {
      return db
        .prepare(
          `SELECT p.row_id, p.data, d.storage_key AS display_key, t.storage_key AS thumb_key
           FROM event_photos p
           JOIN events e ON e.id = p.event_id AND e.club_id = ? AND e.removed_at IS NULL
           JOIN photo_blobs d ON d.club_id = ? AND d.sha256 = p.sha256
           JOIN photo_blobs t ON t.club_id = ? AND t.sha256 = p.thumb_sha256
           WHERE p.event_id = ? AND p.data IS NOT NULL
             AND NOT EXISTS (SELECT 1 FROM photo_hides h WHERE h.club_id = ? AND h.sha256 = p.sha256)
           ORDER BY p.row_id DESC`,
        )
        .all(clubId, clubId, clubId, eventId, clubId)
        .map((row) => ({
          .../** @type {PhotoData} */ (JSON.parse(String(row.data))),
          rowId: Number(row.row_id),
          displayKey: String(row.display_key),
          thumbKey: String(row.thumb_key),
        }));
    },

    /**
     * The club's events with a photo that this file, just stored, lets show: its record uses the
     * file, both its files are here now, and the club hasn't hidden it.
     * @param {number} clubId
     * @param {string} sha256
     * @returns {{ eventId: number, pathId: string }[]}
     */
    eventsShowing(clubId, sha256) {
      return db
        .prepare(
          `SELECT DISTINCT e.id, e.path_id FROM event_photos p
           JOIN events e ON e.id = p.event_id AND e.club_id = ? AND e.removed_at IS NULL
           JOIN photo_blobs d ON d.club_id = e.club_id AND d.sha256 = p.sha256
           JOIN photo_blobs t ON t.club_id = e.club_id AND t.sha256 = p.thumb_sha256
           WHERE p.data IS NOT NULL AND (p.sha256 = ? OR p.thumb_sha256 = ?)
             AND NOT EXISTS (SELECT 1 FROM photo_hides h
                             WHERE h.club_id = e.club_id AND h.sha256 = p.sha256)`,
        )
        .all(clubId, sha256, sha256)
        .map((row) => ({ eventId: Number(row.id), pathId: String(row.path_id) }));
    },

    /**
     * Hide a photo on live, by its display copy, whatever RM sends later (L20).
     * @param {number} clubId
     * @param {string} sha256
     */
    hide(clubId, sha256) {
      db.prepare(
        'INSERT INTO photo_hides (club_id, sha256, hidden_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING',
      ).run(clubId, sha256, db.clock());
    },
  };
}
