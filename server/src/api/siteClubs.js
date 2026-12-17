// SPDX-License-Identifier: AGPL-3.0-only
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import * as v from 'valibot';
import { mustBePlatform } from '../auth/clubAccess.js';
import { mustAuth, requireSiteAdmin } from '../auth/middleware.js';
import { newToken, tokenToId } from '../auth/sessions.js';
import { changeClubAddress } from '../clubs/address.js';
import { recordClubChange } from '../clubs/changes.js';
import { matchClub } from '../clubs/match.js';
import { auditRepo } from '../db/repos/audit.js';
import { clubKeysRepo } from '../db/repos/clubKeys.js';
import { clubsRepo } from '../db/repos/clubs.js';
import { invitationsRepo } from '../db/repos/invitations.js';
import { linksRepo } from '../db/repos/links.js';
import { membershipsRepo } from '../db/repos/memberships.js';
import { oldSiteRepo } from '../db/repos/oldSite.js';
import { usersRepo } from '../db/repos/users.js';
import * as templates from '../mail/templates.js';
import { INVITATION_TTL_MS } from './club.js';
import { HttpError } from './errors.js';
import { setOldResultsShown } from './oldSite.js';
import { EmailSchema } from './schemas/auth.js';
import { IdParamSchema, SlugSchema } from './schemas/clubs.js';
import { parseBody } from './validate.js';

const AddressSchema = v.object({ slug: SlugSchema });
const ShowSchema = v.object({ shown: v.boolean('Say whether to show them') });
const AddAdminSchema = v.object({ email: EmailSchema });
/** Removing the last Admin needs saying so: the club is then left for a new Admin to take on. */
const RemoveSchema = v.object({ lastAdmin: v.optional(v.boolean(), false) });
const KindSchema = v.picklist(['rm3', 'rm2-legacy'], 'not a key kind');
const MergePreviewSchema = v.object({ into: SlugSchema });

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

  /** Tell the club's Admins (and anyone else named) about a site admin's change, in its history. */
  const tell = { db, mailer, urls, log };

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
      { clubId: club.id, slug, actor: auth.user, ip: req.ip ?? null, bySiteAdmin: true },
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

  // Pairs of clubs that look like the same club (L25b), by the check registration uses: same
  // name, short name or website, or names a letter or two apart. Each pair can be merged.
  // Its own path, so it can't be read as a club's address. It compares every pair, so the page
  // asks for it with a button rather than on every visit.
  router.get('/admin/club-duplicates', limit, requireSiteAdmin, (req, res) => {
    mustBePlatform(req);
    const all = clubs.listForMatching();
    const pairs = [];
    for (let i = 0; i < all.length; i++) {
      for (let j = i + 1; j < all.length; j++) {
        const match = matchClub(all[i], [all[j]]);
        if (match.kind === 'none' || !match.club) continue;
        pairs.push({
          a: pick(all[i]),
          b: pick(all[j]),
          kind: match.kind,
          reason: match.reason,
        });
      }
    }
    res.setHeader('Cache-Control', 'no-store');
    res.json({ pairs });
  });

  // Both sides of a merge before it happens (L25b): merging can't be undone.
  router.get('/admin/clubs/:slug/merge-preview', limit, requireSiteAdmin, (req, res) => {
    const from = clubOf(req);
    const { into } = parseBody(MergePreviewSchema, req.query);
    const to = clubs.getBySlug(into);
    if (!to) throw new HttpError('not_found', 'No club has that address');
    if (to.id === from.id) throw new HttpError('validation', 'Choose another club to merge into');
    const side = (/** @type {import('../db/repos/clubs.js').Club} */ c) => ({
      ...pick(c),
      ...clubs.siteAdminDetail(c.id),
      people: membershipsRepo(db).listForClub(c.id).length,
    });
    res.setHeader('Cache-Control', 'no-store');
    res.json({ from: side(from), into: side(to) });
  });

  // Takeover (Chris, 2026-12-15): an Admin added at once, by email, for a club whose Admins are
  // gone or a handover checked by hand. It is an Admin invitation: it counts only when that
  // address's owner follows the link, which proves the address. Every current Admin is told.
  router.post('/admin/clubs/:slug/admins', limit, requireSiteAdmin, async (req, res) => {
    const club = clubOf(req);
    const auth = mustAuth(req);
    const { email } = parseBody(AddAdminSchema, req.body);
    if (club.status !== 'active') {
      throw new HttpError('conflict', 'Only an active club can take on an Admin');
    }
    const invitations = invitationsRepo(db);
    const token = newToken();
    const invite = db.transaction(() => {
      const existing = usersRepo(db).getByEmail(email);
      if (existing && membershipsRepo(db).roleOf(club.id, existing.id)) {
        throw new HttpError(
          'conflict',
          'That person is already part of this club; change their role on its admin page',
          { fields: { email: 'Already part of this club' } },
        );
      }
      return invitations.replace({
        tokenHash: tokenToId(token),
        clubId: club.id,
        email,
        role: 'admin',
        invitedBy: auth.user.id,
        expiresAt: db.clock() + INVITATION_TTL_MS,
      });
    });
    try {
      await mailer.send({
        to: email,
        ...templates.invitation({
          clubName: club.name,
          role: 'admin',
          invitedBy: `${auth.user.name} (RM Live site admin)`,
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
    await recordClubChange(tell, {
      club,
      actor: auth.user,
      action: 'invitation.sent',
      detail: { email, role: 'admin', bySiteAdmin: true },
      summary: `An RM Live site admin invited ${email} as Admin`,
      ip: req.ip ?? null,
    });
    res
      .status(201)
      .json({ invitation: { id: invite.id, email, role: 'admin', expiresAt: invite.expiresAt } });
  });

  // Take someone out of a club. Its last Admin only when the site admin says so (`lastAdmin`).
  router.delete('/admin/clubs/:slug/people/:userId', limit, requireSiteAdmin, async (req, res) => {
    const club = clubOf(req);
    const auth = mustAuth(req);
    const userId = parseBody(IdParamSchema, req.params.userId);
    const { lastAdmin } = parseBody(RemoveSchema, req.body ?? {});
    const memberships = membershipsRepo(db);
    const person = db.transaction(() => {
      const role = memberships.roleOf(club.id, userId);
      if (!role) throw new HttpError('not_found', 'That person is not part of this club');
      if (role === 'admin' && memberships.countAdmins(club.id) <= 1 && !lastAdmin) {
        throw new HttpError(
          'conflict',
          'This is the club’s last Admin. Confirm to leave the club with no Admin until you add one.',
        );
      }
      memberships.remove(club.id, userId);
      return /** @type {import('../db/repos/users.js').User} */ (usersRepo(db).getById(userId));
    });
    await recordClubChange(tell, {
      club,
      actor: auth.user,
      action: 'person.removed',
      detail: { userId, name: person.name, bySiteAdmin: true },
      summary: `An RM Live site admin removed ${person.name} from the club`,
      ip: req.ip ?? null,
    });
    res.status(204).end();
  });

  // A leaked key (L25b): it stops working now, with no new one. RM reconnects with a key made on
  // the club admin page.
  router.delete('/admin/clubs/:slug/keys/:kind', limit, requireSiteAdmin, async (req, res) => {
    const club = clubOf(req);
    const auth = mustAuth(req);
    const kind = parseBody(KindSchema, req.params.kind);
    const had = db.transaction(() => {
      const had = clubKeysRepo(db).revoke(club.id, kind);
      // Connect codes and approved pairings can't collect a key any more either (L12).
      if (had && kind === 'rm3') linksRepo(db).revokeGrants(club.id);
      return had;
    });
    if (!had) throw new HttpError('not_found', 'The club has no such key');
    const label = kind === 'rm3' ? 'club key' : 'RM 2.3 key';
    await recordClubChange(tell, {
      club,
      actor: auth.user,
      action: kind === 'rm3' ? 'key.revoked' : 'rm2key.revoked',
      detail: { bySiteAdmin: true },
      summary: `An RM Live site admin stopped the ${label} working. Make a new one on the club admin page and connect RM again.`,
      ip: req.ip ?? null,
    });
    res.status(204).end();
  });

  return router;
}

/** What a list of clubs shows of each. @param {import('../db/repos/clubs.js').Club} c */
const pick = (c) => ({
  slug: c.slug,
  name: c.name,
  shortName: c.shortName,
  status: c.status,
  unclaimed: c.unclaimed,
});
