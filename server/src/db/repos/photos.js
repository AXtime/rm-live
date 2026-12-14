// SPDX-License-Identifier: AGPL-3.0-only

import { VISIBLE } from './events.js';

// Photos from RM (L18): the files each club sent, the photo records of each event, the photos a
// club hid or deleted on live and viewers' reports (L20). See migrations 017 and 018.

/** Files no photo record uses are kept this long first: RM may send a file before its record. */
export const UNUSED_FILE_GRACE_MS = 7 * 24 * 60 * 60 * 1000;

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

/**
 * A photo as the club admin's Photos page lists it (L20): every current record, hidden or not.
 * @typedef {PhotoData & { rowId: number, displayKey: string | null, thumbKey: string | null,
 *   hidden: boolean, filesRemoved: boolean, openReports: number }} AdminPhoto
 */

/**
 * @typedef {object} PhotoReport
 * @property {number} id
 * @property {number} eventId
 * @property {string} pathId
 * @property {string} eventName
 * @property {string} eventDate
 * @property {number} rowId
 * @property {string} sha256
 * @property {'me' | 'inappropriate' | 'other'} reason
 * @property {string} note
 * @property {number} createdAt
 * @property {string | null} thumbKey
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
      return [...new Set(sha256s)].filter(
        (sha) => !held.get(clubId, sha) && !this.deletedFile(clubId, sha),
      );
    },

    /**
     * Whether a file belongs only to photos the club deleted on live (L20): RM isn't asked for
     * it, and a copy it sends anyway isn't kept. A file another photo still uses (a later photo
     * with the deleted one's display copy as its thumbnail, say) is wanted.
     * @param {number} clubId
     * @param {string} sha256
     */
    deletedFile(clubId, sha256) {
      const row = db
        .prepare(
          `SELECT
             (EXISTS (SELECT 1 FROM photo_hides WHERE club_id = ?1 AND sha256 = ?2
                      AND files_removed = 1)
              OR EXISTS (SELECT 1 FROM event_photos p JOIN events e ON e.id = p.event_id
                         JOIN photo_hides h ON h.club_id = e.club_id AND h.sha256 = p.sha256
                           AND h.files_removed = 1
                         WHERE e.club_id = ?1 AND p.thumb_sha256 = ?2))
             AND NOT EXISTS (SELECT 1 FROM event_photos p JOIN events e ON e.id = p.event_id
                             WHERE e.club_id = ?1 AND p.data IS NOT NULL
                               AND (p.sha256 = ?2 OR p.thumb_sha256 = ?2)
                               AND NOT EXISTS (SELECT 1 FROM photo_hides h
                                               WHERE h.club_id = ?1 AND h.sha256 = p.sha256
                                                 AND h.files_removed = 1)) AS gone`,
        )
        .get(clubId, sha256);
      return row?.gone === 1;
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

    /**
     * Show a hidden photo again, unless it was deleted (its files are gone).
     * @param {number} clubId
     * @param {string} sha256
     * @returns {boolean} Whether it was hidden and now isn't.
     */
    unhide(clubId, sha256) {
      const result = db
        .prepare('DELETE FROM photo_hides WHERE club_id = ? AND sha256 = ? AND files_removed = 0')
        .run(clubId, sha256);
      return Number(result.changes) > 0;
    },

    /**
     * Whether the club hid the photo, and whether it deleted it.
     * @param {number} clubId
     * @param {string} sha256
     * @returns {{ hidden: boolean, filesRemoved: boolean }}
     */
    hideState(clubId, sha256) {
      const row = db
        .prepare('SELECT files_removed FROM photo_hides WHERE club_id = ? AND sha256 = ?')
        .get(clubId, sha256);
      return { hidden: row !== undefined, filesRemoved: row?.files_removed === 1 };
    },

    /**
     * Delete a photo on live: hidden for good, and its files no other photo uses are dropped. Queue the keys returned for removal in the same transaction.
     * @param {number} clubId
     * @param {string} sha256 The display copy.
     * @returns {string[]} Storage keys of the files dropped.
     */
    deleteFiles(clubId, sha256) {
      db.prepare(
        `INSERT INTO photo_hides (club_id, sha256, hidden_at, files_removed) VALUES (?, ?, ?, 1)
         ON CONFLICT (club_id, sha256) DO UPDATE SET files_removed = 1`,
      ).run(clubId, sha256, db.clock());
      const thumbs = db
        .prepare(
          `SELECT DISTINCT p.thumb_sha256 AS sha FROM event_photos p
           JOIN events e ON e.id = p.event_id AND e.club_id = ?
           WHERE p.sha256 = ? AND p.thumb_sha256 IS NOT NULL`,
        )
        .all(clubId, sha256)
        .map((r) => String(r.sha));
      // A file another photo uses stays, unless that photo was deleted too (a hidden one may be
      // shown again).
      const inUse = db.prepare(
        `SELECT 1 FROM event_photos p JOIN events e ON e.id = p.event_id AND e.club_id = ?
         WHERE p.data IS NOT NULL AND (p.sha256 = ? OR p.thumb_sha256 = ?)
           AND NOT EXISTS (SELECT 1 FROM photo_hides h WHERE h.club_id = ? AND h.sha256 = p.sha256
                           AND h.files_removed = 1)`,
      );
      const take = db.prepare(
        'DELETE FROM photo_blobs WHERE club_id = ? AND sha256 = ? RETURNING storage_key',
      );
      /** @type {string[]} */
      const keys = [];
      for (const sha of new Set([sha256, ...thumbs])) {
        if (inUse.get(clubId, sha, sha, clubId)) continue;
        const row = take.get(clubId, sha);
        if (row) keys.push(String(row.storage_key));
      }
      return keys;
    },

    /**
     * The club's events that have photos (deleted ones aside), with counts, newest first (L20).
     * @param {number} clubId
     * @returns {{ pathId: string, name: string, date: string, photos: number, hidden: number }[]}
     */
    adminEvents(clubId) {
      return db
        .prepare(
          `SELECT e.path_id, e.name, e.date, COUNT(*) AS photos,
             SUM(EXISTS (SELECT 1 FROM photo_hides h WHERE h.club_id = e.club_id
                         AND h.sha256 = p.sha256)) AS hidden
           FROM event_photos p JOIN events e ON e.id = p.event_id
           WHERE e.club_id = ? AND e.removed_at IS NULL AND p.data IS NOT NULL
             AND NOT EXISTS (SELECT 1 FROM photo_hides g WHERE g.club_id = e.club_id
                             AND g.sha256 = p.sha256 AND g.files_removed = 1)
           GROUP BY e.id ORDER BY e.date DESC, e.id DESC`,
        )
        .all(clubId)
        .map((r) => ({
          pathId: String(r.path_id),
          name: String(r.name),
          date: String(r.date),
          photos: Number(r.photos),
          hidden: Number(r.hidden ?? 0),
        }));
    },

    /**
     * The event's current photos, hidden or not (deleted ones aside), for the club admin (L20).
     * @param {number} clubId
     * @param {number} eventId
     * @returns {AdminPhoto[]}
     */
    adminList(clubId, eventId) {
      return db
        .prepare(
          `SELECT p.row_id, p.data, d.storage_key AS display_key, t.storage_key AS thumb_key,
             h.sha256 IS NOT NULL AS hidden, COALESCE(h.files_removed, 0) AS files_removed,
             (SELECT COUNT(*) FROM photo_reports r WHERE r.club_id = ? AND r.sha256 = p.sha256
              AND r.closed_at IS NULL) AS open_reports
           FROM event_photos p
           LEFT JOIN photo_blobs d ON d.club_id = ? AND d.sha256 = p.sha256
           LEFT JOIN photo_blobs t ON t.club_id = ? AND t.sha256 = p.thumb_sha256
           LEFT JOIN photo_hides h ON h.club_id = ? AND h.sha256 = p.sha256
           WHERE p.event_id = ? AND p.data IS NOT NULL AND COALESCE(h.files_removed, 0) = 0
           ORDER BY p.row_id DESC`,
        )
        .all(clubId, clubId, clubId, clubId, eventId)
        .map((row) => ({
          .../** @type {PhotoData} */ (JSON.parse(String(row.data))),
          rowId: Number(row.row_id),
          displayKey: row.display_key == null ? null : String(row.display_key),
          thumbKey: row.thumb_key == null ? null : String(row.thumb_key),
          hidden: row.hidden === 1,
          filesRemoved: row.files_removed === 1,
          openReports: Number(row.open_reports),
        }));
    },

    /**
     * The current record of one of the event's photos.
     * @param {number} eventId
     * @param {number} rowId
     * @returns {PhotoData | null}
     */
    record(eventId, rowId) {
      const row = db
        .prepare(
          'SELECT data FROM event_photos WHERE event_id = ? AND row_id = ? AND data IS NOT NULL',
        )
        .get(eventId, rowId);
      return row ? /** @type {PhotoData} */ (JSON.parse(String(row.data))) : null;
    },

    /**
     * The club's events showing (or holding) a photo by its display copy, to tell their viewers.
     * @param {number} clubId
     * @param {string} sha256
     * @returns {{ eventId: number, pathId: string }[]}
     */
    eventsWith(clubId, sha256) {
      return db
        .prepare(
          `SELECT DISTINCT e.id, e.path_id FROM event_photos p
           JOIN events e ON e.id = p.event_id AND e.club_id = ? AND e.removed_at IS NULL
           WHERE p.data IS NOT NULL AND p.sha256 = ?`,
        )
        .all(clubId, sha256)
        .map((row) => ({ eventId: Number(row.id), pathId: String(row.path_id) }));
    },

    /**
     * The display copies of the event's current photos, deleted ones aside.
     * @param {number} eventId
     * @returns {string[]}
     */
    eventShas(eventId) {
      return db
        .prepare(
          `SELECT DISTINCT p.sha256 FROM event_photos p JOIN events e ON e.id = p.event_id
           WHERE p.event_id = ? AND p.data IS NOT NULL AND p.sha256 IS NOT NULL
             AND NOT EXISTS (SELECT 1 FROM photo_hides h WHERE h.club_id = e.club_id
                             AND h.sha256 = p.sha256 AND h.files_removed = 1)`,
        )
        .all(eventId)
        .map((r) => String(r.sha256));
    },

    /**
     * The club's newest shown photos across the events the public pages show (the club home).
     * @param {number} clubId
     * @param {number} limit
     * @returns {(ShownPhoto & { pathId: string, eventName: string })[]}
     */
    recent(clubId, limit) {
      return db
        .prepare(
          `SELECT p.row_id, p.data, d.storage_key AS display_key, t.storage_key AS thumb_key,
             e.path_id, e.name
           FROM event_photos p
           JOIN events e ON e.id = p.event_id
           JOIN photo_blobs d ON d.club_id = e.club_id AND d.sha256 = p.sha256
           JOIN photo_blobs t ON t.club_id = e.club_id AND t.sha256 = p.thumb_sha256
           WHERE p.event_id IN (SELECT id FROM events WHERE club_id = ? AND ${VISIBLE})
             AND p.data IS NOT NULL
             AND NOT EXISTS (SELECT 1 FROM photo_hides h WHERE h.club_id = e.club_id
                             AND h.sha256 = p.sha256)
           ORDER BY e.date DESC, e.id DESC, p.row_id DESC LIMIT ?`,
        )
        .all(clubId, limit)
        .map((row) => ({
          .../** @type {PhotoData} */ (JSON.parse(String(row.data))),
          rowId: Number(row.row_id),
          displayKey: String(row.display_key),
          thumbKey: String(row.thumb_key),
          pathId: String(row.path_id),
          eventName: String(row.name),
        }));
    },

    /**
     * Files no current photo record uses, sent before `before` (every club), and files of
     * deleted photos that RM sent again. They are dropped: queue the keys returned for removal
     * in the same transaction.
     * @param {number} before
     * @param {number} limit
     * @returns {string[]}
     */
    dropUnused(before, limit) {
      const unused = db
        .prepare(
          `SELECT b.club_id, b.sha256 FROM photo_blobs b
           WHERE b.created_at < ? AND NOT EXISTS (
             SELECT 1 FROM event_photos p JOIN events e ON e.id = p.event_id
             WHERE e.club_id = b.club_id AND p.data IS NOT NULL
               AND (p.sha256 = b.sha256 OR p.thumb_sha256 = b.sha256)
               AND NOT EXISTS (SELECT 1 FROM photo_hides h WHERE h.club_id = b.club_id
                               AND h.sha256 = p.sha256 AND h.files_removed = 1))
           LIMIT ?`,
        )
        .all(before, limit);
      const take = db.prepare(
        'DELETE FROM photo_blobs WHERE club_id = ? AND sha256 = ? RETURNING storage_key',
      );
      return unused.flatMap((r) => {
        const row = take.get(r.club_id, r.sha256);
        return row ? [String(row.storage_key)] : [];
      });
    },

    // --- Reports (L20) ---

    /**
     * @param {{ clubId: number, eventId: number, rowId: number, sha256: string,
     *   reason: PhotoReport['reason'], note: string }} report
     * @returns {{ id: number, first: boolean }} `first`: no other report of it was open.
     */
    addReport({ clubId, eventId, rowId, sha256, reason, note }) {
      const open = db
        .prepare(
          'SELECT 1 FROM photo_reports WHERE club_id = ? AND sha256 = ? AND closed_at IS NULL',
        )
        .get(clubId, sha256);
      const row = db
        .prepare(
          `INSERT INTO photo_reports (club_id, event_id, row_id, sha256, reason, note, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id`,
        )
        .get(clubId, eventId, rowId, sha256, reason, note, db.clock());
      return { id: Number(row?.id), first: !open };
    },

    /**
     * Reports waiting for an admin, oldest first.
     * @param {number} clubId
     * @returns {PhotoReport[]}
     */
    openReports(clubId) {
      return db
        .prepare(
          `SELECT r.*, e.path_id, e.name AS event_name, e.date AS event_date,
             (SELECT t.storage_key FROM event_photos p
              JOIN photo_blobs t ON t.club_id = r.club_id AND t.sha256 = p.thumb_sha256
              WHERE p.event_id = r.event_id AND p.sha256 = r.sha256 LIMIT 1) AS thumb_key
           FROM photo_reports r JOIN events e ON e.id = r.event_id
           WHERE r.club_id = ? AND r.closed_at IS NULL ORDER BY r.id LIMIT 500`,
        )
        .all(clubId)
        .map((r) => ({
          id: Number(r.id),
          eventId: Number(r.event_id),
          pathId: String(r.path_id),
          eventName: String(r.event_name),
          eventDate: String(r.event_date),
          rowId: Number(r.row_id),
          sha256: String(r.sha256),
          reason: /** @type {PhotoReport['reason']} */ (String(r.reason)),
          note: String(r.note),
          createdAt: Number(r.created_at),
          thumbKey: r.thumb_key == null ? null : String(r.thumb_key),
        }));
    },

    /**
     * Close the open reports of a photo (it was hidden or deleted), or one report (dismissed).
     * @param {number} clubId
     * @param {{ sha256?: string, id?: number }} which
     * @returns {number} How many were closed.
     */
    closeReports(clubId, { sha256, id }) {
      const result =
        id !== undefined
          ? db
              .prepare(
                'UPDATE photo_reports SET closed_at = ? WHERE club_id = ? AND id = ? AND closed_at IS NULL',
              )
              .run(db.clock(), clubId, id)
          : db
              .prepare(
                'UPDATE photo_reports SET closed_at = ? WHERE club_id = ? AND sha256 = ? AND closed_at IS NULL',
              )
              .run(db.clock(), clubId, sha256 ?? '');
      return Number(result.changes);
    },
  };
}
