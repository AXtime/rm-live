// SPDX-License-Identifier: AGPL-3.0-only
import { Router } from 'express';
import { requireClubRole, tenantClub } from '../auth/clubAccess.js';
import { createSessionStarter } from '../auth/login.js';
import { authOf, mustAuth, requestHost, requireAuth } from '../auth/middleware.js';
import { hashPassword } from '../auth/password.js';
import { newToken, sessionStore, tokenToId } from '../auth/sessions.js';
import { newClubKey, newLegacyKey } from '../clubs/keys.js';
import { auditRepo } from '../db/repos/audit.js';
import { clubKeysRepo } from '../db/repos/clubKeys.js';
import { invitationsRepo } from '../db/repos/invitations.js';
import { linksRepo } from '../db/repos/links.js';
import { loginHandoffsRepo } from '../db/repos/loginHandoffs.js';
import { membershipsRepo } from '../db/repos/memberships.js';
import { rejoinsRepo } from '../db/repos/rejoins.js';
import { usersRepo } from '../db/repos/users.js';
import { notify } from '../mail/notify.js';
import * as templates from '../mail/templates.js';
import { HttpError } from './errors.js';
import {
  AcceptAsNewSchema,
  IdParamSchema,
  InvitationTokenSchema,
  InviteSchema,
  RoleSchema,
} from './schemas/clubs.js';
import { parseBody } from './validate.js';

/** How long an invitation link works. */
export const INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const BAD_INVITE =
  'This invitation has expired, was already used or was withdrawn. Ask for a new one.';
const LAST_ADMIN = 'A club needs at least one Admin. Make someone else an Admin first.';

/**
 * The people who run a club, its invitations, its key and its history. Every route here works
 * on the club named by the request's host (`req.tenant`), never one named in the URL or body
 * (L2, NR-03, NR-04, NR-06).
 *
 * @param {object} deps
 * @param {import('../db/sqlite.js').Db} deps.db
 * @param {import('../mail/mailer.js').Mailer} deps.mailer
 * @param {import('./clubs.js').Urls} deps.urls
 * @param {boolean} deps.secure
 * @param {ReturnType<typeof import('../auth/rateLimit.js').createRateLimiter>} deps.inviteLimit
 *   Per club.
 * @param {ReturnType<typeof import('../auth/rateLimit.js').createRateLimiter>} deps.acceptLimit
 *   Accepting an invitation as a new account, per client address (it hashes a password).
 * @param {import('../log.js').Logger} deps.log
 * @param {import('../clubs/seal.js').KeySealer | null} [deps.sealer] Seals new RM 3 keys (L12).
 * @returns {import('express').Router}
 */
export function clubRouter({
  db,
  mailer,
  urls,
  secure,
  inviteLimit,
  acceptLimit,
  log,
  sealer = null,
}) {
  const router = Router();
  const users = usersRepo(db);
  const memberships = membershipsRepo(db);
  const invitations = invitationsRepo(db);
  const rejoins = rejoinsRepo(db);
  const keys = clubKeysRepo(db);
  const audit = auditRepo(db);
  const handoffs = loginHandoffsRepo(db);
  const sessions = sessionStore(db);
  const startSession = createSessionStarter({ db, secure });

  /**
   * Record a change and email every Admin of the club about it.
   * @param {import('express').Request} req
   * @param {import('../tenant/host.js').TenantClub} club
   * @param {import('../db/repos/users.js').User} actor
   * @param {string} action
   * @param {Record<string, unknown>} detail
   * @param {string} change One line for the email.
   * @param {string[]} [alsoTell] Addresses to tell as well (someone who was removed).
   */
  async function recordChange(req, club, actor, action, detail, change, alsoTell = []) {
    audit.add({ clubId: club.id, userId: actor.id, action, detail, ip: req.ip });
    const admins = memberships.admins(club.id).map((a) => a.email);
    await notify(
      { mailer, log },
      [...new Set([...admins, ...alsoTell])],
      templates.clubChanged({
        clubName: club.name,
        change,
        by: `${actor.name} <${actor.email}>`,
        link: urls.club(club.slug, '/admin/people'),
      }),
    );
  }

  /** A valid open invitation for this host's club, from a token. */
  function openInvitation(
    /** @type {import('express').Request} */ req,
    /** @type {string} */ token,
  ) {
    const club = tenantClub(req);
    const invite = invitations.getByToken(tokenToId(token));
    if (
      !invite ||
      invite.clubId !== club.id ||
      invite.acceptedAt != null ||
      invite.revokedAt != null ||
      invite.expiresAt <= db.clock()
    ) {
      throw new HttpError('validation', BAD_INVITE, { fields: { token: BAD_INVITE } });
    }
    return { club, invite };
  }

  /**
   * Join the club from an invitation (inside a transaction). Following the link proves the
   * address, so the account counts as verified.
   * @param {import('../tenant/host.js').TenantClub} club
   * @param {import('../db/repos/invitations.js').Invitation} invite
   * @param {number} userId
   */
  function joinFromInvite(club, invite, userId) {
    if (!invitations.accept(invite.id, userId)) throw new HttpError('validation', BAD_INVITE);
    const current = memberships.roleOf(club.id, userId);
    // An invitation never lowers someone's role.
    if (current !== 'admin') memberships.upsert(club.id, userId, invite.role);
    // Someone waiting to rejoin from the old site (L11) is now back by invitation.
    rejoins.answer(club.id, userId, 'joined');
    users.markEmailVerified(userId);
    return current === 'admin' ? 'admin' : invite.role;
  }

  // --- Your place in this club ---

  router.get('/club/membership', (req, res) => {
    const club = tenantClub(req);
    const auth = authOf(req);
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      club: { id: club.id, slug: club.slug, name: club.name },
      role: auth ? memberships.roleOf(club.id, auth.user.id) : null,
      isSiteAdmin: auth?.user.isSiteAdmin ?? false,
    });
  });

  // --- People ---

  router.get('/club/people', (req, res) => {
    const { club, auth, role } = requireClubRole(db, req, 'manager');
    // A site admin acts as Admin even where they are also a Manager.
    const isAdmin = role === 'admin' || auth.user.isSiteAdmin;
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      people: memberships.listForClub(club.id).map((m) => ({
        userId: m.userId,
        name: m.name,
        email: m.email,
        role: m.role,
        since: m.createdAt,
      })),
      // Only Admins manage invitations.
      invitations: isAdmin
        ? invitations.listOpen(club.id).map((i) => ({
            id: i.id,
            email: i.email,
            role: i.role,
            createdAt: i.createdAt,
            expiresAt: i.expiresAt,
          }))
        : [],
      // Admins from the old site asking to rejoin (L11): only Admins answer them.
      rejoins: isAdmin
        ? rejoins.listAsked(club.id).map((r) => ({
            userId: r.userId,
            name: r.name,
            email: r.email,
            oldRole: r.role,
            askedAt: r.askedAt,
          }))
        : [],
    });
  });

  // --- Asking to rejoin, from the old site (L11) ---

  router.post('/club/rejoins/:userId', async (req, res) => {
    const { club, auth } = requireClubRole(db, req, 'admin');
    const userId = parseBody(IdParamSchema, req.params.userId);
    const { role } = parseBody(RoleSchema, req.body);
    const person = db.transaction(() => {
      if (!rejoins.getAsked(club.id, userId)) {
        throw new HttpError('not_found', 'That person is not asking to rejoin this club');
      }
      memberships.upsert(club.id, userId, role);
      rejoins.answer(club.id, userId, 'joined');
      return /** @type {import('../db/repos/users.js').User} */ (users.getById(userId));
    });
    await recordChange(
      req,
      club,
      auth.user,
      'person.rejoined',
      { userId, name: person.name, role },
      `${person.name} rejoined as ${templates.roleName(role)}`,
    );
    await notify(
      { mailer, log },
      [person.email],
      templates.rejoinAnswered({
        name: person.name,
        clubName: club.name,
        role: templates.roleName(role),
        link: urls.club(club.slug, '/admin'),
      }),
    );
    res.json({ ok: true });
  });

  router.delete('/club/rejoins/:userId', async (req, res) => {
    const { club, auth } = requireClubRole(db, req, 'admin');
    const userId = parseBody(IdParamSchema, req.params.userId);
    const person = db.transaction(() => {
      if (!rejoins.getAsked(club.id, userId)) {
        throw new HttpError('not_found', 'That person is not asking to rejoin this club');
      }
      rejoins.answer(club.id, userId, 'declined');
      return /** @type {import('../db/repos/users.js').User} */ (users.getById(userId));
    });
    audit.add({
      clubId: club.id,
      userId: auth.user.id,
      action: 'rejoin.declined',
      detail: { userId, name: person.name },
      ip: req.ip,
    });
    await notify(
      { mailer, log },
      [person.email],
      templates.rejoinAnswered({
        name: person.name,
        clubName: club.name,
        role: null,
        link: urls.club(club.slug, '/'),
      }),
    );
    res.status(204).end();
  });

  router.patch('/club/people/:userId', async (req, res) => {
    const { club, auth } = requireClubRole(db, req, 'admin');
    const userId = parseBody(IdParamSchema, req.params.userId);
    const { role } = parseBody(RoleSchema, req.body);
    const person = db.transaction(() => {
      const current = memberships.roleOf(club.id, userId);
      if (!current) throw new HttpError('not_found', 'That person is not part of this club');
      if (current === role) return null;
      if (current === 'admin' && memberships.countAdmins(club.id) <= 1) {
        throw new HttpError('conflict', LAST_ADMIN);
      }
      memberships.upsert(club.id, userId, role);
      return /** @type {import('../db/repos/users.js').User} */ (users.getById(userId));
    });
    if (person) {
      await recordChange(
        req,
        club,
        auth.user,
        'person.role_changed',
        { userId, name: person.name, role },
        `${person.name} is now ${templates.roleName(role)}`,
        // A demoted Admin is no longer on the Admin list, so tell them directly.
        [person.email],
      );
    }
    res.json({ ok: true });
  });

  router.delete('/club/people/:userId', async (req, res) => {
    const club = tenantClub(req);
    const auth = mustAuth(req);
    const userId = parseBody(IdParamSchema, req.params.userId);
    // Anyone may leave; removing someone else takes an Admin.
    if (userId !== auth.user.id) requireClubRole(db, req, 'admin');
    const person = db.transaction(() => {
      const current = memberships.roleOf(club.id, userId);
      if (!current) throw new HttpError('not_found', 'That person is not part of this club');
      if (current === 'admin' && memberships.countAdmins(club.id) <= 1) {
        throw new HttpError('conflict', LAST_ADMIN);
      }
      memberships.remove(club.id, userId);
      return /** @type {import('../db/repos/users.js').User} */ (users.getById(userId));
    });
    const left = userId === auth.user.id;
    await recordChange(
      req,
      club,
      auth.user,
      left ? 'person.left' : 'person.removed',
      { userId, name: person.name },
      left ? `${person.name} left the club` : `${person.name} was removed from the club`,
      left ? [] : [person.email],
    );
    res.status(204).end();
  });

  // --- Invitations ---

  router.post('/club/invitations', async (req, res) => {
    const { club, auth } = requireClubRole(db, req, 'admin');
    const { email, role } = parseBody(InviteSchema, req.body);
    const existing = users.getByEmail(email);
    if (existing && memberships.roleOf(club.id, existing.id)) {
      throw new HttpError('conflict', 'That person is already part of this club', {
        fields: { email: 'Already part of this club' },
      });
    }
    const gate = inviteLimit.hit(`club|${club.id}`);
    if (!gate.allowed) {
      res.setHeader('Retry-After', String(Math.ceil(gate.retryAfterMs / 1000)));
      throw new HttpError('validation', 'Too many invitations today. Try again tomorrow.', {
        status: 429,
      });
    }
    const token = newToken();
    const invite = invitations.replace({
      tokenHash: tokenToId(token),
      clubId: club.id,
      email,
      role,
      invitedBy: auth.user.id,
      expiresAt: db.clock() + INVITATION_TTL_MS,
    });
    try {
      await mailer.send({
        to: email,
        ...templates.invitation({
          clubName: club.name,
          role,
          invitedBy: auth.user.name,
          link: urls.club(club.slug, `/invite#${token}`),
        }),
      });
    } catch (err) {
      invitations.revoke(club.id, invite.id);
      log.error('Invitation not sent', { err });
      throw new HttpError(
        'internal',
        'The invitation could not be sent. Try again in a few minutes.',
        {
          status: 503,
        },
      );
    }
    await recordChange(
      req,
      club,
      auth.user,
      'invitation.sent',
      { email, role },
      `${email} was invited as ${templates.roleName(role)}`,
    );
    res.status(201).json({
      invitation: {
        id: invite.id,
        email: invite.email,
        role: invite.role,
        createdAt: invite.createdAt,
        expiresAt: invite.expiresAt,
      },
    });
  });

  router.delete('/club/invitations/:id', async (req, res) => {
    const { club, auth } = requireClubRole(db, req, 'admin');
    const id = parseBody(IdParamSchema, req.params.id);
    const invite = invitations.getById(id);
    // Scoped to this club: another club's invitation id is simply not found.
    if (!invite || invite.clubId !== club.id || !invitations.revoke(club.id, id)) {
      throw new HttpError('not_found', 'No open invitation with that id');
    }
    await recordChange(
      req,
      club,
      auth.user,
      'invitation.withdrawn',
      { email: invite.email, role: invite.role },
      `The invitation to ${invite.email} was withdrawn`,
    );
    res.status(204).end();
  });

  // What the invitation link is for, so the page can say it before asking to log in.
  router.post('/club/invitations/preview', (req, res) => {
    const { token } = parseBody(InvitationTokenSchema, req.body);
    const { club, invite } = openInvitation(req, token);
    const auth = authOf(req);
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      clubName: club.name,
      email: invite.email,
      role: invite.role,
      expiresAt: invite.expiresAt,
      hasAccount: users.getByEmail(invite.email) !== null,
      loggedInAs: auth?.user.email ?? null,
    });
  });

  router.post('/club/invitations/accept', requireAuth, async (req, res) => {
    const auth = mustAuth(req);
    const { token } = parseBody(InvitationTokenSchema, req.body);
    const { club, invite } = openInvitation(req, token);
    if (invite.email !== auth.user.email) {
      throw new HttpError(
        'forbidden',
        `This invitation is for ${invite.email}. Log out and log in with that address.`,
      );
    }
    const role = db.transaction(() => joinFromInvite(club, invite, auth.user.id));
    await recordChange(
      req,
      club,
      auth.user,
      'person.joined',
      { userId: auth.user.id, name: auth.user.name, role },
      `${auth.user.name} joined as ${templates.roleName(role)}`,
    );
    res.json({ role });
  });

  // Accept as someone new: create the account from the invitation, which proves the address,
  // and log in on this club's host.
  router.post('/club/invitations/accept-new', async (req, res) => {
    const { token, name, password } = parseBody(AcceptAsNewSchema, req.body);
    const gate = acceptLimit.hit(`ip|${req.ip}`);
    if (!gate.allowed) {
      res.setHeader('Retry-After', String(Math.ceil(gate.retryAfterMs / 1000)));
      throw new HttpError('validation', 'Too many tries. Wait a few minutes and try again.', {
        status: 429,
      });
    }
    // Everything cheap is checked before the slow password hash.
    const { invite } = openInvitation(req, token);
    if (users.getByEmail(invite.email)) {
      throw new HttpError('conflict', 'That address already has an account. Log in to accept.');
    }
    const hash = await hashPassword(password);
    const { club, user, role } = db.transaction(() => {
      // Checked again after hashing: the link may have been used meanwhile.
      const { club, invite } = openInvitation(req, token);
      if (users.getByEmail(invite.email)) {
        throw new HttpError('conflict', 'That address already has an account. Log in to accept.');
      }
      const user = users.insert({
        email: invite.email,
        name,
        passwordHash: hash,
        emailVerifiedAt: db.clock(),
      });
      return { club, user, role: joinFromInvite(club, invite, user.id) };
    });
    await recordChange(
      req,
      club,
      user,
      'person.joined',
      { userId: user.id, name: user.name, role },
      `${user.name} joined as ${templates.roleName(role)}`,
    );
    startSession(req, res, user.id);
  });

  // --- Club keys: one for RM 3 and, kept apart, one for RM 2.3 (L4) ---

  /**
   * GET shows a key's prefix and dates; POST makes a new key, which replaces the old one at once
   * and is shown only in its response.
   * @param {string} path
   * @param {'rm3' | 'rm2-legacy'} kind
   * @param {() => { key: string, hash: string, prefix: string }} make
   * @param {string} action Audit action prefix.
   * @param {string} label How the history names it.
   */
  function keyRoutes(path, kind, make, action, label) {
    router.get(path, (req, res) => {
      const { club } = requireClubRole(db, req, 'manager');
      const key = keys.current(club.id, kind);
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        key: key && { prefix: key.prefix, createdAt: key.createdAt, lastUsedAt: key.lastUsedAt },
      });
    });

    router.post(path, async (req, res) => {
      const { club, auth } = requireClubRole(db, req, 'admin');
      const made = make();
      const hadKey = db.transaction(() => {
        const had = keys.current(club.id, kind) !== null;
        keys.replace({
          clubId: club.id,
          kind,
          keyHash: made.hash,
          prefix: made.prefix,
          createdBy: auth.user.id,
          sealed: kind === 'rm3' ? (sealer?.seal(made.key) ?? null) : null,
        });
        // Connect codes and approved pairings from before the new key can't collect it (L12).
        if (kind === 'rm3') linksRepo(db).revokeGrants(club.id);
        return had;
      });
      await recordChange(
        req,
        club,
        auth.user,
        hadKey ? `${action}.rotated` : `${action}.created`,
        { prefix: made.prefix },
        hadKey
          ? `A new ${label} was made (${made.prefix}…); the old key stopped working`
          : `A ${label} was made (${made.prefix}…)`,
      );
      res.setHeader('Cache-Control', 'no-store');
      res.status(201).json({ key: made.key, prefix: made.prefix, createdAt: db.clock() });
    });
  }

  keyRoutes('/club/key', 'rm3', newClubKey, 'key', 'club key');
  keyRoutes('/club/rm2-key', 'rm2-legacy', newLegacyKey, 'rm2key', 'RM 2.3 key');

  // --- History ---

  router.get('/club/audit', (req, res) => {
    const { club } = requireClubRole(db, req, 'admin');
    const before =
      typeof req.query.before === 'string' ? parseBody(IdParamSchema, req.query.before) : undefined;
    res.setHeader('Cache-Control', 'no-store');
    res.json({ entries: audit.listForClub(club.id, { limit: 50, before }) });
  });

  // --- Login carried over from the platform ---

  router.post('/auth/handoff/redeem', (req, res) => {
    tenantClub(req);
    const { token } = parseBody(InvitationTokenSchema, req.body);
    const userId = handoffs.consume(tokenToId(token), requestHost(req));
    const user = userId == null ? null : users.getById(userId);
    if (!user || user.disabled) {
      throw new HttpError('validation', 'That link has expired. Go back and try again.');
    }
    const current = authOf(req);
    if (current) sessions.destroy(current.session.id);
    startSession(req, res, user.id);
  });

  return router;
}
