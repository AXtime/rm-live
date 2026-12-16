// SPDX-License-Identifier: AGPL-3.0-only

/**
 * An RM 2.3 cloud backup brought over from the old site (L7). The file is in file storage,
 * encrypted, like a club's own backups.
 * @typedef {object} OldBackup
 * @property {string} id
 * @property {string | null} keyHash SHA-256 of the club's old cloud key, if the zip had one.
 * @property {string} oldClubId
 * @property {string} clubName
 * @property {string} label
 * @property {string} fileName
 * @property {number} size
 * @property {string} sha256
 * @property {string} storageKey
 * @property {number} madeAt
 * @property {number} importedAt
 * @property {number | null} claimedClubId
 * @property {number | null} claimedAt
 */

const COLUMNS = `id, key_hash, old_club_id, club_name, label, file_name, size, sha256, storage_key,
  made_at, imported_at, claimed_club_id, claimed_at`;

/** @param {Record<string, any>} row @returns {OldBackup} */
function toOldBackup(row) {
  return {
    id: String(row.id),
    keyHash: row.key_hash == null ? null : String(row.key_hash),
    oldClubId: String(row.old_club_id),
    clubName: String(row.club_name),
    label: String(row.label),
    fileName: String(row.file_name),
    size: Number(row.size),
    sha256: String(row.sha256),
    storageKey: String(row.storage_key),
    madeAt: Number(row.made_at),
    importedAt: Number(row.imported_at),
    claimedClubId: row.claimed_club_id == null ? null : Number(row.claimed_club_id),
    claimedAt: row.claimed_at == null ? null : Number(row.claimed_at),
  };
}

/**
 * One old club's unclaimed backups, as the site admin sees them.
 * @typedef {object} OldBackupGroup
 * @property {string} oldClubId
 * @property {string} clubName
 * @property {boolean} hasKey Whether the zips held a cloud key, so the club can claim them.
 * @property {number} count
 * @property {number} bytes
 * @property {number} firstMadeAt
 * @property {number} lastMadeAt
 */

/** @param {import('../sqlite.js').Db} db */
export function oldBackupsRepo(db) {
  return {
    /** @param {string} sha256 @returns {boolean} */
    has(sha256) {
      return db.prepare('SELECT 1 FROM old_backups WHERE sha256 = ?').get(sha256) !== undefined;
    },

    /**
     * @param {Omit<OldBackup, 'importedAt' | 'claimedClubId' | 'claimedAt'>} b
     * @returns {OldBackup}
     */
    insert(b) {
      db.prepare(
        `INSERT INTO old_backups (id, key_hash, old_club_id, club_name, label, file_name, size,
           sha256, storage_key, made_at, imported_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        b.id,
        b.keyHash,
        b.oldClubId,
        b.clubName,
        b.label,
        b.fileName,
        b.size,
        b.sha256,
        b.storageKey,
        b.madeAt,
        db.clock(),
      );
      return toOldBackup(
        /** @type {any} */ (
          db.prepare(`SELECT ${COLUMNS} FROM old_backups WHERE id = ?`).get(b.id)
        ),
      );
    },

    /**
     * Unclaimed backups filed under this key, oldest first.
     * @param {string} keyHash
     * @returns {OldBackup[]}
     */
    unclaimedByKey(keyHash) {
      return db
        .prepare(
          `SELECT ${COLUMNS} FROM old_backups WHERE key_hash = ? AND claimed_at IS NULL
           ORDER BY made_at, id`,
        )
        .all(keyHash)
        .map(toOldBackup);
    },

    /**
     * Unclaimed backups from one old club, oldest first.
     * @param {string} oldClubId
     * @returns {OldBackup[]}
     */
    unclaimedByOldClub(oldClubId) {
      return db
        .prepare(
          `SELECT ${COLUMNS} FROM old_backups WHERE old_club_id = ? AND claimed_at IS NULL
           ORDER BY made_at, id`,
        )
        .all(oldClubId)
        .map(toOldBackup);
    },

    /**
     * How many backups have been given to this club. For a club still waiting to be claimed,
     * these are the ones the importer gave it because the club already held their cloud key.
     * @param {number} clubId
     * @returns {number}
     */
    countGivenTo(clubId) {
      const row = /** @type {any} */ (
        db.prepare('SELECT COUNT(*) AS n FROM old_backups WHERE claimed_club_id = ?').get(clubId)
      );
      return Number(row.n);
    },

    /**
     * Mark a backup as claimed by a club.
     * @param {string} id
     * @param {number} clubId
     */
    markClaimed(id, clubId) {
      db.prepare('UPDATE old_backups SET claimed_club_id = ?, claimed_at = ? WHERE id = ?').run(
        clubId,
        db.clock(),
        id,
      );
    },

    /**
     * Unclaimed backups, one group per old club, largest first.
     * @returns {OldBackupGroup[]}
     */
    unclaimedGroups() {
      return db
        .prepare(
          `SELECT old_club_id, MAX(club_name) AS club_name, MAX(key_hash IS NOT NULL) AS has_key,
             COUNT(*) AS n, SUM(size) AS bytes, MIN(made_at) AS first, MAX(made_at) AS last
           FROM old_backups WHERE claimed_at IS NULL
           GROUP BY old_club_id ORDER BY n DESC, old_club_id`,
        )
        .all()
        .map((r) => ({
          oldClubId: String(r.old_club_id),
          clubName: String(r.club_name),
          hasKey: Boolean(r.has_key),
          count: Number(r.n),
          bytes: Number(r.bytes),
          firstMadeAt: Number(r.first),
          lastMadeAt: Number(r.last),
        }));
    },
  };
}
