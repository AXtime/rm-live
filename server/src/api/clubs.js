// SPDX-License-Identifier: AGPL-3.0-only
import { Router } from 'express';
import * as v from 'valibot';
import { mustBePlatform } from '../auth/clubAccess.js';
import { mustAuth, requireAuth, requireVerified } from '../auth/middleware.js';
import { newToken, tokenToId } from '../auth/sessions.js';
import { newClubKey } from '../clubs/keys.js';
import { matchClub, nameKey, shortNameKey, suggestSlugs, websiteHost } from '../clubs/match.js';
import { approvalsRepo } from '../db/repos/approvals.js';
import { auditRepo } from '../db/repos/audit.js';
import { clubKeysRepo } from '../db/repos/clubKeys.js';
import { clubsRepo } from '../db/repos/clubs.js';
import { loginHandoffsRepo } from '../db/repos/loginHandoffs.js';
import { membershipsRepo } from '../db/repos/memberships.js';
import { usersRepo } from '../db/repos/users.js';
import { notify } from '../mail/notify.js';
import * as templates from '../mail/templates.js';
import { RESERVED_SLUGS } from '../tenant/reserved.js';
import { HttpError } from './errors.js';
import { HandoffSchema, RegisterClubSchema, SlugCheckQuerySchema } from './schemas/clubs.js';
import { parseBody } from './validate.js';

/** How long a login handoff to a club's subdomain lasts. */
export const HANDOFF_TTL_MS = 60 * 1000;

/**
 * @typedef {object} Urls
 * @property {(path: string) => string} platform Absolute link on the platform host.
 * @property {(slug: string, path: string) => string} club Absolute link on a club's host.
 * @property {(slug: string) => string} clubHost The club's host name, as sessions record it.
 */

/**
 * Club registration and the person's list of clubs, on the platform host (L2, NR-01, NR-02).
 *
 * @param {object} deps
 * @param {import('../db/sqlite.js').Db} deps.db
 * @param {import('../mail/mailer.js').Mailer} deps.mailer
 * @param {Urls} deps.urls
 * @param {import('../clubs/directory.js').ClubDirectory} deps.directory
 * @param {ReturnType<typeof import('../auth/rateLimit.js').createRateLimiter>} deps.registerLimit
 *   Per user.
 * @param {import('../log.js').Logger} deps.log
 * @param {import('../clubs/seal.js').KeySealer | null} [deps.sealer] Seals new RM 3 keys (L12).
 * @returns {import('express').Router}
 */
export function clubsRouter({ db, mailer, urls, directory, registerLimit, log, sealer = null }) {
  const router = Router();
  const clubs = clubsRepo(db);
  const keys = clubKeysRepo(db);
  const memberships = membershipsRepo(db);
  const approvals = approvalsRepo(db);
  const audit = auditRepo(db);
  const handoffs = loginHandoffsRepo(db);

  /**
   * Why a slug can't be used, or null when it is free.
   * @param {string} slug
   */
  function slugProblem(slug) {
    if (RESERVED_SLUGS.has(slug)) return 'That address is reserved';
    if (clubs.slugTaken(slug)) return 'Another club uses that address';
    return null;
  }

  router.get('/clubs/slug-check', requireAuth, (req, res) => {
    mustBePlatform(req);
    const query = parseBody(SlugCheckQuerySchema, req.query);
    const slug = query.slug.trim().toLowerCase();
    const shapeOk = v.safeParse(RegisterClubSchema.entries.slug, slug);
    const problem = shapeOk.success ? slugProblem(slug) : shapeOk.issues[0].message;
    const suggestions = suggestSlugs(query.name, query.shortName)
      .filter((s) => s !== slug && slugProblem(s) === null)
      .slice(0, 4);
    res.json({
      slug,
      available: slug !== '' && problem === null,
      reason: slug === '' ? null : problem,
      suggestions,
    });
  });

  router.post('/clubs', requireVerified, async (req, res) => {
    mustBePlatform(req);
    const auth = mustAuth(req);
    const body = parseBody(RegisterClubSchema, req.body);
    const gate = registerLimit.hit(`user|${auth.user.id}`);
    if (!gate.allowed) {
      res.setHeader('Retry-After', String(Math.ceil(gate.retryAfterMs / 1000)));
      throw new HttpError(
        'validation',
        'You have registered several clubs today. Try again tomorrow.',
        {
          status: 429,
        },
      );
    }

    const result = db.transaction(() => {
      const problem = slugProblem(body.slug);
      if (problem) throw new HttpError('conflict', problem, { fields: { slug: problem } });
      let match = matchClub(body, clubs.listForMatching());
      // A club from the old site that nobody has claimed (L11): claiming it keeps its history,
      // so say so; registering anyway goes to the site admin, who can merge the two.
      const oldClub = match.kind !== 'none' && match.club ? clubs.getById(match.club.id) : null;
      if (oldClub?.unclaimed && match.kind !== 'none' && match.club) {
        match = {
          kind: 'near',
          club: match.club,
          reason: 'a club from the old site, not claimed yet',
        };
        if (!body.confirmDifferent) {
          const message = `${oldClub.name} was on the old live.axti.me, and its history is waiting here. If you have its cloud key from RM 2.3's settings, claim it instead and keep that history. Otherwise confirm, and the site admin will check.`;
          throw new HttpError('conflict', message, {
            fields: { confirmDifferent: message, claim: oldClub.slug },
          });
        }
      }
      if (match.kind === 'clear') {
        const message = `${match.club.name} is already on RM Live (${match.reason}). Ask one of its Admins to invite you.`;
        throw new HttpError('conflict', message, {
          fields: {
            [match.reason === 'same website'
              ? 'website'
              : match.reason === 'same short name'
                ? 'shortName'
                : 'name']: message,
          },
        });
      }
      if (match.kind === 'near' && !body.confirmDifferent) {
        const message = match.club
          ? `This looks like ${match.club.name}, which is already on RM Live. If it's a different club, confirm and we'll review it before it goes live.`
          : `Names like this one are checked before they go live. Confirm to send it for review.`;
        throw new HttpError('conflict', message, { fields: { confirmDifferent: message } });
      }
      const status = match.kind === 'near' ? 'pending' : 'active';
      const club = clubs.insert({
        slug: body.slug,
        name: body.name,
        shortName: body.shortName,
        website: body.website,
        nationalBody: body.nationalBody,
        timeZone: body.timeZone,
        status,
        nameKey: nameKey(body.name),
        shortNameKey: shortNameKey(body.shortName),
        websiteHost: websiteHost(body.website),
        createdBy: auth.user.id,
      });
      memberships.upsert(club.id, auth.user.id, 'admin');
      audit.add({
        clubId: club.id,
        userId: auth.user.id,
        action: 'club.registered',
        detail: { name: club.name, slug: club.slug, status },
        ip: req.ip,
      });
      /** @type {string | null} */
      let key = null;
      if (status === 'active') {
        const made = newClubKey();
        keys.replace({
          clubId: club.id,
          kind: 'rm3',
          keyHash: made.hash,
          prefix: made.prefix,
          createdBy: auth.user.id,
          sealed: sealer?.seal(made.key) ?? null,
        });
        audit.add({ clubId: club.id, userId: auth.user.id, action: 'key.created', ip: req.ip });
        key = made.key;
      } else if (match.kind === 'near') {
        approvals.insert({
          clubId: club.id,
          reason: match.reason,
          matchedClubId: match.club?.id ?? null,
        });
      }
      return { club, key, match };
    });

    if (result.club.status === 'active') {
      directory.refresh();
      log.info('Club registered', { slug: result.club.slug });
    } else {
      log.info('Club waiting for approval', { slug: result.club.slug });
      const siteAdmins = usersRepo(db).siteAdminEmails();
      await notify(
        { mailer, log },
        siteAdmins,
        templates.approvalNeeded({
          clubName: result.club.name,
          reason: result.match.kind === 'near' ? result.match.reason : '',
          matched: result.match.kind === 'near' ? (result.match.club?.name ?? null) : null,
          link: urls.platform('/admin/approvals'),
        }),
      );
    }
    res.status(result.club.status === 'active' ? 201 : 202).json({
      club: clubView(result.club, 'admin'),
      key: result.key,
    });
  });

  router.get('/my/clubs', requireAuth, (req, res) => {
    const auth = mustAuth(req);
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      clubs: memberships.listForUser(auth.user.id).map((c) => ({
        id: c.clubId,
        slug: c.slug,
        name: c.name,
        status: c.status,
        unclaimed: c.unclaimed,
        role: c.role,
        url: urls.club(c.slug, '/'),
      })),
    });
  });

  // Carry this login to a club's subdomain: a one-minute, single-use link. The token goes in the
  // URL fragment, which browsers never send to servers or in Referer headers.
  router.post('/auth/handoff', requireAuth, (req, res) => {
    mustBePlatform(req);
    const auth = mustAuth(req);
    const { slug } = parseBody(HandoffSchema, req.body);
    const club = directory.find(slug);
    if (!club) throw new HttpError('not_found', 'No club uses that address');
    const token = newToken();
    handoffs.insert({
      id: tokenToId(token),
      userId: auth.user.id,
      host: urls.clubHost(slug),
      expiresAt: db.clock() + HANDOFF_TTL_MS,
    });
    res.setHeader('Cache-Control', 'no-store');
    res.json({ url: urls.club(slug, `/handoff#${token}`) });
  });

  /**
   * @param {import('../db/repos/clubs.js').Club} club
   * @param {string} role
   */
  function clubView(club, role) {
    return {
      id: club.id,
      slug: club.slug,
      name: club.name,
      shortName: club.shortName,
      status: club.status,
      role,
      url: urls.club(club.slug, '/'),
    };
  }

  return router;
}
