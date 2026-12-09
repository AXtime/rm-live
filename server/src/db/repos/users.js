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

    /** @param {number} id @param {boolean} isSiteAdmin */
    setSiteAdmin(id, isSiteAdmin) {
      db.prepare('UPDATE users SET is_site_admin = ?, updated_at = ? WHERE id = ?').run(
        isSiteAdmin ? 1 : 0,
        db.clock(),
        id,
      );
    },
  };
}
