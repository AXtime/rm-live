// SPDX-License-Identifier: AGPL-3.0-only
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import * as v from 'valibot';
import { mustBePlatform, requireClubRole } from '../auth/clubAccess.js';
import { mustAuth, requireVerified } from '../auth/middleware.js';
import { hashClubKey, newClubKey } from '../clubs/keys.js';
import { auditRepo } from '../db/repos/audit.js';
import { clubKeysRepo } from '../db/repos/clubKeys.js';
import { clubsRepo } from '../db/repos/clubs.js';
import { eventsRepo } from '../db/repos/events.js';
import { membershipsRepo } from '../db/repos/memberships.js';
import { oldBackupsRepo } from '../db/repos/oldBackups.js';
import { oldSiteRepo } from '../db/repos/oldSite.js';
import { rejoinsRepo } from '../db/repos/rejoins.js';
import { notify } from '../mail/notify.js';
import * as templates from '../mail/templates.js';
import { claimOldClub } from '../oldSite/claim.js';
import { RESERVED_SLUGS } from '../tenant/reserved.js';
import { HttpError } from './errors.js';
import { SlugSchema, TimeZoneSchema } from './schemas/clubs.js';
import { parseBody } from './validate.js';

// The clubs and results brought from the old live.axti.me (L11). A club from the old site waits,
// unserved, until it is claimed: by one of its old Admins, once they have taken their account
// back through a password-reset email, or by anyone with its RM 2.3 cloud key. Its old events
// and posted results stay off its pages until an Admin chooses to show them.

const KeyField = v.pipe(
  v.string('Enter the cloud key from RM 2.3'),
  v.trim(),
  v.minLength(8, 'That is too short to be an RM 2.3 cloud key'),
  v.maxLength(200, 'That is too long to be an RM 2.3 cloud key'),
  v.regex(/^[^\s\p{Cc}]+$/u, 'A cloud key has no spaces'),
);

// Choices made while claiming (the claim page's steps): the club's address, which the import
// only guessed, and whether its old results go public now. Both can be left out.
const Choices = {
  timeZone: TimeZoneSchema,
  address: v.optional(SlugSchema),
  showOldResults: v.optional(v.boolean('Say whether to show them')),
};

const ClaimSchema = v.union(
  [v.object({ key: KeyField, ...Choices }), v.object({ slug: SlugSchema, ...Choices })],
  'Enter the club’s cloud key, or choose one of your clubs',
);

const CheckSchema = v.union(
  [v.object({ key: KeyField }), v.object({ slug: SlugSchema })],
  'Enter the club’s cloud key, or choose one of your clubs',
);

const ShowSchema = v.object({ shown: v.boolean('Say whether to show them') });

const RejoinSchema = v.object({ slug: SlugSchema });

const NO_CLUB =
  'No club from the old site uses that key. Check the cloud key in RM 2.3’s settings.';

/**
 * @param {object} deps
 * @param {import('../db/sqlite.js').Db} deps.db
 * @param {import('../mail/mailer.js').Mailer} deps.mailer
 * @param {import('./clubs.js').Urls} deps.urls
 * @param {import('../clubs/directory.js').ClubDirectory} deps.directory
 * @param {ReturnType<typeof import('../auth/rateLimit.js').createRateLimiter>} deps.claimLimit
 * @param {import('../log.js').Logger} deps.log
 * @param {import('../realtime/hub.js').Hub} deps.hub
 * @param {import('../clubs/seal.js').KeySealer | null} [deps.sealer] Seals new RM 3 keys (L12).
 * @returns {import('express').Router}
 */
export function oldSiteRouter({
  db,
  mailer,
  urls,
  directory,
  claimLimit,
  log,
  hub,
  sealer = null,
}) {
  const router = Router();
  const clubs = clubsRepo(db);
  const keys = clubKeysRepo(db);
  const memberships = membershipsRepo(db);
  const old = oldSiteRepo(db);
  const audit = auditRepo(db);
  const oldBackups = oldBackupsRepo(db);
  const rejoins = rejoinsRepo(db);
  // Every check and claim, whichever way, is limited per address too: generous for someone
  // stepping back and forth through the claim page, small for anyone probing clubs.
  const rateLimitAttempts = rateLimit({
    windowMs: 60 * 60 * 1000,
    limit: 60,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, _res, next) =>
      next(
        new HttpError('validation', 'Too many tries. Please wait an hour and try again.', {
          status: 429,
        }),
      ),
  });

  // Reading which clubs wait to be rejoined: generous, for the claim page loading again.
  const rateLimitReads = rateLimit({
    windowMs: 60 * 60 * 1000,
    limit: 300,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, _res, next) =>
      next(
        new HttpError('validation', 'Too many tries. Please wait an hour and try again.', {
          status: 429,
        }),
      ),
  });

  /**
   * Tries with a cloud key are limited per person, as guessing keys is the attack.
   * @param {import('express').Response} res @param {number} userId
   */
  function limitKeyTries(res, userId) {
    const gate = claimLimit.hit(String(userId));
    if (!gate.allowed) {
      res.setHeader('Retry-After', String(Math.ceil(gate.retryAfterMs / 1000)));
      throw new HttpError('validation', 'Too many tries. Please wait an hour and try again.', {
        status: 429,
      });
    }
  }

  /**
   * The unclaimed club a claim is for: the one the old cloud key belongs to, or one the person
   * was an Admin of on the old site.
   * @param {{ key: string } | { slug: string }} body @param {number} userId
   */
  function clubToClaim(body, userId) {
    if ('key' in body) {
      const found = keys.findLive(hashClubKey(body.key));
      const club = found ? clubs.getById(found.clubId) : null;
      if (!club?.unclaimed || found?.kind !== 'rm2-legacy') {
        throw new HttpError('not_found', NO_CLUB, { fields: { key: NO_CLUB } });
      }
      return club;
    }
    const club = clubs.getBySlug(body.slug);
    if (!club?.unclaimed || memberships.roleOf(club.id, userId) !== 'admin') {
      throw new HttpError('forbidden', 'You can’t claim that club. Try its cloud key.');
    }
    return club;
  }

  // What claiming a club brings back, before it is claimed: its name, the address the import
  // gave it, and how much history and how many backups come with it. Only for someone who could
  // claim it.
  router.post('/clubs/claim/check', rateLimitAttempts, requireVerified, (req, res) => {
    mustBePlatform(req);
    const auth = mustAuth(req);
    const body = parseBody(CheckSchema, req.body);
    if ('key' in body) limitKeyTries(res, auth.user.id);
    const club = clubToClaim(body, auth.user.id);
    // Backups still filed under the club's old id, plus those the backup import already gave
    // it by cloud key (the old site's import stores each waiting club's key first).
    const backups = old
      .legacyIdsOf(club.id)
      .reduce(
        (n, id) => n + oldBackups.unclaimedByOldClub(id).length,
        oldBackups.countGivenTo(club.id),
      );
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      club: { slug: club.slug, name: club.name, url: urls.club(club.slug, '/') },
      ...old.countOld(club.id),
      backups,
    });
  });

  router.post('/clubs/claim', rateLimitAttempts, requireVerified, (req, res) => {
    mustBePlatform(req);
    const auth = mustAuth(req);
    const body = parseBody(ClaimSchema, req.body);
    if ('key' in body) limitKeyTries(res, auth.user.id);
    const result = db.transaction(() => {
      const club = clubToClaim(body, auth.user.id);
      // A new address is checked like a new club's: not reserved, not another club's, not one
      // a renamed club gave up within the year.
      if (body.address && body.address !== club.slug) {
        const problem = RESERVED_SLUGS.has(body.address)
          ? 'That address is reserved'
          : clubs.slugTaken(body.address)
            ? 'Another club uses that address'
            : null;
        if (problem) throw new HttpError('conflict', problem, { fields: { address: problem } });
        old.setUnclaimedSlug(club.id, body.address);
        club.slug = body.address;
      }
      claimOldClub(db, {
        clubId: club.id,
        userId: auth.user.id,
        timeZone: body.timeZone,
        by: 'key' in body ? 'key' : 'account',
        ip: req.ip,
      });
      // RM 3 needs a key of its own; the old key stays as the club's RM 2.3 key.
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
      // The Admin's opt-in, made while claiming (nothing old is public until one is made).
      if (body.showOldResults) {
        old.setOldResultsShown(club.id, true);
        audit.add({
          clubId: club.id,
          userId: auth.user.id,
          action: 'old_results.shown',
          ip: req.ip,
        });
      }
      return { club, key: made.key, shown: body.showOldResults === true };
    });
    directory.refresh();
    log.info('Old club claimed', { slug: result.club.slug });
    res.status(201).json({
      club: {
        id: result.club.id,
        slug: result.club.slug,
        name: result.club.name,
        status: 'active',
        role: 'admin',
        url: urls.club(result.club.slug, '/'),
      },
      key: result.key,
      oldResultsShown: result.shown,
    });
  });

  // Clubs this person ran on the old site that someone else has brought back: they ask to
  // rejoin, and the club's Admins decide (on its admin page).
  router.get('/clubs/rejoin', rateLimitReads, requireVerified, (req, res) => {
    mustBePlatform(req);
    const auth = mustAuth(req);
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      clubs: rejoins.listForUser(auth.user.id).map((c) => ({
        slug: c.slug,
        name: c.name,
        role: c.role,
        asked: c.askedAt != null,
        url: urls.club(c.slug, '/'),
      })),
    });
  });

  router.post('/clubs/rejoin', rateLimitAttempts, requireVerified, async (req, res) => {
    mustBePlatform(req);
    const auth = mustAuth(req);
    const { slug } = parseBody(RejoinSchema, req.body);
    const asked = db.transaction(() => {
      const club = rejoins.listForUser(auth.user.id).find((c) => c.slug === slug);
      if (!club) throw new HttpError('not_found', 'There is no club to rejoin at that address');
      // Asking again sends nothing more: the Admins were told once.
      if (club.askedAt != null) return null;
      rejoins.markAsked(club.clubId, auth.user.id);
      audit.add({
        clubId: club.clubId,
        userId: auth.user.id,
        action: 'rejoin.asked',
        detail: { userId: auth.user.id, name: auth.user.name },
        ip: req.ip,
      });
      return club;
    });
    if (asked) {
      await notify(
        { mailer, log },
        memberships.admins(asked.clubId).map((a) => a.email),
        templates.rejoinAsked({
          clubName: asked.name,
          name: auth.user.name,
          email: auth.user.email,
          role: templates.roleName(asked.role),
          link: urls.club(asked.slug, '/admin'),
        }),
      );
    }
    res.json({ asked: true });
  });

  router.get('/club/old-results', (req, res) => {
    const { club } = requireClubRole(db, req, 'admin');
    res.setHeader('Cache-Control', 'no-store');
    const fresh = clubs.getById(club.id);
    res.json({ ...old.countOld(club.id), shown: fresh?.oldResultsShown ?? false });
  });

  router.patch('/club/old-results', (req, res) => {
    const { club, auth } = requireClubRole(db, req, 'admin');
    const { shown } = parseBody(ShowSchema, req.body);
    setOldResultsShown({ db, hub }, { clubId: club.id, shown, actorId: auth.user.id, ip: req.ip });
    res.json({ ...old.countOld(club.id), shown });
  });

  return router;
}

/**
 * Show or hide what a club brought from the old site (L11), for its Admins or a site admin
 * (L25). Hidden again: anyone watching one of those events is told it is gone, as when one event
 * is hidden, which also takes them out of its room.
 * @param {{ db: import('../db/sqlite.js').Db, hub: import('../realtime/hub.js').Hub }} deps
 * @param {{ clubId: number, shown: boolean, actorId: number, ip: string | null | undefined }} change
 */
export function setOldResultsShown({ db, hub }, { clubId, shown, actorId, ip }) {
  const clubs = clubsRepo(db);
  const old = oldSiteRepo(db);
  const events = eventsRepo(db);
  const gone = db.transaction(() => {
    const before = clubs.getById(clubId)?.oldResultsShown ?? false;
    old.setOldResultsShown(clubId, shown);
    auditRepo(db).add({
      clubId,
      userId: actorId,
      action: shown ? 'old_results.shown' : 'old_results.hidden',
      ip: ip ?? null,
    });
    if (shown || !before) return [];
    return old.importedEvents(clubId).map((e) => ({ ...e, seq: events.bumpSeq(e.id) }));
  });
  for (const e of gone) {
    hub.publish(e.id, {
      pathId: e.pathId,
      seq: e.seq,
      full: false,
      removed: true,
      event: null,
      rows: [],
    });
  }
}

/**
 * Links into the old site (`/results/<id>`, `/live/<club>/<event>`, `/club/<club>`) go to the
 * club's new address, but only for a club that is live and shows its old results. Anything else
 * falls through to the page that says it isn't here, so an old link tells nobody a club exists.
 * @param {import('../db/sqlite.js').Db} db
 * @param {import('./clubs.js').Urls} urls
 * @returns {import('express').RequestHandler}
 */
export function oldLinks(db, urls) {
  const old = oldSiteRepo(db);
  const OLD_ID = /^[0-9a-f]{24}$/;
  const REPORT_ID = /^[A-Za-z0-9_-]{6,20}$/;
  return (req, res, next) => {
    if (req.tenant?.kind !== 'platform' || (req.method !== 'GET' && req.method !== 'HEAD')) {
      return next();
    }
    const parts = req.path.split('/').filter(Boolean);
    let to = null;
    if (parts[0] === 'results' && parts.length === 2 && REPORT_ID.test(parts[1])) {
      const slug = old.shownReportClub(parts[1]);
      if (slug) to = urls.club(slug, `/results/${parts[1]}`);
    } else if (parts[0] === 'club' && parts.length === 2 && OLD_ID.test(parts[1])) {
      const club = old.shownClub(parts[1]);
      if (club) to = urls.club(club.slug, '/');
    } else if (parts[0] === 'live' && parts.length === 3 && OLD_ID.test(parts[1])) {
      const club = old.shownClub(parts[1]);
      const pathId = club ? old.shownEventPath(club.id, decodeURIComponent(parts[2])) : null;
      if (club && pathId) to = urls.club(club.slug, `/e/${encodeURIComponent(pathId)}`);
    }
    if (!to) return next();
    // Temporary and not cached: hiding the old results again must stop the redirect.
    res.setHeader('Cache-Control', 'no-store');
    res.redirect(302, to);
  };
}
