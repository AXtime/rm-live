// SPDX-License-Identifier: AGPL-3.0-only
import { createHash, randomBytes } from 'node:crypto';
import { loginHandoffsRepo } from '../db/repos/loginHandoffs.js';
import { sessionsRepo } from '../db/repos/sessions.js';

export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
/** `last_seen_at` is written at most this often per session, to keep writes low. */
export const TOUCH_INTERVAL_MS = 60 * 1000;

/**
 * @typedef {object} Session
 * @property {string} id Hash of the token, safe to log.
 * @property {number} userId
 * @property {string} host
 * @property {number} expiresAt
 * @property {boolean} [renewed] Set by `load` when the expiry just slid forward.
 */

/**
 * SHA-256 of a random token, as stored. Used for session cookies and email links, so a copied
 * database can't be used to log in or follow a link.
 * @param {string} token
 */
export function tokenToId(token) {
  return createHash('sha256').update(token).digest('base64url');
}

/** A new random token (256 bits) for a cookie or a link. */
export function newToken() {
  return randomBytes(32).toString('base64url');
}

/**
 * The session cookie's name. Over https it uses the `__Host-` prefix, which browsers only accept
 * with Secure, Path=/ and no Domain: the cookie can never be widened to other subdomains.
 * @param {boolean} secure
 */
export function cookieName(secure) {
  return secure ? '__Host-rml_sid' : 'rml_sid';
}

/**
 * Session handling on top of the sessions repo.
 * @param {import('../db/sqlite.js').Db} db
 */
export function sessionStore(db) {
  const repo = sessionsRepo(db);
  const handoffs = loginHandoffsRepo(db);
  return {
    /**
     * Start a session on a host. Returns the token for the cookie; it isn't stored anywhere.
     * @param {{ userId: number, host: string, userAgent?: string | null }} s
     * @returns {{ token: string, session: Session }}
     */
    create({ userId, host, userAgent = null }) {
      const token = newToken();
      const id = tokenToId(token);
      const expiresAt = db.clock() + SESSION_TTL_MS;
      repo.insert({ id, userId, host, expiresAt, userAgent });
      return { token, session: { id, userId, host, expiresAt } };
    },

    /**
     * Look up a session by cookie token, on the host the request came to. Expired sessions are
     * deleted; a session from another host is ignored. Each use (at most once a minute) pushes
     * the expiry out again.
     * @param {string | null | undefined} token
     * @param {string} host
     * @returns {Session | null}
     */
    load(token, host) {
      if (!token) return null;
      const row = repo.get(tokenToId(token));
      if (!row) return null;
      const now = db.clock();
      if (row.expiresAt <= now) {
        repo.remove(row.id);
        return null;
      }
      if (row.host !== host) return null;
      let { expiresAt } = row;
      let renewed = false;
      if (now - row.lastSeenAt >= TOUCH_INTERVAL_MS) {
        expiresAt = now + SESSION_TTL_MS;
        renewed = true;
        repo.touch(row.id, now, expiresAt);
      }
      const session = { id: row.id, userId: row.userId, host: row.host, expiresAt };
      return renewed ? { ...session, renewed } : session;
    },

    /** @param {string} id Session id (not the token). */
    destroy(id) {
      repo.remove(id);
    },

    /**
     * End every session of the user, and cancel the login handoffs they made, so a handoff made
     * just before a password reset can't start a new session after it.
     * @param {number} userId
     * @returns {number}
     */
    destroyForUser(userId) {
      handoffs.removeForUser(userId);
      return repo.removeForUser(userId);
    },

    /**
     * End the user's other sessions (and cancel their handoffs), keeping `keepId`.
     * @param {number} userId
     * @param {string} keepId
     * @returns {number}
     */
    destroyOthersForUser(userId, keepId) {
      handoffs.removeForUser(userId);
      return repo.removeForUserExcept(userId, keepId);
    },

    /** @returns {number} Expired sessions removed. */
    purgeExpired() {
      return repo.removeExpired(db.clock());
    },
  };
}

/**
 * `Set-Cookie` value for a session: HttpOnly, SameSite=Lax, host-only (no Domain), and Secure
 * over https.
 * @param {string} token
 * @param {number} maxAgeMs
 * @param {boolean} secure
 */
export function sessionCookie(token, maxAgeMs, secure) {
  const flags = `Path=/; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`;
  return `${cookieName(secure)}=${token}; ${flags}; Max-Age=${Math.floor(maxAgeMs / 1000)}`;
}

/** `Set-Cookie` value that removes the session cookie. @param {boolean} secure */
export function clearSessionCookie(secure) {
  return `${cookieName(secure)}=; Path=/; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}; Max-Age=0`;
}
