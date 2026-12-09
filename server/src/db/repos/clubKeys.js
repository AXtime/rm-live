// SPDX-License-Identifier: AGPL-3.0-only

/**
 * A club key as shown to people: never the key itself or its hash.
 * @typedef {object} ClubKey
 * @property {number} id
 * @property {number} clubId
 * @property {'rm3' | 'rm2-legacy'} kind
 * @property {string} prefix
 * @property {number} createdAt
 * @property {number | null} lastUsedAt
 * @property {number | null} revokedAt
 */

/** @param {Record<string, any>} row @returns {ClubKey} */
function toKey(row) {
  return {
    id: Number(row.id),
    clubId: Number(row.club_id),
    kind: /** @type {'rm3' | 'rm2-legacy'} */ (String(row.kind)),
    prefix: String(row.prefix),
    createdAt: Number(row.created_at),
    lastUsedAt: row.last_used_at == null ? null : Number(row.last_used_at),
    revokedAt: row.revoked_at == null ? null : Number(row.revoked_at),
  };
}

const COLUMNS = 'id, club_id, kind, prefix, created_at, last_used_at, revoked_at';

/** @param {import('../sqlite.js').Db} db */
export function clubKeysRepo(db) {
  return {
    /**
     * Revoke the club's live keys of this kind and store a new one.
     * @param {{ clubId: number, kind: 'rm3' | 'rm2-legacy', keyHash: string, prefix: string, createdBy: number | null }} k
     * @returns {ClubKey}
     */
    replace({ clubId, kind, keyHash, prefix, createdBy }) {
      const now = db.clock();
      db.prepare(
        `UPDATE club_keys SET revoked_at = ? WHERE club_id = ? AND kind = ? AND revoked_at IS NULL`,
      ).run(now, clubId, kind);
      const { lastInsertRowid } = db
        .prepare(
          `INSERT INTO club_keys (club_id, kind, key_hash, prefix, created_by, created_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
        )
        .run(clubId, kind, keyHash, prefix, createdBy, now);
      return toKey(
        /** @type {any} */ (
          db.prepare(`SELECT ${COLUMNS} FROM club_keys WHERE id = ?`).get(Number(lastInsertRowid))
        ),
      );
    },

    /**
     * The live key of this kind, if the club has one.
     * @param {number} clubId
     * @param {'rm3' | 'rm2-legacy'} kind
     * @returns {ClubKey | null}
     */
    current(clubId, kind) {
      const row = db
        .prepare(
          `SELECT ${COLUMNS} FROM club_keys WHERE club_id = ? AND kind = ? AND revoked_at IS NULL`,
        )
        .get(clubId, kind);
      return row ? toKey(row) : null;
    },

    /**
     * The club a live key belongs to.
     * @param {string} keyHash
     * @returns {ClubKey | null}
     */
    findLive(keyHash) {
      const row = db
        .prepare(`SELECT ${COLUMNS} FROM club_keys WHERE key_hash = ? AND revoked_at IS NULL`)
        .get(keyHash);
      return row ? toKey(row) : null;
    },

    /** @param {number} id */
    touch(id) {
      db.prepare('UPDATE club_keys SET last_used_at = ? WHERE id = ?').run(db.clock(), id);
    },
  };
}
