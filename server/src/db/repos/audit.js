// SPDX-License-Identifier: AGPL-3.0-only

/**
 * @typedef {object} AuditEntry
 * @property {number} id
 * @property {number | null} clubId
 * @property {number | null} userId
 * @property {string | null} userName
 * @property {string} action
 * @property {Record<string, unknown>} detail
 * @property {number} createdAt
 */

/** @param {import('../sqlite.js').Db} db */
export function auditRepo(db) {
  return {
    /**
     * @param {{ clubId: number | null, userId: number | null, action: string, detail?: Record<string, unknown>, ip?: string | null }} e
     */
    add({ clubId, userId, action, detail = {}, ip = null }) {
      db.prepare(
        'INSERT INTO audit_log (club_id, user_id, action, detail, ip, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      ).run(clubId, userId, action, JSON.stringify(detail), ip, db.clock());
    },

    /**
     * Newest first. The IP address is kept for the site admin and not returned here.
     * @param {number} clubId
     * @param {{ limit?: number, before?: number }} [options] `before` is an entry id.
     * @returns {AuditEntry[]}
     */
    listForClub(clubId, { limit = 50, before } = {}) {
      return db
        .prepare(
          `SELECT a.id, a.club_id, a.user_id, u.name AS user_name, a.action, a.detail, a.created_at
           FROM audit_log a LEFT JOIN users u ON u.id = a.user_id
           WHERE a.club_id = ? AND a.id < ? ORDER BY a.id DESC LIMIT ?`,
        )
        .all(clubId, before ?? Number.MAX_SAFE_INTEGER, limit)
        .map((row) => ({
          id: Number(row.id),
          clubId: row.club_id == null ? null : Number(row.club_id),
          userId: row.user_id == null ? null : Number(row.user_id),
          userName: row.user_name == null ? null : String(row.user_name),
          action: String(row.action),
          detail: JSON.parse(String(row.detail)),
          createdAt: Number(row.created_at),
        }));
    },
  };
}
