// SPDX-License-Identifier: AGPL-3.0-only

/**
 * @typedef {object} Invitation
 * @property {number} id
 * @property {number} clubId
 * @property {string} email
 * @property {'admin' | 'manager'} role
 * @property {number | null} invitedBy
 * @property {number} createdAt
 * @property {number} expiresAt
 * @property {number | null} acceptedAt
 * @property {number | null} revokedAt
 */

const COLUMNS =
  'id, club_id, email, role, invited_by, created_at, expires_at, accepted_at, revoked_at';

/** @param {Record<string, any>} row @returns {Invitation} */
function toInvitation(row) {
  return {
    id: Number(row.id),
    clubId: Number(row.club_id),
    email: String(row.email),
    role: /** @type {'admin' | 'manager'} */ (String(row.role)),
    invitedBy: row.invited_by == null ? null : Number(row.invited_by),
    createdAt: Number(row.created_at),
    expiresAt: Number(row.expires_at),
    acceptedAt: row.accepted_at == null ? null : Number(row.accepted_at),
    revokedAt: row.revoked_at == null ? null : Number(row.revoked_at),
  };
}

/** @param {import('../sqlite.js').Db} db */
export function invitationsRepo(db) {
  return {
    /**
     * Store an invitation, revoking any open one for the same club and address.
     * @param {{ tokenHash: string, clubId: number, email: string, role: 'admin' | 'manager', invitedBy: number, expiresAt: number }} i
     * @returns {Invitation}
     */
    replace(i) {
      const now = db.clock();
      db.prepare(
        `UPDATE invitations SET revoked_at = ? WHERE club_id = ? AND email = ?
           AND accepted_at IS NULL AND revoked_at IS NULL`,
      ).run(now, i.clubId, i.email);
      const { lastInsertRowid } = db
        .prepare(
          `INSERT INTO invitations (token_hash, club_id, email, role, invited_by, created_at,
             expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(i.tokenHash, i.clubId, i.email, i.role, i.invitedBy, now, i.expiresAt);
      return /** @type {Invitation} */ (this.getById(Number(lastInsertRowid)));
    },

    /** @param {number} id @returns {Invitation | null} */
    getById(id) {
      const row = db.prepare(`SELECT ${COLUMNS} FROM invitations WHERE id = ?`).get(id);
      return row ? toInvitation(row) : null;
    },

    /** @param {string} tokenHash @returns {Invitation | null} */
    getByToken(tokenHash) {
      const row = db
        .prepare(`SELECT ${COLUMNS} FROM invitations WHERE token_hash = ?`)
        .get(tokenHash);
      return row ? toInvitation(row) : null;
    },

    /**
     * Open (not accepted, revoked or expired) invitations for a club.
     * @param {number} clubId
     * @returns {Invitation[]}
     */
    listOpen(clubId) {
      return db
        .prepare(
          `SELECT ${COLUMNS} FROM invitations WHERE club_id = ? AND accepted_at IS NULL
             AND revoked_at IS NULL AND expires_at > ? ORDER BY created_at DESC`,
        )
        .all(clubId, db.clock())
        .map(toInvitation);
    },

    /**
     * Mark accepted; false when it was already accepted or revoked (two clicks racing).
     * @param {number} id
     * @param {number} userId
     */
    accept(id, userId) {
      return (
        Number(
          db
            .prepare(
              `UPDATE invitations SET accepted_at = ?, accepted_by = ? WHERE id = ?
                 AND accepted_at IS NULL AND revoked_at IS NULL`,
            )
            .run(db.clock(), userId, id).changes,
        ) === 1
      );
    },

    /**
     * Revoke an open invitation of this club.
     * @param {number} clubId
     * @param {number} id
     * @returns {boolean}
     */
    revoke(clubId, id) {
      return (
        Number(
          db
            .prepare(
              `UPDATE invitations SET revoked_at = ? WHERE id = ? AND club_id = ?
                 AND accepted_at IS NULL AND revoked_at IS NULL`,
            )
            .run(db.clock(), id, clubId).changes,
        ) === 1
      );
    },
  };
}
