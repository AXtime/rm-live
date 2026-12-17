// SPDX-License-Identifier: AGPL-3.0-only
import { Router } from 'express';
import { createSessionStarter } from '../auth/login.js';
import { authOf, mustAuth, requireAuth } from '../auth/middleware.js';
import { hashPassword, needsRehash, verifyPassword } from '../auth/password.js';
import { clearSessionCookie, newToken, sessionStore, tokenToId } from '../auth/sessions.js';
import { auditRepo } from '../db/repos/audit.js';
import { emailTokensRepo } from '../db/repos/emailTokens.js';
import { membershipsRepo } from '../db/repos/memberships.js';
import { rejoinsRepo } from '../db/repos/rejoins.js';
import { siteAdminLinksRepo } from '../db/repos/siteAdminLinks.js';
import { usersRepo } from '../db/repos/users.js';
import * as templates from '../mail/templates.js';
import { HttpError } from './errors.js';
import {
  ChangePasswordSchema,
  LoginSchema,
  ResetConfirmSchema,
  ResetRequestSchema,
  SignupSchema,
  UpdateMeSchema,
  VerifySchema,
} from './schemas/auth.js';
import { parseBody } from './validate.js';

const BAD_LOGIN = 'Wrong email or password';
const BAD_LINK = 'This link has expired or was already used. Ask for a new one.';
export const VERIFY_TTL_MS = 3 * 24 * 60 * 60 * 1000;
export const RESET_TTL_MS = 60 * 60 * 1000;

/**
 * The `/auth/me` shape, also returned by login and by following a link.
 * @param {import('../auth/middleware.js').Auth | null} auth
 */
export function meFor(auth) {
  if (!auth) return { user: null };
  const { user } = auth;
  return {
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      emailVerified: user.emailVerifiedAt != null,
      isSiteAdmin: user.isSiteAdmin,
    },
  };
}

/**
 * Accounts: sign up, verify the email, log in and out, reset and change the password (L1).
 *
 * Nothing here reveals whether an email address has an account: sign-up and password reset
 * answer the same either way and say what happens next by email.
 *
 * @param {object} deps
 * @param {import('../db/sqlite.js').Db} deps.db
 * @param {import('../mail/mailer.js').Mailer} deps.mailer
 * @param {(path: string) => string} deps.platformUrl Absolute link on the platform host.
 * @param {boolean} deps.secure Session cookies are Secure (https).
 * @param {ReturnType<typeof import('../auth/throttle.js').createLoginThrottle>} deps.loginThrottle
 * @param {{ byIp: ReturnType<typeof import('../auth/rateLimit.js').createRateLimiter>, byEmail: ReturnType<typeof import('../auth/rateLimit.js').createRateLimiter> }} deps.mailLimits
 *   Limits on actions that send mail.
 * @param {import('../log.js').Logger} deps.log
 * @returns {import('express').Router}
 */
export function authRouter({ db, mailer, platformUrl, secure, loginThrottle, mailLimits, log }) {
  const router = Router();
  const users = usersRepo(db);
  const tokens = emailTokensRepo(db);
  const sessions = sessionStore(db);
  const siteAdminLinks = siteAdminLinksRepo(db);
  // Checked against when the email has no account, so a wrong email takes as long as a wrong
  // password.
  const dummyHash = hashPassword('not a real password');

  /**
   * Refuse a mail-sending action past its limits (per address and per IP).
   * @param {import('express').Request} req
   * @param {import('express').Response} res
   * @param {string} email
   */
  function limitMail(req, res, email) {
    for (const gate of [
      mailLimits.byIp.hit(`ip|${req.ip}`),
      mailLimits.byEmail.hit(`email|${email}`),
    ]) {
      if (!gate.allowed) {
        const seconds = Math.ceil(gate.retryAfterMs / 1000);
        res.setHeader('Retry-After', String(seconds));
        throw new HttpError('validation', 'Too many emails asked for. Try again later.', {
          status: 429,
        });
      }
    }
  }

  /**
   * @param {import('../db/repos/users.js').User} user
   * @param {'verify' | 'reset'} purpose
   * @returns {string} The token for the link.
   */
  function issueToken(user, purpose) {
    const token = newToken();
    tokens.replace({
      id: tokenToId(token),
      userId: user.id,
      purpose,
      email: user.email,
      expiresAt: db.clock() + (purpose === 'verify' ? VERIFY_TTL_MS : RESET_TTL_MS),
    });
    return token;
  }

  /**
   * @param {string} to
   * @param {{ subject: string, text: string }} mail
   */
  async function sendMail(to, mail) {
    try {
      await mailer.send({ to, ...mail });
    } catch (err) {
      log.error('Sending mail failed', { err, subject: mail.subject });
      throw new HttpError('internal', 'The email could not be sent. Try again in a few minutes.', {
        status: 503,
      });
    }
  }

  /**
   * Send without waiting, for answers that must look the same whether or not an account exists:
   * waiting for the mail service (or its failure) would show which addresses are registered.
   * @param {string} to
   * @param {{ subject: string, text: string }} mail
   */
  function sendInBackground(to, mail) {
    mailer.send({ to, ...mail }).catch((err) => {
      log.error('Sending mail failed', { err, subject: mail.subject });
    });
  }

  /** @param {import('../db/repos/users.js').User} user */
  async function sendVerification(user) {
    const token = issueToken(user, 'verify');
    await sendMail(
      user.email,
      templates.verifyEmail({ name: user.name, link: platformUrl(`/verify?token=${token}`) }),
    );
  }

  const startSession = createSessionStarter({ db, secure });

  /**
   * A token from a link that is unused, unexpired, of the right purpose and still for the
   * account's current address.
   * @param {string} token
   * @param {'verify' | 'reset'} purpose
   */
  function validToken(token, purpose) {
    const row = tokens.get(tokenToId(token));
    if (!row || row.purpose !== purpose || row.usedAt != null || row.expiresAt <= db.clock()) {
      return null;
    }
    const user = users.getById(row.userId);
    if (!user || user.disabled) return null;
    // A verify link may be for a new address a site admin asked for (L24); a reset link only
    // ever works for the address the account has now.
    if (user.email !== row.email && purpose !== 'verify') return null;
    return { row, user };
  }

  router.post('/auth/signup', async (req, res) => {
    const { name, email, password, next } = parseBody(SignupSchema, req.body);
    // The page to come back to (connecting RM, L13) rides along in each email's link.
    const then = next ? `next=${encodeURIComponent(next)}` : '';
    limitMail(req, res, email);
    // Hash either way, so the answer takes as long for a known address as for a new one.
    const hash = await hashPassword(password);
    const existing = users.getByEmail(email);
    if (!existing) {
      const user = db.transaction(
        () => users.getByEmail(email) ?? users.insert({ email, name, passwordHash: hash }),
      );
      const token = issueToken(user, 'verify');
      sendInBackground(
        user.email,
        templates.verifyEmail({
          name: user.name,
          link: platformUrl(`/verify?token=${token}${then && `&${then}`}`),
        }),
      );
    } else if (existing.emailVerifiedAt == null && !existing.disabled) {
      // Someone already started an account with this address, maybe not its owner. The password
      // sent now is not used: the owner finishes by choosing one through a link only they get.
      const token = issueToken(existing, 'reset');
      sendInBackground(
        existing.email,
        templates.finishSignup({
          link: platformUrl(`/reset-password?token=${token}${then && `&${then}`}`),
        }),
      );
    } else if (!existing.disabled) {
      sendInBackground(
        existing.email,
        templates.alreadyRegistered({
          name: existing.name,
          loginLink: platformUrl(`/login${then && `?${then}`}`),
          resetLink: platformUrl('/forgot-password'),
        }),
      );
    }
    res.status(202).json({ ok: true });
  });

  // Following the link takes the account's password too, so whoever set the password and
  // whoever reads the mailbox are the same person: someone who signed up with another person's
  // address can't have that person verify the account for them.
  router.post('/auth/verify', async (req, res) => {
    const { token, password } = parseBody(VerifySchema, req.body);
    const found = validToken(token, 'verify');
    if (!found) throw new HttpError('validation', BAD_LINK);
    const stored = users.getPasswordHash(found.user.id);
    if (!stored || !(await verifyPassword(password, stored))) {
      throw new HttpError('validation', 'Please check the highlighted fields', {
        fields: {
          password: 'That isn’t the password for this account. Forgot it? Reset it instead.',
        },
      });
    }
    db.transaction(() => {
      // Checked again after the password check: the link may have been used meanwhile.
      if (users.getPasswordHash(found.user.id) !== stored || !tokens.markUsed(found.row.id)) {
        throw new HttpError('validation', BAD_LINK);
      }
      if (found.row.email !== found.user.email) {
        // A new address a site admin set (L24): it becomes the account's only now, confirmed by
        // the mailbox and the password together, so a site admin can't take an account over.
        const other = users.getByEmail(found.row.email);
        if (other && other.id !== found.user.id) {
          throw new HttpError('conflict', 'Another account uses that address now');
        }
        users.setEmail(found.user.id, found.row.email);
        tokens.removeUnused(found.user.id, 'reset');
        auditRepo(db).add({
          clubId: null,
          userId: found.user.id,
          action: 'user.email_changed',
          detail: {
            userId: found.user.id,
            name: found.user.name,
            email: found.user.email,
            newEmail: found.row.email,
          },
          ip: req.ip,
        });
      }
      users.markEmailVerified(found.user.id);
      // The owner has a password and a confirmed address now: a site-admin command's link
      // (L17) made before can't set another. Run the command again to make them a site admin.
      siteAdminLinks.removeUnused(found.user.id);
      sessions.destroyForUser(found.user.id);
    });
    startSession(req, res, found.user.id);
  });

  router.post('/auth/verify/resend', requireAuth, async (req, res) => {
    const { user } = mustAuth(req);
    if (user.emailVerifiedAt != null) {
      res.json({ ok: true, alreadyVerified: true });
      return;
    }
    limitMail(req, res, user.email);
    await sendVerification(user);
    res.status(202).json({ ok: true });
  });

  router.post('/auth/login', async (req, res) => {
    const { email, password } = parseBody(LoginSchema, req.body);
    const key = `${req.ip}|${email}`;
    const gate = loginThrottle.reserve(key);
    if ('retryAfterMs' in gate) {
      const seconds = Math.ceil(gate.retryAfterMs / 1000);
      res.setHeader('Retry-After', String(seconds));
      throw new HttpError('unauthorized', `Too many failed attempts. Try again in ${seconds} s.`, {
        status: 429,
      });
    }
    try {
      const user = users.getByEmail(email);
      const stored = user ? users.getPasswordHash(user.id) : null;
      const ok = user && stored ? await verifyPassword(password, stored) : false;
      if (!user) await verifyPassword(password, await dummyHash);
      if (!user || !ok || user.disabled || !stored) {
        loginThrottle.fail(key);
        log.info('Failed login', { ip: req.ip });
        throw new HttpError('unauthorized', BAD_LOGIN);
      }
      let current = stored;
      if (needsRehash(stored)) {
        const rehash = await hashPassword(password);
        // Only if nobody changed the password while this one was hashing.
        if (users.getPasswordHash(user.id) === stored) {
          users.setPasswordHash(user.id, rehash);
          current = rehash;
        }
      }
      // The password may have been reset or changed, or the account disabled, while this login
      // was checking it: then the old password must not open a new session.
      const now = users.getById(user.id);
      if (!now || now.disabled || users.getPasswordHash(user.id) !== current) {
        loginThrottle.fail(key);
        throw new HttpError('unauthorized', BAD_LOGIN);
      }
      loginThrottle.succeed(key);
      startSession(req, res, user.id);
    } finally {
      loginThrottle.release(key);
    }
  });

  router.post('/auth/logout', (req, res) => {
    const auth = authOf(req);
    if (auth) sessions.destroy(auth.session.id);
    res.setHeader('Set-Cookie', clearSessionCookie(secure));
    res.status(204).end();
  });

  router.get('/auth/me', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(meFor(authOf(req)));
  });

  router.patch('/auth/me', requireAuth, (req, res) => {
    const auth = mustAuth(req);
    const { name } = parseBody(UpdateMeSchema, req.body);
    users.setName(auth.user.id, name);
    const user = /** @type {import('../db/repos/users.js').User} */ (users.getById(auth.user.id));
    res.json(meFor({ ...auth, user }));
  });

  router.post('/auth/password-reset', async (req, res) => {
    const { email } = parseBody(ResetRequestSchema, req.body);
    limitMail(req, res, email);
    const user = users.getByEmail(email);
    if (user && !user.disabled) {
      const token = issueToken(user, 'reset');
      sendInBackground(
        user.email,
        templates.resetPassword({
          name: user.name,
          link: platformUrl(`/reset-password?token=${token}`),
        }),
      );
    }
    res.status(202).json({ ok: true });
  });

  // Taking back an account from the old live.axti.me (L11): a password-reset link that says
  // what it is for, names the clubs waiting for this person, and comes back to the claim page.
  // Like a reset, the answer is the same whether or not the address has an account.
  router.post('/auth/claim-account', async (req, res) => {
    const { email } = parseBody(ResetRequestSchema, req.body);
    limitMail(req, res, email);
    const user = users.getByEmail(email);
    if (user && !user.disabled) {
      const token = issueToken(user, 'reset');
      const clubs = membershipsRepo(db)
        .listForUser(user.id)
        .filter((c) => c.unclaimed && c.role === 'admin')
        .map((c) => c.name);
      const back = rejoinsRepo(db)
        .listForUser(user.id)
        .map((c) => c.name);
      sendInBackground(
        user.email,
        templates.claimAccount({
          name: user.name,
          clubs,
          back,
          link: platformUrl(`/reset-password?token=${token}&next=${encodeURIComponent('/claim')}`),
        }),
      );
    }
    res.status(202).json({ ok: true });
  });

  /**
   * A set-password link from the site-admin command (L17) that is unused, unexpired and still
   * for the account's current address.
   * @param {string} token
   */
  function validSiteAdminLink(token) {
    const row = siteAdminLinks.get(tokenToId(token));
    if (!row || row.usedAt != null || row.expiresAt <= db.clock()) return null;
    const user = users.getById(row.userId);
    if (!user || user.disabled || user.email !== row.email) return null;
    return { row, user };
  }

  // The reset page also takes the site-admin command's link (L17): it sets the password the same
  // way, and only then makes the account a site admin.
  router.post('/auth/password-reset/confirm', async (req, res) => {
    const { token, password } = parseBody(ResetConfirmSchema, req.body);
    if (!validToken(token, 'reset') && !validSiteAdminLink(token)) {
      throw new HttpError('validation', BAD_LINK);
    }
    const hash = await hashPassword(password);
    const userId = db.transaction(() => {
      // Checked again after hashing: the link may have been used meanwhile.
      const reset = validToken(token, 'reset');
      const grant = reset ? null : validSiteAdminLink(token);
      const used = reset
        ? tokens.markUsed(reset.row.id)
        : grant != null && siteAdminLinks.markUsed(grant.row.id);
      const user = (reset ?? grant)?.user;
      if (!user || !used) throw new HttpError('validation', BAD_LINK);
      users.setPasswordHash(user.id, hash);
      // Following the link proves the address too. Older links that could log in go.
      users.markEmailVerified(user.id);
      tokens.removeUnused(user.id, 'verify');
      siteAdminLinks.removeUnused(user.id);
      sessions.destroyForUser(user.id);
      if (grant) {
        tokens.removeUnused(user.id, 'reset');
        users.setSiteAdmin(user.id, true);
        auditRepo(db).add({
          clubId: null,
          userId: user.id,
          action: 'user.site_admin',
          detail: { userId: user.id, name: user.name, email: user.email, by: 'set-password link' },
          ip: req.ip,
        });
      }
      return user.id;
    });
    startSession(req, res, userId);
  });

  router.post('/auth/password', requireAuth, async (req, res) => {
    const auth = mustAuth(req);
    const { currentPassword, newPassword } = parseBody(ChangePasswordSchema, req.body);
    const stored = users.getPasswordHash(auth.user.id);
    if (!(await verifyPassword(currentPassword, stored))) {
      throw new HttpError('validation', 'Please check the highlighted fields', {
        fields: { currentPassword: 'That isn’t your current password' },
      });
    }
    const hash = await hashPassword(newPassword);
    db.transaction(() => {
      if (users.getPasswordHash(auth.user.id) !== stored) {
        throw new HttpError(
          'conflict',
          'Your password was just changed somewhere else. Log in again.',
        );
      }
      users.setPasswordHash(auth.user.id, hash);
      // Links sent before the change can't set or use a password any more.
      tokens.removeUnused(auth.user.id, 'verify');
      tokens.removeUnused(auth.user.id, 'reset');
      siteAdminLinks.removeUnused(auth.user.id);
      // Everyone else using the old password is logged out; this browser stays logged in.
      sessions.destroyOthersForUser(auth.user.id, auth.session.id);
    });
    try {
      await mailer.send({
        to: auth.user.email,
        ...templates.passwordChanged({ name: auth.user.name }),
      });
    } catch (err) {
      log.warn('Password-changed notice not sent', { err });
    }
    res.json(meFor(auth));
  });

  return router;
}
