// SPDX-License-Identifier: AGPL-3.0-only

/**
 * An account. The password hash is never part of it; read it with `getPasswordHash`.
 * @typedef {object} User
 * @property {number} id
 * @property {string} email
 * @property {string} name
 * @property {number | null} emailVerifiedAt
 * @property {boolean} isSiteAdmin
 * @property {boolean} disabled
 * @property {number | null} lastLoginAt
 * @property {number} createdAt
 */

/**
 * The password hash of an account made by the site-admin command (L17) before its owner follows
 * the set-password link: no password matches it.
 */
export const NO_PASSWORD_YET = '!not-set';

const COLUMNS = `id, email, name, email_verified_at, is_site_admin, disabled, last_login_at,
  created_at`;

/** @param {Record<string, any>} row @returns {User} */
function toUser(row) {
  return {
    id: Number(row.id),
    email: String(row.email),
    name: String(row.name),
    emailVerifiedAt: row.email_verified_at == null ? null : Number(row.email_verified_at),
    isSiteAdmin: row.is_site_admin === 1,
    disabled: row.disabled === 1,
    lastLoginAt: row.last_login_at == null ? null : Number(row.last_login_at),
    createdAt: Number(row.created_at),
  };
}

/**
 * Emails are compared trimmed and lower-cased everywhere.
 * @param {string} email
 */
export function normalizeEmail(email) {
  return email.trim().toLowerCase();
}

/** @param {import('../sqlite.js').Db} db */
export function usersRepo(db) {
  return {
    /**
     * @param {{ email: string, name: string, passwordHash: string, emailVerifiedAt?: number | null, isSiteAdmin?: boolean }} u
     * @returns {User}
     */
    insert({ email, name, passwordHash, emailVerifiedAt = null, isSiteAdmin = false }) {
      const now = db.clock();
      const { lastInsertRowid } = db
        .prepare(
          `INSERT INTO users (email, name, password_hash, email_verified_at, is_site_admin,
             created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          normalizeEmail(email),
          name,
          passwordHash,
          emailVerifiedAt,
          isSiteAdmin ? 1 : 0,
          now,
          now,
        );
      return /** @type {User} */ (this.getById(Number(lastInsertRowid)));
    },

    /** @param {number} id @returns {User | null} */
    getById(id) {
      const row = db.prepare(`SELECT ${COLUMNS} FROM users WHERE id = ?`).get(id);
      return row ? toUser(row) : null;
    },

    /** @param {string} email @returns {User | null} */
    getByEmail(email) {
      const row = db
        .prepare(`SELECT ${COLUMNS} FROM users WHERE email = ?`)
        .get(normalizeEmail(email));
      return row ? toUser(row) : null;
    },

    /** @param {number} id @returns {string | null} */
    getPasswordHash(id) {
      const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(id);
      return row ? String(row.password_hash) : null;
    },

    /** @param {number} id @param {string} hash */
    setPasswordHash(id, hash) {
      db.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?').run(
        hash,
        db.clock(),
        id,
      );
    },

    /** @param {number} id @param {string} name */
    setName(id, name) {
      db.prepare('UPDATE users SET name = ?, updated_at = ? WHERE id = ?').run(
        name,
        db.clock(),
        id,
      );
    },

    /** @param {number} id */
    markEmailVerified(id) {
      const now = db.clock();
      db.prepare(
        `UPDATE users SET email_verified_at = COALESCE(email_verified_at, ?), updated_at = ?
         WHERE id = ?`,
      ).run(now, now, id);
    },

    /** @param {number} id */
    recordLogin(id) {
      db.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').run(db.clock(), id);
    },

    /** @param {number} id @param {boolean} disabled */
    setDisabled(id, disabled) {
      db.prepare('UPDATE users SET disabled = ?, updated_at = ? WHERE id = ?').run(
        disabled ? 1 : 0,
        db.clock(),
        id,
      );
    },

    /** @returns {string[]} Addresses of verified, enabled site admins. */
    siteAdminEmails() {
      return db
        .prepare(
          `SELECT email FROM users WHERE is_site_admin = 1 AND disabled = 0
             AND email_verified_at IS NOT NULL ORDER BY id`,
        )
        .all()
        .map((row) => String(row.email));
    },

    /**
     * Every account, newest first, with the clubs each helps run (site admin, L9).
     * @returns {(User & { oldSite: boolean, clubs: { slug: string, role: string }[] })[]}
     */
    listAll() {
      const roles = db
        .prepare(
          `SELECT m.user_id, c.slug, m.role FROM memberships m JOIN clubs c ON c.id = m.club_id
           ORDER BY c.slug`,
        )
        .all();
      /** @type {Map<number, { slug: string, role: string }[]>} */
      const byUser = new Map();
      for (const r of roles) {
        const list = byUser.get(Number(r.user_id)) ?? [];
        list.push({ slug: String(r.slug), role: String(r.role) });
        byUser.set(Number(r.user_id), list);
      }
      return db
        .prepare(`SELECT ${COLUMNS}, legacy_id IS NOT NULL AS old_site FROM users ORDER BY id DESC`)
        .all()
        .map((row) => {
          const u = toUser(row);
          return { ...u, oldSite: row.old_site === 1, clubs: byUser.get(u.id) ?? [] };
        });
    },

    /**
     * Who gets the site admin's announcements (Q-12): verified, enabled Admins of active clubs
     * who haven't turned them off.
     * @returns {{ id: number, name: string, email: string }[]}
     */
    announcementRecipients() {
      return db
        .prepare(
          `SELECT DISTINCT u.id, u.name, u.email FROM users u
           JOIN memberships m ON m.user_id = u.id AND m.role = 'admin'
           JOIN clubs c ON c.id = m.club_id AND c.status = 'active'
           WHERE u.disabled = 0 AND u.email_verified_at IS NOT NULL AND u.announcements_off = 0
           ORDER BY u.id`,
        )
        .all()
        .map((r) => ({ id: Number(r.id), name: String(r.name), email: String(r.email) }));
    },

    /** @param {number} id @param {string} hash Of the token in the person's latest link. */
    setUnsubscribeHash(id, hash) {
      db.prepare('UPDATE users SET unsubscribe_hash = ? WHERE id = ?').run(hash, id);
    },

    /**
     * Turn announcements off for the person whose link this is.
     * @param {string} hash
     * @returns {boolean} Whether the link was known.
     */
    unsubscribe(hash) {
      return (
        db
          .prepare(
            'UPDATE users SET announcements_off = 1, updated_at = ? WHERE unsubscribe_hash = ?',
          )
          .run(db.clock(), hash).changes > 0
      );
    },

    /** @param {number} id @param {boolean} isSiteAdmin */
    setSiteAdmin(id, isSiteAdmin) {
      db.prepare('UPDATE users SET is_site_admin = ?, updated_at = ? WHERE id = ?').run(
        isSiteAdmin ? 1 : 0,
        db.clock(),
        id,
      );
    },

    /**
     * The new address a site admin asked for (L24), once its owner followed the link sent to it
     * and gave the account's password: it is confirmed from now.
     * @param {number} id @param {string} email
     */
    setEmail(id, email) {
      const now = db.clock();
      db.prepare(
        'UPDATE users SET email = ?, email_verified_at = ?, updated_at = ? WHERE id = ?',
      ).run(normalizeEmail(email), now, now, id);
    },

    /**
     * Clubs where this account is the only Admin able to run it (an enabled one), so deleting
     * it would leave the club with nobody (L24).
     * @param {number} id
     * @returns {{ slug: string, name: string }[]}
     */
    soleAdminClubs(id) {
      return db
        .prepare(
          `SELECT c.slug, c.name FROM memberships m JOIN clubs c ON c.id = m.club_id
           WHERE m.user_id = ? AND m.role = 'admin' AND NOT EXISTS (
             SELECT 1 FROM memberships o JOIN users u ON u.id = o.user_id
             WHERE o.club_id = m.club_id AND o.role = 'admin' AND o.user_id <> m.user_id
               AND u.disabled = 0)
           ORDER BY c.name`,
        )
        .all(id)
        .map((row) => ({ slug: String(row.slug), name: String(row.name) }));
    },

    /**
     * Delete an account for good (a privacy request, L24). Its sessions, links, memberships and
     * rejoin requests go with it (ON DELETE CASCADE), and invitations sent to its address are
     * dropped. The history keeps what was done, with "deleted account" in place of the person
     * (see auditRepo().forgetPerson, called first).
     * @param {number} id
     */
    remove(id) {
      const user = this.getById(id);
      if (!user) return;
      db.prepare('DELETE FROM invitations WHERE email = ?').run(user.email);
      db.prepare('DELETE FROM users WHERE id = ?').run(id);
    },

    /** @returns {User[]} Every account flagged site admin, whatever its state (L17). */
    listSiteAdmins() {
      return db
        .prepare(`SELECT ${COLUMNS} FROM users WHERE is_site_admin = 1 ORDER BY id`)
        .all()
        .map(toUser);
    },

    /**
     * True for an account brought from the old site (L11) whose owner hasn't taken it back with
     * a reset link yet: it has no password on this site, so it must never become a site admin.
     * @param {number} id
     */
    isOldSiteNotTakenBack(id) {
      const row = db
        .prepare(
          `SELECT 1 FROM users WHERE id = ? AND legacy_id IS NOT NULL
             AND email_verified_at IS NULL`,
        )
        .get(id);
      return Boolean(row);
    },
  };
}
