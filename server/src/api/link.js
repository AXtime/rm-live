// SPDX-License-Identifier: AGPL-3.0-only
import { Router } from 'express';
import * as v from 'valibot';
import { mustBePlatform, requireClubRole } from '../auth/clubAccess.js';
import { clubFromKey } from '../auth/clubKey.js';
import { mustAuth, requireAuth, requireVerified } from '../auth/middleware.js';
import { claimOldBackupsByKey } from '../backups/oldBackups.js';
import { recordClubChange } from '../clubs/changes.js';
import { hashClubKey, newClubKey } from '../clubs/keys.js';
import {
  hashLinkCode,
  hashPollSecret,
  newLinkCode,
  newPollSecret,
  normalizeLinkCode,
} from '../clubs/linkCodes.js';
import { auditRepo } from '../db/repos/audit.js';
import { clubKeysRepo } from '../db/repos/clubKeys.js';
import { clubsRepo } from '../db/repos/clubs.js';
import { linksRepo } from '../db/repos/links.js';
import { membershipsRepo } from '../db/repos/memberships.js';
import { usersRepo } from '../db/repos/users.js';
import { notify } from '../mail/notify.js';
import * as templates from '../mail/templates.js';
import { claimOldClub } from '../oldSite/claim.js';
import { HttpError } from './errors.js';
import { EmailSchema } from './schemas/auth.js';
import { IdParamSchema, SlugSchema, TimeZoneSchema } from './schemas/clubs.js';
import { parseBody } from './validate.js';

// Connecting an RM install to a club without copying keys (L12, the pairing plan;
// conversion/sync-protocol.md "Linking an install").
//
// A. RM is online: its server starts a pairing (link/start), shows the pairing code, and polls
//    (link/poll) while an Admin of the club approves it on live (/link/<code>). The key goes from
//    live's server to RM's server in the poll's reply; the browser only ever sees the code.
// B. RM is offline: an Admin makes a connect code on the club admin page, the person types it
//    into RM, and RM redeems it (link/redeem) once it can reach live.
//
// One key per club, shared by all its computers (Chris, 2026-12-09): live keeps it sealed, so
// each new computer gets the same key and the others stay connected. Every connection is emailed
// to all the club's Admins; "Make a new key" cuts off every computer at once.

const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;
/** How long a pairing code works before an Admin approves it. */
export const PAIRING_MS = 30 * MINUTE;
/** After approval, RM has a day to collect its key (it polls every few seconds). */
const COLLECT_MS = DAY;
/** A club waiting for the site admin keeps the pairing this long. */
const REVIEW_MS = 7 * DAY;
/** How long a connect code works. */
export const CONNECT_CODE_MS = 7 * DAY;
/** Seconds RM waits between polls, and while a club is being reviewed. */
const INTERVAL = 5;
const REVIEW_INTERVAL = 600;

const InstallSchema = v.object({
  id: v.pipe(v.string('Send the install id'), v.uuid('The install id is a UUID'), v.toLowerCase()),
  name: v.pipe(
    v.string('Send the computer’s name'),
    v.trim(),
    v.minLength(1, 'Send the computer’s name'),
    v.maxLength(60, 'Use at most 60 characters'),
  ),
});
const VersionSchema = v.optional(v.pipe(v.string(), v.maxLength(30)), '');
const Text = (/** @type {number} */ max) =>
  v.optional(v.pipe(v.string(), v.trim(), v.maxLength(max)), '');

const StartSchema = v.object({
  protocol: v.literal(1, 'This server speaks protocol 1'),
  rmVersion: VersionSchema,
  install: InstallSchema,
  // An install that came from RM 2.3 sends its old cloud key, to bring the club's old backups
  // and old-site data along (plan chunk 6).
  rm2CloudKey: v.optional(
    v.pipe(v.string(), v.trim(), v.maxLength(64, 'Use at most 64 characters')),
    '',
  ),
  club: v.optional(v.object({ name: Text(100), shortName: Text(20) })),
  contact: v.optional(
    v.object({ name: Text(100), email: v.optional(v.union([v.literal(''), EmailSchema]), '') }),
  ),
});
const RedeemSchema = v.object({
  protocol: v.literal(1, 'This server speaks protocol 1'),
  rmVersion: VersionSchema,
  code: v.pipe(v.string('Send the connect code'), v.maxLength(20)),
  install: InstallSchema,
});
const ApproveSchema = v.object({
  club: SlugSchema,
  // Only to claim a club brought from the old site (it had none there).
  timeZone: v.optional(TimeZoneSchema),
});
const ForgetSchema = v.object({
  installId: v.pipe(v.string(), v.uuid('The install id is a UUID'), v.toLowerCase()),
});
const CodeParamSchema = v.pipe(v.string(), v.maxLength(20));

const NO_PAIRING = 'That code isn’t valid. Start again from RM.';
const NO_CODE = 'That connect code isn’t valid. Make a new one on the club’s admin page.';

/**
 * @param {object} deps
 * @param {import('../db/sqlite.js').Db} deps.db
 * @param {import('../mail/mailer.js').Mailer} deps.mailer
 * @param {import('./clubs.js').Urls} deps.urls
 * @param {import('../clubs/seal.js').KeySealer} deps.sealer
 * @param {import('../log.js').Logger} deps.log
 * @param {import('../clubs/directory.js').ClubDirectory} deps.directory
 * @param {{ start: RateLimiter, redeem: RateLimiter, lookup: RateLimiter, oldKey: RateLimiter }} deps.limits
 *   `oldKey`: pairings that carry an RM 2.3 cloud key, per IP, since the page says what it matched.
 * @returns {import('express').Router}
 *
 * @typedef {ReturnType<typeof import('../auth/rateLimit.js').createRateLimiter>} RateLimiter
 */
export function linkRouter({ db, mailer, urls, sealer, log, directory, limits }) {
  const router = Router();
  const links = linksRepo(db);
  const clubs = clubsRepo(db);
  const keys = clubKeysRepo(db);
  const memberships = membershipsRepo(db);
  const audit = auditRepo(db);

  /**
   * Count an action (or, with `count` false, only check for a lockout); 429 once the window's
   * budget is used up.
   * @param {RateLimiter} limit @param {string} who @param {import('express').Response} res
   */
  function gate(limit, who, res, count = true) {
    const hit = count ? limit.hit(who) : limit.check(who);
    if (!hit.allowed) {
      res.setHeader('Retry-After', String(Math.ceil(hit.retryAfterMs / 1000)));
      throw new HttpError('validation', 'Too many tries. Please wait and try again.', {
        status: 429,
      });
    }
  }

  /** @param {import('../db/repos/clubs.js').Club} club */
  const clubInfo = (club) => ({ name: club.name, slug: club.slug, url: urls.club(club.slug, '/') });

  /**
   * The club's key for a computer it is connecting. Call inside a transaction. The club's own
   * key when live kept it; otherwise (a key made before L12, or none) a new one, which replaces
   * the old one.
   * @param {number} clubId @param {number | null} actorId
   * @returns {{ key: string, replaced: string | null }} `replaced`: the prefix of a key that
   *   stopped working.
   */
  function keyForComputer(clubId, actorId) {
    const kept = keys.sealedRm3(clubId);
    if (kept) return { key: sealer.open(kept.sealed), replaced: null };
    const before = keys.current(clubId, 'rm3');
    const made = newClubKey();
    keys.replace({
      clubId,
      kind: 'rm3',
      keyHash: made.hash,
      prefix: made.prefix,
      createdBy: actorId,
      sealed: sealer.seal(made.key),
    });
    return { key: made.key, replaced: before?.prefix ?? null };
  }

  /**
   * Tell every Admin that a computer was connected (and, when it had to be, that the old key
   * stopped working).
   * @param {import('../db/repos/clubs.js').Club} club
   * @param {import('../db/repos/users.js').User | null} actor
   * @param {string} computer
   * @param {string | null} replaced
   * @param {string | undefined} ip
   */
  async function tellAdmins(club, actor, computer, replaced, ip) {
    const summary = `The computer “${computer}” was connected to RM Live${
      replaced
        ? `. It got a new club key, so the old one (${replaced}…) stopped working: connect your other computers again`
        : ''
    }. If you don’t know this computer, make a new club key on the club’s admin page: that cuts off every computer, and yours reconnect with one Connect press`;
    if (actor) {
      await recordClubChange(
        { db, mailer, urls, log },
        { club, actor, action: 'install.connected', summary, ip, audited: true },
      );
      return;
    }
    await notify(
      { mailer, log },
      memberships.admins(club.id).map((a) => a.email),
      templates.clubChanged({
        clubName: club.name,
        change: summary,
        by: 'a connect code',
        link: urls.club(club.slug, '/admin'),
      }),
    );
  }

  // --- A. RM starts a pairing and polls for its key ---

  router.post('/link/start', (req, res) => {
    mustBePlatform(req);
    gate(limits.start, req.ip ?? '', res);
    const body = parseBody(StartSchema, req.body);
    if (body.rm2CloudKey) gate(limits.oldKey, req.ip ?? '', res);
    const code = newLinkCode();
    const poll = newPollSecret();
    const expiresAt = db.clock() + PAIRING_MS;
    links.insert({
      codeHash: hashLinkCode(/** @type {string} */ (normalizeLinkCode(code)), 'pair'),
      pollHash: poll.hash,
      prefill: {
        clubName: body.club?.name ?? '',
        shortName: body.club?.shortName ?? '',
        contactName: body.contact?.name ?? '',
        contactEmail: body.contact?.email ?? '',
      },
      installId: body.install.id,
      installName: body.install.name,
      rmVersion: body.rmVersion,
      rm2Key: body.rm2CloudKey
        ? { hash: hashClubKey(body.rm2CloudKey), prefix: body.rm2CloudKey.slice(0, 6) }
        : null,
      expiresAt,
    });
    res.setHeader('Cache-Control', 'no-store');
    res.status(201).json({
      code,
      pollSecret: poll.secret,
      url: urls.platform(`/link/${code}`),
      interval: INTERVAL,
      expiresIn: PAIRING_MS / 1000,
    });
  });

  router.post('/link/poll', async (req, res) => {
    mustBePlatform(req);
    res.setHeader('Cache-Control', 'no-store');
    const match = /^Bearer\s+(\S+)\s*$/i.exec(req.headers.authorization ?? '');
    const link = match ? links.byPollSecret(hashPollSecret(match[1])) : null;
    if (!link) throw new HttpError('unauthorized', 'Unknown pairing. Start again.');
    const now = db.clock();
    if (link.status === 'cancelled') return void res.json({ status: 'cancelled' });
    if (link.status === 'delivered' || link.expiresAt <= now) {
      return void res.json({ status: 'expired' });
    }
    const interval = link.status === 'review' ? REVIEW_INTERVAL : INTERVAL;
    // A second's slack for timers that fire early.
    if (link.lastPollAt !== null && now - link.lastPollAt < interval * 1000 - 1000) {
      res.setHeader('Retry-After', String(interval));
      throw new HttpError('validation', 'slow_down: poll at most once per interval', {
        status: 429,
      });
    }
    links.polled(link.id, now);
    if (link.status === 'waiting') return void res.json({ status: 'waiting', interval });

    const club = link.clubId === null ? null : clubs.getById(link.clubId);
    if (!club || club.status === 'suspended') {
      links.setStatus(link.id, 'cancelled');
      return void res.json({ status: 'cancelled' });
    }
    if (club.status === 'pending')
      return void res.json({ status: 'review', interval: REVIEW_INTERVAL });

    const approver = link.approvedBy === null ? null : usersRepo(db).getById(link.approvedBy);
    const given = db.transaction(() => {
      const fresh = links.byId(link.id);
      if (fresh?.status !== 'linked' && fresh?.status !== 'review') return null;
      const got = keyForComputer(club.id, link.approvedBy);
      links.connectInstall({
        clubId: club.id,
        installId: link.installId,
        name: link.installName,
        rmVersion: link.rmVersion,
      });
      links.setStatus(link.id, 'delivered');
      audit.add({
        clubId: club.id,
        userId: link.approvedBy,
        action: 'install.connected',
        detail: { name: link.installName, how: 'pairing', newKey: got.replaced !== null },
        ip: req.ip,
      });
      return got;
    });
    if (!given) return void res.json({ status: 'expired' });
    // Admins were told when it was approved; tell them again only if the key changed.
    if (given.replaced) await tellAdmins(club, approver, link.installName, given.replaced, req.ip);
    log.info('Computer connected', { slug: club.slug });
    res.json({ status: 'linked', key: given.key, club: clubInfo(club) });
  });

  // --- The pairing page on live (/link/<code>) ---

  /**
   * The club brought from the old site (L11) that the install's old RM 2.3 key belongs to, while
   * nobody has claimed it.
   * @param {import('../db/repos/links.js').RmLink} link
   */
  function oldClubOf(link) {
    if (!link.rm2Key) return null;
    const key = keys.findLive(link.rm2Key.hash);
    const club = key?.kind === 'rm2-legacy' ? clubs.getById(key.clubId) : null;
    return club?.unclaimed ? club : null;
  }

  /**
   * The pairing a code names, for the person approving it.
   * @param {import('express').Request} req @param {import('express').Response} res
   */
  function pairingFor(req, res) {
    mustBePlatform(req);
    const auth = mustAuth(req);
    // Codes are guessable only by trying many: after too many misses, no code is looked up.
    gate(limits.lookup, String(auth.user.id), res, false);
    const code = normalizeLinkCode(parseBody(CodeParamSchema, req.params.code));
    const link = code ? links.byCode(hashLinkCode(code, 'pair')) : null;
    if (!link) {
      limits.lookup.hit(String(auth.user.id));
      throw new HttpError('not_found', NO_PAIRING);
    }
    return { link, auth, code: /** @type {string} */ (code) };
  }

  // Before logging in: what the pairing page needs to greet the person and fill in the sign-up
  // and login forms with what RM sent (the plan: prefill only after Connect was pressed in RM,
  // which is when RM sends it). Only while the pairing waits; misses count per IP.
  router.get('/link/:code/preview', (req, res) => {
    mustBePlatform(req);
    const who = `ip:${req.ip ?? ''}`;
    gate(limits.lookup, who, res, false);
    const code = normalizeLinkCode(parseBody(CodeParamSchema, req.params.code));
    const link = code ? links.byCode(hashLinkCode(code, 'pair')) : null;
    if (!link || link.status !== 'waiting' || link.expiresAt <= db.clock()) {
      if (!link) limits.lookup.hit(who);
      throw new HttpError('not_found', NO_PAIRING);
    }
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      install: { name: link.installName },
      clubName: link.prefill.clubName ?? '',
      contact: { name: link.prefill.contactName ?? '', email: link.prefill.contactEmail ?? '' },
      expiresAt: link.expiresAt,
    });
  });

  router.get('/link/:code', requireAuth, (req, res) => {
    const { link, auth, code } = pairingFor(req, res);
    const expired = link.status !== 'delivered' && link.expiresAt <= db.clock();
    const club = link.clubId === null ? null : clubs.getById(link.clubId);
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      code: `${code.slice(0, 4)}-${code.slice(4)}`,
      install: { name: link.installName, rmVersion: link.rmVersion },
      startedAt: link.createdAt,
      expiresAt: link.expiresAt,
      status: expired ? 'expired' : link.status,
      club: club && clubInfo(club),
      // What RM sent is only kept while the pairing waits.
      prefill: link.status === 'waiting' && !expired ? link.prefill : {},
      // RM sent an old RM 2.3 cloud key that belongs to a club from the old site nobody has
      // claimed: approving it for that club claims it (with a time zone).
      oldClub:
        link.status === 'waiting'
          ? (() => {
              const old = oldClubOf(link);
              return old && { slug: old.slug, name: old.name };
            })()
          : null,
      // The clubs this person may connect it to: where they are an Admin.
      clubs: memberships
        .listForUser(auth.user.id)
        // A club from the old site is claimed first (it has no approval waiting).
        .filter((c) => c.role === 'admin' && c.status !== 'suspended' && !c.unclaimed)
        .map((c) => ({ slug: c.slug, name: c.name, status: c.status })),
    });
  });

  router.post('/link/:code/approve', requireVerified, async (req, res) => {
    const { link, auth } = pairingFor(req, res);
    const body = parseBody(ApproveSchema, req.body);
    const found = clubs.getBySlug(body.club);
    // The install's old RM 2.3 key belongs to this club from the old site: approving claims it.
    const claiming = found !== null && oldClubOf(link)?.id === found.id;
    if (claiming && !body.timeZone) {
      throw new HttpError('validation', 'Choose the club’s time zone', {
        fields: { timeZone: 'Choose the club’s time zone' },
      });
    }
    if (found?.unclaimed && !claiming && memberships.roleOf(found.id, auth.user.id) === 'admin') {
      // Brought from the old site: nobody reviews it, so it must be claimed before RM connects.
      throw new HttpError(
        'conflict',
        'This club is waiting to be claimed from the old site. Claim it first (Claim on your account page), then connect RM with this code.',
      );
    }
    if (
      !found ||
      found.status === 'suspended' ||
      (!claiming && (found.unclaimed || memberships.roleOf(found.id, auth.user.id) !== 'admin'))
    ) {
      throw new HttpError('forbidden', 'Only an Admin of the club can connect a computer to it');
    }
    const now = db.clock();
    const outcome = db.transaction(() => {
      const fresh = links.byId(link.id);
      if (!fresh || fresh.expiresAt <= now)
        throw new HttpError('not_found', 'This code has expired. Start again from RM.', {
          status: 410,
        });
      if (fresh.status !== 'waiting')
        throw new HttpError('conflict', 'This computer was already connected or turned down.');
      /** @type {{ status: 'claimed' | 'ok' | 'other_club' | 'unknown', added: number, keySet: boolean } | null} */
      let old = null;
      if (claiming) {
        const added = claimOldClub(db, {
          clubId: found.id,
          userId: auth.user.id,
          timeZone: /** @type {string} */ (body.timeZone),
          by: 'pairing',
          ip: req.ip,
        });
        old = { status: 'claimed', added, keySet: false };
      } else if (link.rm2Key) {
        // The club's RM 2.3 backups from the old site, as when an Admin enters the old key.
        const got = claimOldBackupsByKey(db, {
          clubId: found.id,
          keyHash: link.rm2Key.hash,
          prefix: link.rm2Key.prefix,
          userId: auth.user.id,
        });
        old = got.status === 'ok' ? { ...got } : { status: got.status, added: 0, keySet: false };
        if (got.status === 'ok') {
          audit.add({
            clubId: found.id,
            userId: auth.user.id,
            action: 'backup.claimed',
            detail: { count: got.added, keySet: got.keySet, how: 'pairing' },
            ip: req.ip,
          });
        }
      }
      const club = /** @type {import('../db/repos/clubs.js').Club} */ (clubs.getById(found.id));
      const status = club.status === 'pending' ? 'review' : 'linked';
      links.approve(link.id, {
        clubId: club.id,
        approvedBy: auth.user.id,
        status,
        expiresAt: now + (status === 'review' ? REVIEW_MS : COLLECT_MS),
      });
      audit.add({
        clubId: club.id,
        userId: auth.user.id,
        action: 'install.approved',
        detail: { name: link.installName },
        ip: req.ip,
      });
      return { club, status, old };
    });
    const { club, status, old } = outcome;
    if (claiming) {
      directory.refresh();
      log.info('Old club claimed', { slug: club.slug });
    }
    if (old?.keySet && link.rm2Key) {
      // Like any RM 2.3 key change, every Admin is told: the key laptops used stopped working.
      await recordClubChange(
        { db, mailer, urls, log },
        {
          club,
          actor: auth.user,
          action: 'backup.claimed',
          summary: `The old site's backups were brought over, and the club's old RM 2.3 cloud key is its RM 2.3 key again (${link.rm2Key.prefix}…); any other RM 2.3 key stopped working`,
          ip: req.ip,
          audited: true,
        },
      );
    }
    await tellAdmins(club, auth.user, link.installName, null, req.ip);
    res.json({
      status,
      club: clubInfo(club),
      old: old && { status: old.status, backups: old.added },
    });
  });

  router.post('/link/:code/cancel', requireVerified, (req, res) => {
    const { link } = pairingFor(req, res);
    if (link.status !== 'waiting')
      throw new HttpError('conflict', 'This computer was already connected or turned down.');
    links.setStatus(link.id, 'cancelled');
    res.json({ status: 'cancelled' });
  });

  // --- B. A connect code made on live, redeemed by RM ---

  router.post('/club/link-codes', async (req, res) => {
    const { club, auth } = requireClubRole(db, req, 'admin');
    const code = newLinkCode();
    const expiresAt = db.clock() + CONNECT_CODE_MS;
    db.transaction(() => {
      links.insertCode({
        codeHash: hashLinkCode(/** @type {string} */ (normalizeLinkCode(code)), 'connect'),
        clubId: club.id,
        createdBy: auth.user.id,
        expiresAt,
      });
      audit.add({ clubId: club.id, userId: auth.user.id, action: 'install.code_made', ip: req.ip });
    });
    res.setHeader('Cache-Control', 'no-store');
    res.status(201).json({ code, expiresAt });
  });

  router.post('/link/redeem', async (req, res) => {
    mustBePlatform(req);
    // Only failed tries count, so a club setting up many computers isn't locked out.
    gate(limits.redeem, req.ip ?? '', res, false);
    const body = parseBody(RedeemSchema, req.body);
    const code = normalizeLinkCode(body.code);
    const found = code ? links.unusedCode(hashLinkCode(code, 'connect')) : null;
    if (!found) {
      limits.redeem.hit(req.ip ?? '');
      throw new HttpError('not_found', NO_CODE, { fields: { code: NO_CODE } });
    }
    if (found.expired) {
      throw new HttpError('not_found', 'That connect code has expired. Make a new one on live.', {
        status: 410,
      });
    }
    const club = clubs.getById(found.clubId);
    if (club?.status !== 'active') {
      throw new HttpError('forbidden', 'This club is not active on RM Live');
    }
    const given = db.transaction(() => {
      if (!links.useCode(found.id)) throw new HttpError('not_found', NO_CODE);
      const got = keyForComputer(club.id, found.createdBy);
      links.connectInstall({
        clubId: club.id,
        installId: body.install.id,
        name: body.install.name,
        rmVersion: body.rmVersion,
      });
      audit.add({
        clubId: club.id,
        userId: found.createdBy,
        action: 'install.connected',
        detail: { name: body.install.name, how: 'code', newKey: got.replaced !== null },
        ip: req.ip,
      });
      return got;
    });
    const maker = found.createdBy === null ? null : usersRepo(db).getById(found.createdBy);
    await tellAdmins(club, maker, body.install.name, given.replaced, req.ip);
    res.setHeader('Cache-Control', 'no-store');
    res.json({ key: given.key, club: clubInfo(club) });
  });

  // --- The club's computers ---

  // RM's Disconnect: off the club's list; the key keeps working on its other computers.
  router.delete('/link/install', (req, res) => {
    mustBePlatform(req);
    const { club } = clubFromKey(db, req);
    const { installId } = parseBody(ForgetSchema, req.body);
    const gone = links.removeInstall(club.id, { installId });
    if (gone) {
      audit.add({
        clubId: club.id,
        userId: null,
        action: 'install.disconnected',
        detail: { name: gone.name },
        ip: req.ip,
      });
    }
    res.json({ ok: true });
  });

  router.get('/club/installs', (req, res) => {
    const { club } = requireClubRole(db, req, 'manager');
    res.setHeader('Cache-Control', 'no-store');
    res.json({ installs: links.installs(club.id).map(({ installId, ...i }) => i) });
  });

  router.delete('/club/installs/:id', (req, res) => {
    const { club, auth } = requireClubRole(db, req, 'admin');
    const id = parseBody(IdParamSchema, req.params.id);
    const gone = db.transaction(() => {
      const removed = links.removeInstall(club.id, { id });
      if (removed) {
        audit.add({
          clubId: club.id,
          userId: auth.user.id,
          action: 'install.removed',
          detail: { name: removed.name },
          ip: req.ip,
        });
      }
      return removed;
    });
    if (!gone) throw new HttpError('not_found', 'No such computer');
    res.status(204).end();
  });

  return router;
}
