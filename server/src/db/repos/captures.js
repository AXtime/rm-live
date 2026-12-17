// SPDX-License-Identifier: AGPL-3.0-only

// Timer captures from RM's timer test (L33) and event-day recordings from RM's event page: see
// migrations 022 and 027.

/**
 * @typedef {object} Capture
 * @property {string} id The receipt.
 * @property {'guided' | 'event-day' | 'live' | 'recording'} mode
 * @property {string} timer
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
        `INSERT INTO captures (id, mode, timer, club_name, note, rm_version, files, size, sha256,
           storage_key, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        c.id,
        c.mode,
        c.timer,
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
