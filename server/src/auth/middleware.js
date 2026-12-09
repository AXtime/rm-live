// SPDX-License-Identifier: AGPL-3.0-only
import { HttpError } from '../api/errors.js';
import { usersRepo } from '../db/repos/users.js';
import { cookieName, sessionCookie, sessionStore } from './sessions.js';

/**
 * Who sent a request.
 * @typedef {object} Auth
 * @property {import('./sessions.js').Session} session
 * @property {import('../db/repos/users.js').User} user
 */

/**
 * The request's auth, set by `loadSession`, or null when nobody is logged in.
 * @param {import('express').Request} req
 * @returns {Auth | null}
 */
export function authOf(req) {
  return /** @type {any} */ (req).auth ?? null;
}

/**
 * The request's auth, for routes behind `requireAuth`.
 * @param {import('express').Request} req
 * @returns {Auth}
 */
export function mustAuth(req) {
  const auth = authOf(req);
  if (!auth) throw new HttpError('unauthorized', 'Please log in');
  return auth;
}

/**
 * Read one cookie from the Cookie header.
 * @param {string | undefined} header
 * @param {string} name
 * @returns {string | null}
 */
export function readCookie(header, name) {
  if (!header) return null;
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    if (part.slice(0, eq).trim() === name) {
      try {
        return decodeURIComponent(part.slice(eq + 1).trim());
      } catch {
        return null;
      }
    }
  }
  return null;
}

/**
 * The host name a request came to, lower-cased and without the port.
 * @param {import('express').Request} req
 */
export function requestHost(req) {
  return (req.hostname ?? '').toLowerCase();
}

/**
 * Middleware: look up the session cookie and set `req.auth` (null when absent, expired, from
 * another host, or the user was disabled or deleted, in which case the session is removed).
 * @param {import('../db/sqlite.js').Db} db
 * @param {{ secure: boolean }} options
 * @returns {import('express').RequestHandler}
 */
export function loadSession(db, { secure }) {
  const sessions = sessionStore(db);
  const users = usersRepo(db);
  const name = cookieName(secure);
  return (req, res, next) => {
    const token = readCookie(req.headers.cookie, name);
    const session = sessions.load(token, requestHost(req));
    /** @type {Auth | null} */
    let auth = null;
    if (session) {
      const user = users.getById(session.userId);
      if (!user || user.disabled) sessions.destroy(session.id);
      else auth = { session, user };
    }
    // The cookie slides with the session. Routes that set their own cookie replace this header.
    if (auth?.session.renewed && token) {
      res.setHeader(
        'Set-Cookie',
        sessionCookie(token, auth.session.expiresAt - db.clock(), secure),
      );
    }
    /** @type {any} */ (req).auth = auth;
    next();
  };
}

/** Middleware: 401 unless someone is logged in. @type {import('express').RequestHandler} */
export function requireAuth(req, _res, next) {
  if (!authOf(req)) {
    next(new HttpError('unauthorized', 'Please log in'));
    return;
  }
  next();
}

/**
 * Middleware: 401 when not logged in, 403 until the email address is verified.
 * @type {import('express').RequestHandler}
 */
export function requireVerified(req, _res, next) {
  const auth = authOf(req);
  if (!auth) {
    next(new HttpError('unauthorized', 'Please log in'));
    return;
  }
  if (auth.user.emailVerifiedAt == null) {
    next(new HttpError('forbidden', 'Please verify your email address first'));
    return;
  }
  next();
}

/** Middleware: 401 when not logged in, 403 unless a site admin. @type {import('express').RequestHandler} */
export function requireSiteAdmin(req, _res, next) {
  const auth = authOf(req);
  if (!auth) {
    next(new HttpError('unauthorized', 'Please log in'));
    return;
  }
  if (!auth.user.isSiteAdmin || auth.user.emailVerifiedAt == null) {
    next(new HttpError('forbidden', 'You do not have permission to do that'));
    return;
  }
  next();
}

/**
 * Middleware: refuse writes whose `Origin` header names another site. Browsers send Origin on
 * every cross-site POST, so this backs up the JSON-only rule and SameSite cookies against CSRF.
 * Requests without an Origin (RM, curl, tests) pass; they carry no browser cookies.
 * @type {import('express').RequestHandler}
 */
export function requireSameOrigin(req, _res, next) {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next();
  const origin = req.headers.origin;
  if (origin === undefined) return next();
  let host;
  try {
    host = new URL(origin).host.toLowerCase();
  } catch {
    host = null;
  }
  if (host !== (req.headers.host ?? '').toLowerCase()) {
    next(new HttpError('forbidden', 'Cross-site requests are not allowed'));
    return;
  }
  next();
}
