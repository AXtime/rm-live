// SPDX-License-Identifier: AGPL-3.0-only

// Timer captures from RM's timer test (L33) and event-day recordings from RM's event page: see
// migrations 022, 027 and 029 (the club that sent each, and clubs stopped from sending).

/**
 * @typedef {object} Capture
 * @property {string} id The receipt.
 * @property {'guided' | 'event-day' | 'live' | 'recording'} mode
 * @property {string} timer
 * @property {number | null} clubId The club whose key sent it (null before keys were needed).
 * @property {string} clubName
 * @property {string} note
 * @property {string} rmVersion
 * @property {string[]} files
 * @property {number} size
 * @property {string} sha256
 * @property {string} storageKey
 * @property {number} createdAt
 * @property {number | null} downloadedAt
 */

/** @param {Record<string, any>} row @returns {Capture} */
function toCapture(row) {
  let files = [];
  try {
    files = JSON.parse(String(row.files));
  } catch {
    // Written by this code only, so never expected; an empty list is a safe answer.
  }
  return {
    id: String(row.id),
    mode: ['event-day', 'live', 'recording'].includes(row.mode) ? row.mode : 'guided',
    timer: String(row.timer),
    clubId: row.club_id == null ? null : Number(row.club_id),
    clubName: String(row.club_name),
    note: String(row.note),
    rmVersion: String(row.rm_version),
    files: Array.isArray(files) ? files.map(String) : [],
    size: Number(row.size),
    sha256: String(row.sha256),
    storageKey: String(row.storage_key),
    createdAt: Number(row.created_at),
    downloadedAt: row.downloaded_at == null ? null : Number(row.downloaded_at),
  };
}

/** @param {import('../sqlite.js').Db} db */
export function capturesRepo(db) {
  return {
    /** @param {Omit<Capture, 'createdAt' | 'downloadedAt'>} c @returns {Capture} */
    insert(c) {
      const now = db.clock();
      db.prepare(
        `INSERT INTO captures (id, mode, timer, club_id, club_name, note, rm_version, files, size,
           sha256, storage_key, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        c.id,
        c.mode,
        c.timer,
        c.clubId,
        c.clubName,
        c.note,
        c.rmVersion,
        JSON.stringify(c.files),
        c.size,
        c.sha256,
        c.storageKey,
        now,
      );
      return { ...c, createdAt: now, downloadedAt: null };
    },

    /** @param {string} id @returns {Capture | null} */
    get(id) {
      const row = db.prepare('SELECT * FROM captures WHERE id = ?').get(id);
      return row ? toCapture(row) : null;
    },

    /** Every capture, newest first. @returns {Capture[]} */
    list() {
      return db.prepare('SELECT * FROM captures ORDER BY created_at DESC, id').all().map(toCapture);
    },

    /** How many captures are kept, and their bytes. */
    usage() {
      const row = db
        .prepare('SELECT COUNT(*) AS n, COALESCE(SUM(size), 0) AS bytes FROM captures')
        .get();
      return { count: Number(row?.n ?? 0), bytes: Number(row?.bytes ?? 0) };
    },

    /** Captures received since `since` (epoch ms). @param {number} since @returns {number} */
    countSince(since) {
      const row = db.prepare('SELECT COUNT(*) AS n FROM captures WHERE created_at >= ?').get(since);
      return Number(row?.n ?? 0);
    },

    /**
     * Captures one club sent since `since` (epoch ms).
     * @param {number} clubId
     * @param {number} since
     * @returns {number}
     */
    countForClubSince(clubId, since) {
      const row = db
        .prepare('SELECT COUNT(*) AS n FROM captures WHERE club_id = ? AND created_at >= ?')
        .get(clubId, since);
      return Number(row?.n ?? 0);
    },

    /** Note the first download. @param {string} id */
    markDownloaded(id) {
      db.prepare(
        'UPDATE captures SET downloaded_at = ? WHERE id = ? AND downloaded_at IS NULL',
      ).run(db.clock(), id);
    },

    /** @param {string} id @returns {boolean} Whether there was one. */
    remove(id) {
      return db.prepare('DELETE FROM captures WHERE id = ?').run(id).changes > 0;
    },
  };
}

/**
 * @typedef {object} CaptureBlock A club a site admin stopped from sending captures.
 * @property {number} clubId
 * @property {string} slug
 * @property {string} name
 * @property {number} blockedAt
 */

/** @param {import('../sqlite.js').Db} db */
export function captureBlocksRepo(db) {
  return {
    /** @param {number} clubId @returns {boolean} */
    isBlocked(clubId) {
      return Boolean(db.prepare('SELECT 1 AS x FROM capture_blocks WHERE club_id = ?').get(clubId));
    },

    /**
     * Stops (or with `blocked` false, lets again) a club send captures.
     * @param {number} clubId
     * @param {boolean} blocked
     * @param {number | null} userId Who did it.
     * @returns {boolean} Whether anything changed.
     */
    set(clubId, blocked, userId) {
      if (!blocked) {
        return db.prepare('DELETE FROM capture_blocks WHERE club_id = ?').run(clubId).changes > 0;
      }
      return (
        db
          .prepare(
            `INSERT INTO capture_blocks (club_id, blocked_at, blocked_by) VALUES (?, ?, ?)
             ON CONFLICT (club_id) DO NOTHING`,
          )
          .run(clubId, db.clock(), userId).changes > 0
      );
    },

    /** Every blocked club, by name. @returns {CaptureBlock[]} */
    list() {
      return db
        .prepare(
          `SELECT b.club_id, b.blocked_at, c.slug, c.name FROM capture_blocks b
           JOIN clubs c ON c.id = b.club_id ORDER BY c.name COLLATE NOCASE, c.id`,
        )
        .all()
        .map((r) => ({
          clubId: Number(r.club_id),
          slug: String(r.slug),
          name: String(r.name),
          blockedAt: Number(r.blocked_at),
        }));
    },
  };
}
