// SPDX-License-Identifier: AGPL-3.0-only
import { Router } from 'express';
import * as v from 'valibot';
import { mustBePlatform, requireClubRole } from '../auth/clubAccess.js';
import { mustAuth, requireVerified } from '../auth/middleware.js';
import { giveOldBackups } from '../backups/oldBackups.js';
import { hashClubKey, newClubKey } from '../clubs/keys.js';
import { auditRepo } from '../db/repos/audit.js';
import { clubKeysRepo } from '../db/repos/clubKeys.js';
import { clubsRepo } from '../db/repos/clubs.js';
import { eventsRepo } from '../db/repos/events.js';
import { membershipsRepo } from '../db/repos/memberships.js';
import { oldBackupsRepo } from '../db/repos/oldBackups.js';
import { oldSiteRepo } from '../db/repos/oldSite.js';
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

const ClaimSchema = v.union(
  [
    v.object({ key: KeyField, timeZone: TimeZoneSchema }),
    v.object({ slug: SlugSchema, timeZone: TimeZoneSchema }),
  ],
  'Enter the club’s cloud key, or choose one of your clubs',
);

const ShowSchema = v.object({ shown: v.boolean('Say whether to show them') });

const NO_CLUB =
  'No club from the old site uses that key. Check the cloud key in RM 2.3’s settings.';

/**
 * @param {object} deps
 * @param {import('../db/sqlite.js').Db} deps.db
 * @param {import('./clubs.js').Urls} deps.urls
 * @param {import('../clubs/directory.js').ClubDirectory} deps.directory
 * @param {ReturnType<typeof import('../auth/rateLimit.js').createRateLimiter>} deps.claimLimit
 * @param {import('../log.js').Logger} deps.log
 * @param {import('../realtime/hub.js').Hub} deps.hub
 * @param {import('../clubs/seal.js').KeySealer | null} [deps.sealer] Seals new RM 3 keys (L12).
 * @returns {import('express').Router}
 */
export function oldSiteRouter({ db, urls, directory, claimLimit, log, hub, sealer = null }) {
  const router = Router();
  const clubs = clubsRepo(db);
  const keys = clubKeysRepo(db);
  const memberships = membershipsRepo(db);
  const old = oldSiteRepo(db);
  const audit = auditRepo(db);

  router.post('/clubs/claim', requireVerified, (req, res) => {
    mustBePlatform(req);
    const auth = mustAuth(req);
    const body = parseBody(ClaimSchema, req.body);
    if ('key' in body) {
      const gate = claimLimit.hit(String(auth.user.id));
      if (!gate.allowed) {
        res.setHeader('Retry-After', String(Math.ceil(gate.retryAfterMs / 1000)));
        throw new HttpError('validation', 'Too many tries. Please wait an hour and try again.', {
          status: 429,
        });
      }
    }
    const result = db.transaction(() => {
      let club;
      if ('key' in body) {
        const found = keys.findLive(hashClubKey(body.key));
        club = found ? clubs.getById(found.clubId) : null;
        if (!club?.unclaimed || found?.kind !== 'rm2-legacy') {
          throw new HttpError('not_found', NO_CLUB, { fields: { key: NO_CLUB } });
        }
      } else {
        club = clubs.getBySlug(body.slug);
        if (!club?.unclaimed || memberships.roleOf(club.id, auth.user.id) !== 'admin') {
          throw new HttpError('forbidden', 'You can’t claim that club. Try its cloud key.');
        }
      }
      old.claim(club.id, body.timeZone);
      memberships.upsert(club.id, auth.user.id, 'admin');
      // The club's RM 2.3 backups from the old site (L7) come with it.
      let backups = 0;
      for (const legacyId of old.legacyIdsOf(club.id)) {
        backups += giveOldBackups(db, oldBackupsRepo(db).unclaimedByOldClub(legacyId), club.id);
      }
      audit.add({
        clubId: club.id,
        userId: auth.user.id,
        action: 'club.claimed',
        detail: { by: 'key' in body ? 'key' : 'account', backups },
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
      return { club, key: made.key };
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
    });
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
    const events = eventsRepo(db);
    const gone = db.transaction(() => {
      const before = clubs.getById(club.id)?.oldResultsShown ?? false;
      old.setOldResultsShown(club.id, shown);
      audit.add({
        clubId: club.id,
        userId: auth.user.id,
        action: shown ? 'old_results.shown' : 'old_results.hidden',
        ip: req.ip,
      });
      // Hidden again: anyone watching one of those events is told it is gone, as when one event
      // is hidden, which also takes them out of its room.
      if (shown || !before) return [];
      return old.importedEvents(club.id).map((e) => ({ ...e, seq: events.bumpSeq(e.id) }));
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
    res.json({ ...old.countOld(club.id), shown });
  });

  return router;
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
