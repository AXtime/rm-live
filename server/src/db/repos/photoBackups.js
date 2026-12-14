// SPDX-License-Identifier: AGPL-3.0-only

// Photo backups from RM 3 (L21): originals and private photos, encrypted in file storage. See
// migration 019.

/**
 * @typedef {object} PhotoBackup
 * @property {number} clubId
 * @property {string} sha256
 * @property {number} bytes
 * @property {string} storageKey
 * @property {number} createdAt
 */

/** @param {Record<string, any>} row @returns {PhotoBackup} */
function toBackup(row) {
  return {
    clubId: Number(row.club_id),
    sha256: String(row.sha256),
    bytes: Number(row.bytes),
    storageKey: String(row.storage_key),
    createdAt: Number(row.created_at),
  };
}

/** @param {import('../sqlite.js').Db} db */
export function photoBackupsRepo(db) {
  return {
    /**
     * @param {number} clubId
     * @param {string} sha256
     * @returns {PhotoBackup | null}
     */
    get(clubId, sha256) {
      const row = db
        .prepare('SELECT * FROM photo_backups WHERE club_id = ? AND sha256 = ?')
        .get(clubId, sha256);
      return row ? toBackup(row) : null;
    },

    /**
     * The club's photo backups by fingerprint, a page at a time.
     * @param {number} clubId
     * @param {{ after?: string, limit: number }} page
     * @returns {PhotoBackup[]}
     */
    list(clubId, { after = '', limit }) {
      return db
        .prepare(
          'SELECT * FROM photo_backups WHERE club_id = ? AND sha256 > ? ORDER BY sha256 LIMIT ?',
        )
        .all(clubId, after, limit)
        .map(toBackup);
    },

    /**
     * How many photo backups the club keeps, and their bytes.
     * @param {number} clubId
     */
    usage(clubId) {
      const row = db
        .prepare(
          'SELECT COUNT(*) AS n, COALESCE(SUM(bytes), 0) AS bytes FROM photo_backups WHERE club_id = ?',
        )
        .get(clubId);
      return { count: Number(row?.n ?? 0), bytes: Number(row?.bytes ?? 0) };
    },

    /**
     * Record a stored backup. A second record of the same file changes nothing.
     * @param {Omit<PhotoBackup, 'createdAt'>} b
     * @returns {boolean} Whether it was new.
     */
    insert({ clubId, sha256, bytes, storageKey }) {
      const result = db
        .prepare(
          `INSERT INTO photo_backups (club_id, sha256, bytes, storage_key, created_at)
           VALUES (?, ?, ?, ?, ?) ON CONFLICT (club_id, sha256) DO NOTHING`,
        )
        .run(clubId, sha256, bytes, storageKey, db.clock());
      return Number(result.changes) > 0;
    },

    /**
     * Forget a backup. Queue the storage key returned for removal in the same transaction.
     * @param {number} clubId
     * @param {string} sha256
     * @returns {string | null}
     */
    remove(clubId, sha256) {
      const row = db
        .prepare('DELETE FROM photo_backups WHERE club_id = ? AND sha256 = ? RETURNING storage_key')
        .get(clubId, sha256);
      return row ? String(row.storage_key) : null;
    },
  };
}
