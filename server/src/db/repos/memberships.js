// SPDX-License-Identifier: AGPL-3.0-only

/** @typedef {'admin' | 'manager' | 'member'} Role */

/**
 * @typedef {object} Member
 * @property {number} userId
 * @property {string} name
 * @property {string} email
 * @property {Role} role
 * @property {number} createdAt
 */

/**
 * @typedef {object} UserClub
 * @property {number} clubId
 * @property {string} slug
 * @property {string} name
 * @property {import('./clubs.js').ClubStatus} status
 * @property {boolean} unclaimed From the old site and not claimed yet (L11).
 * @property {Role} role
 */

/** @param {import('../sqlite.js').Db} db */
export function membershipsRepo(db) {
  return {
    /** @param {number} clubId @param {number} userId @param {Role} role */
    upsert(clubId, userId, role) {
      const now = db.clock();
      db.prepare(
        `INSERT INTO memberships (club_id, user_id, role, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (club_id, user_id) DO UPDATE SET role = excluded.role,
           updated_at = excluded.updated_at`,
      ).run(clubId, userId, role, now, now);
    },

    /** @param {number} clubId @param {number} userId @returns {Role | null} */
    roleOf(clubId, userId) {
      const row = db
        .prepare('SELECT role FROM memberships WHERE club_id = ? AND user_id = ?')
        .get(clubId, userId);
      return row ? /** @type {Role} */ (String(row.role)) : null;
    },

    /** @param {number} clubId @returns {Member[]} */
    listForClub(clubId) {
      return db
        .prepare(
          `SELECT m.user_id, u.name, u.email, m.role, m.created_at FROM memberships m
           JOIN users u ON u.id = m.user_id WHERE m.club_id = ?
           ORDER BY CASE m.role WHEN 'admin' THEN 0 WHEN 'manager' THEN 1 ELSE 2 END, u.name`,
        )
        .all(clubId)
        .map((row) => ({
          userId: Number(row.user_id),
          name: String(row.name),
          email: String(row.email),
          role: /** @type {Role} */ (String(row.role)),
          createdAt: Number(row.created_at),
        }));
    },

    /** @param {number} userId @returns {UserClub[]} */
    listForUser(userId) {
      return db
        .prepare(
          `SELECT c.id, c.slug, c.name, c.status, c.unclaimed, m.role FROM memberships m
           JOIN clubs c ON c.id = m.club_id WHERE m.user_id = ? ORDER BY c.name`,
        )
        .all(userId)
        .map((row) => ({
          clubId: Number(row.id),
          slug: String(row.slug),
          name: String(row.name),
          status: /** @type {import('./clubs.js').ClubStatus} */ (String(row.status)),
          unclaimed: row.unclaimed === 1,
          role: /** @type {Role} */ (String(row.role)),
        }));
    },

    /**
     * Admins of a club whose accounts can receive mail (not disabled).
     * @param {number} clubId
     * @returns {{ userId: number, name: string, email: string }[]}
     */
    admins(clubId) {
      return db
        .prepare(
          `SELECT u.id, u.name, u.email FROM memberships m JOIN users u ON u.id = m.user_id
           WHERE m.club_id = ? AND m.role = 'admin' AND u.disabled = 0 ORDER BY u.id`,
        )
        .all(clubId)
        .map((row) => ({
          userId: Number(row.id),
          name: String(row.name),
          email: String(row.email),
        }));
    },

    /** @param {number} clubId @returns {number} */
    countAdmins(clubId) {
      const row = /** @type {any} */ (
        db
          .prepare(`SELECT COUNT(*) AS n FROM memberships WHERE club_id = ? AND role = 'admin'`)
          .get(clubId)
      );
      return Number(row.n);
    },

    /** @param {number} clubId @param {number} userId @returns {boolean} */
    remove(clubId, userId) {
      return (
        Number(
          db
            .prepare('DELETE FROM memberships WHERE club_id = ? AND user_id = ?')
            .run(clubId, userId).changes,
        ) === 1
      );
    },
  };
}
