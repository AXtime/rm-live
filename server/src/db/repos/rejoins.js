// SPDX-License-Identifier: AGPL-3.0-only

/**
 * @typedef {object} WaitingClub A club someone else brought back, that this person ran on the
 *   old site.
 * @property {number} clubId
 * @property {string} slug
 * @property {string} name
 * @property {import('./memberships.js').Role} role Their role on the old site.
 * @property {number | null} askedAt
 */

/**
 * @typedef {object} Rejoin Someone asking to rejoin a club.
 * @property {number} userId
 * @property {string} name
 * @property {string} email
 * @property {import('./memberships.js').Role} role Their role on the old site.
 * @property {number} askedAt
 */

/**
 * Old-site Admins who wait to rejoin a club someone else brought back (L11).
 * @param {import('../sqlite.js').Db} db
 */
export function rejoinsRepo(db) {
  return {
    /**
     * A club from the old site was just claimed: everyone else the import made part of it
     * leaves its people and waits to rejoin. Call inside the claim's transaction.
     * @param {number} clubId @param {number} claimedBy
     * @returns {number} How many now wait.
     */
    holdOthers(clubId, claimedBy) {
      db.prepare(
        `INSERT OR IGNORE INTO club_rejoins (club_id, user_id, role, created_at)
         SELECT club_id, user_id, role, ? FROM memberships WHERE club_id = ? AND user_id <> ?`,
      ).run(db.clock(), clubId, claimedBy);
      return Number(
        db
          .prepare('DELETE FROM memberships WHERE club_id = ? AND user_id <> ?')
          .run(clubId, claimedBy).changes,
      );
    },

    /**
     * An old-site Admin of a club that is already live (the import found it here, or someone
     * claimed it) waits to rejoin it rather than joining it.
     * @param {number} clubId @param {number} userId @param {import('./memberships.js').Role} role
     */
    hold(clubId, userId, role) {
      db.prepare(
        `INSERT OR IGNORE INTO club_rejoins (club_id, user_id, role, created_at)
         VALUES (?, ?, ?, ?)`,
      ).run(clubId, userId, role, db.clock());
    },

    /**
     * Whether the person waits, or waited, to rejoin the club (answered or not).
     * @param {number} clubId @param {number} userId @returns {boolean}
     */
    has(clubId, userId) {
      return (
        db
          .prepare('SELECT 1 FROM club_rejoins WHERE club_id = ? AND user_id = ?')
          .get(clubId, userId) !== undefined
      );
    },

    /**
     * The live clubs this person may ask to rejoin: not ones they are already part of.
     * @param {number} userId @returns {WaitingClub[]}
     */
    listForUser(userId) {
      return db
        .prepare(
          `SELECT c.id, c.slug, c.name, r.role, r.asked_at FROM club_rejoins r
           JOIN clubs c ON c.id = r.club_id
           WHERE r.user_id = ? AND r.answered_at IS NULL AND c.status = 'active'
             AND c.unclaimed = 0
             AND NOT EXISTS (SELECT 1 FROM memberships m WHERE m.club_id = r.club_id
               AND m.user_id = r.user_id)
           ORDER BY c.name`,
        )
        .all(userId)
        .map((row) => ({
          clubId: Number(row.id),
          slug: String(row.slug),
          name: String(row.name),
          role: /** @type {import('./memberships.js').Role} */ (String(row.role)),
          askedAt: row.asked_at == null ? null : Number(row.asked_at),
        }));
    },

    /** @param {number} clubId @param {number} userId */
    markAsked(clubId, userId) {
      db.prepare(
        'UPDATE club_rejoins SET asked_at = ? WHERE club_id = ? AND user_id = ? AND answered_at IS NULL',
      ).run(db.clock(), clubId, userId);
    },

    /**
     * Who has asked to rejoin the club, and is not part of it already.
     * @param {number} clubId @returns {Rejoin[]}
     */
    listAsked(clubId) {
      return db
        .prepare(
          `SELECT u.id, u.name, u.email, r.role, r.asked_at FROM club_rejoins r
           JOIN users u ON u.id = r.user_id
           WHERE r.club_id = ? AND r.asked_at IS NOT NULL AND r.answered_at IS NULL
             AND u.disabled = 0
             AND NOT EXISTS (SELECT 1 FROM memberships m WHERE m.club_id = r.club_id
               AND m.user_id = r.user_id)
           ORDER BY r.asked_at`,
        )
        .all(clubId)
        .map((row) => ({
          userId: Number(row.id),
          name: String(row.name),
          email: String(row.email),
          role: /** @type {import('./memberships.js').Role} */ (String(row.role)),
          askedAt: Number(row.asked_at),
        }));
    },

    /**
     * Someone who asked to rejoin, if they did.
     * @param {number} clubId @param {number} userId @returns {Rejoin | null}
     */
    getAsked(clubId, userId) {
      return this.listAsked(clubId).find((r) => r.userId === userId) ?? null;
    },

    /**
     * Record the answer. The row stays, so the person can't ask again and running the import
     * again doesn't bring the request back.
     * @param {number} clubId @param {number} userId @param {'joined' | 'declined'} answer
     * @returns {boolean} Whether there was a request waiting.
     */
    answer(clubId, userId, answer) {
      return (
        Number(
          db
            .prepare(
              `UPDATE club_rejoins SET answered_at = ?, answer = ?
               WHERE club_id = ? AND user_id = ? AND answered_at IS NULL`,
            )
            .run(db.clock(), answer, clubId, userId).changes,
        ) === 1
      );
    },
  };
}
