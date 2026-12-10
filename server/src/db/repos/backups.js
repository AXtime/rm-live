// SPDX-License-Identifier: AGPL-3.0-only

/**
 * A club's cloud backup. The file is in file storage, encrypted.
 * @typedef {object} Backup
 * @property {string} id
 * @property {number} clubId
 * @property {'axtbak' | 'rm2'} format
 * @property {string} label
 * @property {string} fileName
 * @property {number} size Bytes as RM sent them.
 * @property {string} sha256 Hex, of the bytes as RM sent them.
 * @property {string} storageKey
 * @property {number} createdAt
 */

const COLUMNS = 'id, club_id, format, label, file_name, size, sha256, storage_key, created_at';

/** @param {Record<string, any>} row @returns {Backup} */
function toBackup(row) {
  return {
    id: String(row.id),
    clubId: Number(row.club_id),
    format: row.format === 'rm2' ? 'rm2' : 'axtbak',
    label: String(row.label),
    fileName: String(row.file_name),
    size: Number(row.size),
    sha256: String(row.sha256),
    storageKey: String(row.storage_key),
    createdAt: Number(row.created_at),
  };
}

/** @param {import('../sqlite.js').Db} db */
export function backupsRepo(db) {
  return {
    /**
     * The club's backups, newest first, optionally of one format.
     * @param {number} clubId
     * @param {'axtbak' | 'rm2'} [format]
     * @returns {Backup[]}
     */
    list(clubId, format) {
      const rows = format
        ? db
            .prepare(
              `SELECT ${COLUMNS} FROM backups WHERE club_id = ? AND format = ?
               ORDER BY created_at DESC, id`,
            )
            .all(clubId, format)
        : db
            .prepare(
              `SELECT ${COLUMNS} FROM backups WHERE club_id = ? ORDER BY created_at DESC, id`,
            )
            .all(clubId);
      return rows.map(toBackup);
    },

    /** @param {number} clubId @param {string} id @returns {Backup | null} */
    get(clubId, id) {
      const row = db
        .prepare(`SELECT ${COLUMNS} FROM backups WHERE club_id = ? AND id = ?`)
        .get(clubId, id);
      return row ? toBackup(row) : null;
    },

    /** @param {number} clubId @param {string} fileName @returns {Backup | null} */
    byFileName(clubId, fileName) {
      const row = db
        .prepare(`SELECT ${COLUMNS} FROM backups WHERE club_id = ? AND file_name = ?`)
        .get(clubId, fileName);
      return row ? toBackup(row) : null;
    },

    /** How many backups the club has and their total size. @param {number} clubId */
    usage(clubId) {
      const row = db
        .prepare(
          'SELECT COUNT(*) AS n, COALESCE(SUM(size), 0) AS bytes FROM backups WHERE club_id = ?',
        )
        .get(clubId);
      return { count: Number(row?.n ?? 0), bytes: Number(row?.bytes ?? 0) };
    },

    /**
     * @param {Omit<Backup, 'createdAt'> & { createdAt?: number }} b `createdAt` defaults to now;
     *   backups brought over from the old site keep the time RM made them.
     * @returns {Backup}
     */
    insert(b) {
      db.prepare(
        `INSERT INTO backups (id, club_id, format, label, file_name, size, sha256, storage_key,
           created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        b.id,
        b.clubId,
        b.format,
        b.label,
        b.fileName,
        b.size,
        b.sha256,
        b.storageKey,
        b.createdAt ?? db.clock(),
      );
      return /** @type {Backup} */ (this.get(b.clubId, b.id));
    },

    /** @param {number} clubId @param {string} id @returns {boolean} Whether it existed. */
    remove(clubId, id) {
      return (
        db.prepare('DELETE FROM backups WHERE club_id = ? AND id = ?').run(clubId, id).changes > 0
      );
    },
  };
}
