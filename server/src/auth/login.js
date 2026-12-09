// SPDX-License-Identifier: AGPL-3.0-only
import { meFor } from '../api/auth.js';
import { usersRepo } from '../db/repos/users.js';
import { requestHost } from './middleware.js';
import { SESSION_TTL_MS, sessionCookie, sessionStore } from './sessions.js';

/**
 * Returns a function that logs a user in on the request's host: a new session, its cookie, and
 * the `/auth/me` body as the response.
 * @param {{ db: import('../db/sqlite.js').Db, secure: boolean }} deps
 * @returns {(req: import('express').Request, res: import('express').Response, userId: number) => void}
 */
export function createSessionStarter({ db, secure }) {
  const sessions = sessionStore(db);
  const users = usersRepo(db);
  return (req, res, userId) => {
    const { token, session } = sessions.create({
      userId,
      host: requestHost(req),
      userAgent: req.get('user-agent') ?? null,
    });
    users.recordLogin(userId);
    const user = /** @type {import('../db/repos/users.js').User} */ (users.getById(userId));
    res.setHeader('Set-Cookie', sessionCookie(token, SESSION_TTL_MS, secure));
    res.setHeader('Cache-Control', 'no-store');
    res.json(meFor({ session, user }));
  };
}
