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
     * @param {{ clubId: number, kind: 'rm3' | 'rm2-legacy', keyHash: string, prefix: string, createdBy: number | null, sealed?: Buffer | null }} k
     *   `sealed`: the key itself, sealed (L12), so it can go to the club's next computer.
     * @returns {ClubKey}
     */
    replace({ clubId, kind, keyHash, prefix, createdBy, sealed = null }) {
      const now = db.clock();
      db.prepare(
        `UPDATE club_keys SET revoked_at = ? WHERE club_id = ? AND kind = ? AND revoked_at IS NULL`,
      ).run(now, clubId, kind);
      const { lastInsertRowid } = db
        .prepare(
          `INSERT INTO club_keys (club_id, kind, key_hash, prefix, created_by, created_at,
             key_sealed) VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(clubId, kind, keyHash, prefix, createdBy, now, sealed);
      return toKey(
        /** @type {any} */ (
          db.prepare(`SELECT ${COLUMNS} FROM club_keys WHERE id = ?`).get(Number(lastInsertRowid))
        ),
      );
    },

    /**
     * Stop the club's live key of this kind working, with no new one (a leaked key, L25b). RM
     * reconnects with a new key from the club admin page. A stopped key is never restored.
     * @param {number} clubId @param {'rm3' | 'rm2-legacy'} kind
     * @returns {boolean} Whether there was a live key.
     */
    revoke(clubId, kind) {
      return (
        Number(
          db
            .prepare(
              'UPDATE club_keys SET revoked_at = ?, stopped_at = ? WHERE club_id = ? AND kind = ? AND revoked_at IS NULL',
            )
            .run(db.clock(), db.clock(), clubId, kind).changes,
        ) > 0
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

    /**
     * The key with this hash, live or revoked (hashes are unique for good).
     * @param {string} keyHash
     * `stopped`: a site admin stopped it (L25), so it must never be restored.
     * @returns {(ClubKey & { revoked: boolean, stopped: boolean }) | null}
     */
    findAny(keyHash) {
      const row = db
        .prepare(`SELECT ${COLUMNS}, stopped_at FROM club_keys WHERE key_hash = ?`)
        .get(keyHash);
      return row
        ? { ...toKey(row), revoked: row.revoked_at != null, stopped: row.stopped_at != null }
        : null;
    },

    /**
     * Make a revoked key live again, revoking the club's other live keys of its kind. A key a
     * site admin stopped stays stopped.
     * @param {number} id
     */
    restore(id) {
      const row = /** @type {any} */ (
        db.prepare('SELECT club_id, kind, stopped_at FROM club_keys WHERE id = ?').get(id)
      );
      if (!row || row.stopped_at != null) return;
      db.prepare(
        `UPDATE club_keys SET revoked_at = ? WHERE club_id = ? AND kind = ? AND revoked_at IS NULL`,
      ).run(db.clock(), row.club_id, row.kind);
      db.prepare('UPDATE club_keys SET revoked_at = NULL WHERE id = ?').run(id);
    },

    /**
     * The club's live RM 3 key, sealed, if live kept it (keys made before L12 are only hashed).
     * @param {number} clubId
     * @returns {{ id: number, sealed: Buffer } | null}
     */
    sealedRm3(clubId) {
      const row = db
        .prepare(
          `SELECT id, key_sealed FROM club_keys
           WHERE club_id = ? AND kind = 'rm3' AND revoked_at IS NULL AND key_sealed IS NOT NULL`,
        )
        .get(clubId);
      return row
        ? { id: Number(row.id), sealed: Buffer.from(/** @type {Uint8Array} */ (row.key_sealed)) }
        : null;
    },

    /** @param {number} id */
    touch(id) {
      db.prepare('UPDATE club_keys SET last_used_at = ? WHERE id = ?').run(db.clock(), id);
    },
  };
}
