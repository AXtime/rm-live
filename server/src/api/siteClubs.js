// SPDX-License-Identifier: AGPL-3.0-only
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import * as v from 'valibot';
import { mustBePlatform } from '../auth/clubAccess.js';
import { mustAuth, requireSiteAdmin } from '../auth/middleware.js';
import { changeClubAddress } from '../clubs/address.js';
import { auditRepo } from '../db/repos/audit.js';
import { clubKeysRepo } from '../db/repos/clubKeys.js';
import { clubsRepo } from '../db/repos/clubs.js';
import { linksRepo } from '../db/repos/links.js';
import { membershipsRepo } from '../db/repos/memberships.js';
import { oldSiteRepo } from '../db/repos/oldSite.js';
import { usersRepo } from '../db/repos/users.js';
import { HttpError } from './errors.js';
import { setOldResultsShown } from './oldSite.js';
import { SlugSchema } from './schemas/clubs.js';
import { parseBody } from './validate.js';

const AddressSchema = v.object({ slug: SlugSchema });
const ShowSchema = v.object({ shown: v.boolean('Say whether to show them') });

/**
 * One club for the site admin (L25): everything about it on one page, a new web address, and
 * the switch for what it brought from the old site. People, keys and computers are changed on
 * the club's own admin page, which site admins can open.
 *
 * @param {object} deps
 * @param {import('../db/sqlite.js').Db} deps.db
 * @param {import('../mail/mailer.js').Mailer} deps.mailer
 * @param {import('./clubs.js').Urls} deps.urls
 * @param {import('../clubs/directory.js').ClubDirectory | null} deps.directory
 * @param {import('../realtime/hub.js').Hub} deps.hub
 * @param {import('../log.js').Logger} deps.log
 * @returns {import('express').Router}
 */
export function siteClubsRouter({ db, mailer, urls, directory, hub, log }) {
  const router = Router();
  const clubs = clubsRepo(db);

  const limit = rateLimit({
    windowMs: 60 * 1000,
    limit: 60,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, _res, next) =>
      next(new HttpError('validation', 'Too many requests. Wait a minute.', { status: 429 })),
  });

  /** @param {import('express').Request} req */
  function clubOf(req) {
    mustBePlatform(req);
    const slug = parseBody(SlugSchema, req.params.slug);
    const club = clubs.getBySlug(slug);
    if (!club) throw new HttpError('not_found', 'No club has that address');
    return club;
  }

  router.get('/admin/clubs/:slug', limit, requireSiteAdmin, (req, res) => {
    const club = clubOf(req);
    const keys = clubKeysRepo(db);
    const createdBy = club.createdBy == null ? null : usersRepo(db).getById(club.createdBy);
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      club,
      ...clubs.siteAdminDetail(club.id),
      createdByName: createdBy?.name ?? null,
      oldSite: oldSiteRepo(db).legacyIdsOf(club.id).length > 0,
      people: membershipsRepo(db).listForClub(club.id),
      keys: [keys.current(club.id, 'rm3'), keys.current(club.id, 'rm2-legacy')].filter(Boolean),
      computers: linksRepo(db).installs(club.id),
      history: auditRepo(db).listForClub(club.id, { limit: 30 }),
      adminUrl: urls.club(club.slug, '/admin'),
    });
  });

  router.put('/admin/clubs/:slug/address', limit, requireSiteAdmin, async (req, res) => {
    const club = clubOf(req);
    const auth = mustAuth(req);
    const { slug } = parseBody(AddressSchema, req.body);
    const after = await changeClubAddress(
      { db, mailer, urls, log, directory },
      { clubId: club.id, slug, actor: auth.user, ip: req.ip ?? null },
    );
    res.json({ club: after });
  });

  // Only for a claimed club: an unclaimed one shows nothing anyway, and whoever claims it chooses.
  router.patch('/admin/clubs/:slug/old-results', limit, requireSiteAdmin, (req, res) => {
    const club = clubOf(req);
    const auth = mustAuth(req);
    const { shown } = parseBody(ShowSchema, req.body);
    if (club.unclaimed) {
      throw new HttpError('conflict', 'Nobody has claimed this club yet; whoever does chooses');
    }
    setOldResultsShown({ db, hub }, { clubId: club.id, shown, actorId: auth.user.id, ip: req.ip });
    res.json({ shown });
  });

  return router;
}
