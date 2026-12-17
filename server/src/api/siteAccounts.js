// SPDX-License-Identifier: AGPL-3.0-only
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import * as v from 'valibot';
import { mustBePlatform } from '../auth/clubAccess.js';
import { mustAuth, requireSiteAdmin } from '../auth/middleware.js';
import { newToken, sessionStore, tokenToId } from '../auth/sessions.js';
import { auditRepo } from '../db/repos/audit.js';
import { emailTokensRepo } from '../db/repos/emailTokens.js';
import { sessionsRepo } from '../db/repos/sessions.js';
import { usersRepo } from '../db/repos/users.js';
import * as templates from '../mail/templates.js';
import { RESET_TTL_MS, VERIFY_TTL_MS } from './auth.js';
import { HttpError } from './errors.js';
import { EmailSchema } from './schemas/auth.js';
import { IdParamSchema } from './schemas/clubs.js';
import { parseBody } from './validate.js';

const ChangeEmailSchema = v.object({ email: EmailSchema });
/** Deleting asks for the account's address again, so a slip of the mouse can't. */
const DeleteAccountSchema = v.object({ confirm: v.pipe(v.string(), v.maxLength(254)) });

/**
 * One account, for the site admin (L24): what it is and does, and the help a site admin can
 * give: a password-reset link or a new verification email sent to its own address (never shown
 * to the site admin, so nobody takes an account over this way), signing it out everywhere, a
 * new address, and deleting it for a privacy request. Never one's own account.
 *
 * @param {object} deps
 * @param {import('../db/sqlite.js').Db} deps.db
 * @param {import('../mail/mailer.js').Mailer} deps.mailer
 * @param {import('./clubs.js').Urls} deps.urls
 * @param {import('../log.js').Logger} deps.log
 * @returns {import('express').Router}
 */
export function siteAccountsRouter({ db, mailer, urls, log }) {
  const router = Router();
  const users = usersRepo(db);
  const audit = auditRepo(db);
  const tokens = emailTokensRepo(db);

  // Every route here reads or writes accounts; a person clicking never comes near this.
  const limit = rateLimit({
    windowMs: 60 * 1000,
    limit: 60,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, _res, next) =>
      next(new HttpError('validation', 'Too many requests. Wait a minute.', { status: 429 })),
  });

  /**
   * The account a write route is about: it exists and isn't the site admin's own.
   * @param {import('express').Request} req
   */
  function target(req) {
    mustBePlatform(req);
    const auth = mustAuth(req);
    const id = parseBody(IdParamSchema, req.params.id);
    if (id === auth.user.id) {
      throw new HttpError('forbidden', 'Ask another site admin to change your own account');
    }
    const user = users.getById(id);
    if (!user) throw new HttpError('not_found', 'No such account');
    return { auth, user };
  }

  /** @param {number} userId @param {'verify' | 'reset'} purpose @param {string} email */
  function issueToken(userId, purpose, email) {
    const token = newToken();
    tokens.replace({
      id: tokenToId(token),
      userId,
      purpose,
      email,
      expiresAt: db.clock() + (purpose === 'verify' ? VERIFY_TTL_MS : RESET_TTL_MS),
    });
    return token;
  }

  /** @param {string} to @param {{ subject: string, text: string }} mail */
  async function send(to, mail) {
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
   * @param {import('express').Request} req @param {number} by
   * @param {import('../db/repos/users.js').User} user @param {string} action
   * @param {Record<string, unknown>} [extra]
   */
  const note = (req, by, user, action, extra = {}) =>
    audit.add({
      clubId: null,
      userId: by,
      action,
      detail: { userId: user.id, name: user.name, email: user.email, ...extra },
      ip: req.ip,
    });

  router.get('/admin/users/:id', limit, requireSiteAdmin, (req, res) => {
    mustBePlatform(req);
    const id = parseBody(IdParamSchema, req.params.id);
    const user = users.getById(id);
    if (!user) throw new HttpError('not_found', 'No such account');
    const listed = users.listAll().find((u) => u.id === id);
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      user: { ...user, oldSite: listed?.oldSite ?? false, clubs: listed?.clubs ?? [] },
      pendingEmail: tokens.pendingEmail(id, user.email, db.clock()),
      sessions: sessionsRepo(db).summaryForUser(id, db.clock()),
      soleAdminOf: users.soleAdminClubs(id),
      history: audit.listForPerson(id, user.email),
    });
  });

  router.post('/admin/users/:id/reset-link', limit, requireSiteAdmin, async (req, res) => {
    const { auth, user } = target(req);
    if (user.disabled) throw new HttpError('conflict', 'Enable the account first');
    const token = issueToken(user.id, 'reset', user.email);
    note(req, auth.user.id, user, 'user.reset_sent');
    await send(
      user.email,
      templates.resetPassword({
        name: user.name,
        link: urls.platform(`/reset-password?token=${token}`),
      }),
    );
    res.status(202).json({ ok: true });
  });

  router.post('/admin/users/:id/verification', limit, requireSiteAdmin, async (req, res) => {
    const { auth, user } = target(req);
    if (user.emailVerifiedAt != null) {
      throw new HttpError('conflict', 'That account has already confirmed its email');
    }
    if (user.disabled) throw new HttpError('conflict', 'Enable the account first');
    const token = issueToken(user.id, 'verify', user.email);
    note(req, auth.user.id, user, 'user.verification_sent');
    await send(
      user.email,
      templates.verifyEmail({ name: user.name, link: urls.platform(`/verify?token=${token}`) }),
    );
    res.status(202).json({ ok: true });
  });

  router.post('/admin/users/:id/sign-out', limit, requireSiteAdmin, (req, res) => {
    const { auth, user } = target(req);
    db.transaction(() => {
      sessionStore(db).destroyForUser(user.id);
      note(req, auth.user.id, user, 'user.signed_out');
    });
    res.json({ ok: true });
  });

  // A new address for someone who lost the old one. Nothing changes until its owner follows the
  // link sent there and gives the account's password (see POST /auth/verify), so a site admin
  // can't move an account to an address of their own and reset its password. The old address
  // is told.
  router.put('/admin/users/:id/email', limit, requireSiteAdmin, async (req, res) => {
    const { auth, user } = target(req);
    const { email } = parseBody(ChangeEmailSchema, req.body);
    if (email === user.email) {
      throw new HttpError('validation', 'That is already its address', {
        fields: { email: 'That is already its address' },
      });
    }
    if (user.disabled) throw new HttpError('conflict', 'Enable the account first');
    if (!users.getPasswordHash(user.id) || users.getPasswordHash(user.id)?.startsWith('!')) {
      // Confirming takes the password. An account that never set one (made by the site-admin
      // command, or brought from the old site) gets in by its own address instead.
      throw new HttpError(
        'conflict',
        'This account has no password yet, so it can’t confirm a new address',
      );
    }
    const token = db.transaction(() => {
      if (users.getByEmail(email)) {
        throw new HttpError('conflict', 'Another account already uses that address', {
          fields: { email: 'Another account already uses that address' },
        });
      }
      note(req, auth.user.id, user, 'user.email_change_sent', { newEmail: email });
      return issueToken(user.id, 'verify', email);
    });
    try {
      await mailer.send({
        to: user.email,
        ...templates.emailChanged({ name: user.name, newEmail: email }),
      });
    } catch (err) {
      log.warn('Notice not sent', { err });
    }
    await send(
      email,
      templates.verifyEmail({ name: user.name, link: urls.platform(`/verify?token=${token}`) }),
    );
    res.status(202).json({ pendingEmail: email });
  });

  // Delete for good (a privacy request). Not while it's the only Admin who can run a club.
  router.delete('/admin/users/:id', limit, requireSiteAdmin, (req, res) => {
    const { auth, user } = target(req);
    const { confirm } = parseBody(DeleteAccountSchema, req.body ?? {});
    if (confirm.trim().toLowerCase() !== user.email) {
      throw new HttpError('validation', 'Type the account’s email address to delete it', {
        fields: { confirm: 'Type the account’s email address to delete it' },
      });
    }
    db.transaction(() => {
      const sole = users.soleAdminClubs(user.id);
      if (sole.length) {
        throw new HttpError(
          'conflict',
          `It is the only Admin of ${sole.map((c) => c.name).join(', ')}: give the club another Admin first`,
        );
      }
      audit.forgetPerson(user.id, user.email);
      users.remove(user.id);
      // The history says something was deleted, not whose account it was.
      audit.add({
        clubId: null,
        userId: auth.user.id,
        action: 'user.deleted',
        detail: { id: user.id },
        ip: req.ip,
      });
    });
    log.info('Account deleted', { id: user.id });
    res.status(204).end();
  });

  return router;
}
