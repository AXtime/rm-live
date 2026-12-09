// SPDX-License-Identifier: AGPL-3.0-only

/**
 * @typedef {object} Approval
 * @property {number} id
 * @property {number} clubId
 * @property {string} clubName
 * @property {string} clubSlug
 * @property {string} reason
 * @property {number | null} matchedClubId
 * @property {string | null} matchedClubName
 * @property {string | null} requestedBy Name and email of whoever registered the club.
 * @property {number} createdAt
 * @property {number | null} decidedAt
 * @property {'approved' | 'rejected' | null} decision
 */

const SELECT = `SELECT a.id, a.club_id, c.name AS club_name, c.slug AS club_slug, a.reason,
    a.matched_club_id, m.name AS matched_name, u.name AS user_name, u.email AS user_email,
    a.created_at, a.decided_at, a.decision
  FROM club_approvals a JOIN clubs c ON c.id = a.club_id
  LEFT JOIN clubs m ON m.id = a.matched_club_id
  LEFT JOIN users u ON u.id = c.created_by`;

/** @param {Record<string, any>} row @returns {Approval} */
function toApproval(row) {
  return {
    id: Number(row.id),
    clubId: Number(row.club_id),
    clubName: String(row.club_name),
    clubSlug: String(row.club_slug),
    reason: String(row.reason),
    matchedClubId: row.matched_club_id == null ? null : Number(row.matched_club_id),
    matchedClubName: row.matched_name == null ? null : String(row.matched_name),
    requestedBy: row.user_email == null ? null : `${row.user_name} <${row.user_email}>`,
    createdAt: Number(row.created_at),
    decidedAt: row.decided_at == null ? null : Number(row.decided_at),
    decision: row.decision == null ? null : /** @type {'approved' | 'rejected'} */ (row.decision),
  };
}

/** @param {import('../sqlite.js').Db} db */
export function approvalsRepo(db) {
  return {
    /** @param {{ clubId: number, reason: string, matchedClubId: number | null }} a */
    insert({ clubId, reason, matchedClubId }) {
      db.prepare(
        'INSERT INTO club_approvals (club_id, reason, matched_club_id, created_at) VALUES (?, ?, ?, ?)',
      ).run(clubId, reason, matchedClubId, db.clock());
    },

    /** @returns {Approval[]} Undecided, oldest first. */
    listOpen() {
      return db
        .prepare(`${SELECT} WHERE a.decided_at IS NULL ORDER BY a.created_at`)
        .all()
        .map(toApproval);
    },

    /** @param {number} id @returns {Approval | null} */
    getById(id) {
      const row = db.prepare(`${SELECT} WHERE a.id = ?`).get(id);
      return row ? toApproval(row) : null;
    },

    /**
     * Record the decision; false when it was already decided.
     * @param {number} id
     * @param {'approved' | 'rejected'} decision
     * @param {number} userId
     */
    decide(id, decision, userId) {
      return (
        Number(
          db
            .prepare(
              `UPDATE club_approvals SET decided_at = ?, decided_by = ?, decision = ?
               WHERE id = ? AND decided_at IS NULL`,
            )
            .run(db.clock(), userId, decision, id).changes,
        ) === 1
      );
    },
  };
}
