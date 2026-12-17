// SPDX-License-Identifier: AGPL-3.0-only
import { createHash, randomBytes } from 'node:crypto';
import { statfsSync, statSync } from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import * as v from 'valibot';
import { mustBePlatform } from '../auth/clubAccess.js';
import { mustAuth, requireSiteAdmin } from '../auth/middleware.js';
import { sessionStore } from '../auth/sessions.js';
import { giveOldBackups } from '../backups/oldBackups.js';
import { approvalsRepo } from '../db/repos/approvals.js';
import { AUDIT_GROUPS, auditRepo } from '../db/repos/audit.js';
import { clubFiles, forgetClaimedOldBackups, mergeClubs } from '../db/repos/clubMerge.js';
import { clubsRepo } from '../db/repos/clubs.js';
import { fileRemovalsRepo } from '../db/repos/fileRemovals.js';
import { membershipsRepo } from '../db/repos/memberships.js';
import { nightlyRunsRepo } from '../db/repos/nightlyRuns.js';
import { oldBackupsRepo } from '../db/repos/oldBackups.js';
import { siteOverviewRepo } from '../db/repos/siteOverview.js';
import { usersRepo } from '../db/repos/users.js';
import { notify } from '../mail/notify.js';
import * as templates from '../mail/templates.js';
import { removePendingFiles } from '../storage/removals.js';
import { HttpError } from './errors.js';
import { TokenSchema } from './schemas/auth.js';
import { DecisionSchema, IdParamSchema, SlugSchema } from './schemas/clubs.js';
import { parseBody } from './validate.js';

const AssignOldBackupsSchema = v.object({
  oldClubId: v.pipe(v.string(), v.maxLength(100)),
  slug: SlugSchema,
});

const ClubStatusSchema = v.object({
  status: v.picklist(['active', 'suspended'], 'Choose active or suspended'),
});

/** Merging and deleting ask for the club's address again, so a slip of the mouse can't. */
const MergeSchema = v.object({ into: SlugSchema, confirm: SlugSchema });
const DeleteClubSchema = v.object({ confirm: SlugSchema });

const UserChangeSchema = v.pipe(
  v.object({
    disabled: v.optional(v.boolean('Use true or false')),
    siteAdmin: v.optional(v.boolean('Use true or false')),
  }),
  v.check((b) => b.disabled !== undefined || b.siteAdmin !== undefined, 'Nothing to change'),
);

const DaySchema = v.pipe(
  v.string(),
  v.regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date like 2027-04-11'),
  // Date.parse rolls 2027-02-31 over into March, so the day must come back as it was written.
  v.check((d) => {
    const ms = Date.parse(`${d}T00:00:00Z`);
    return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === d;
  }, 'Use a real date'),
  v.transform((d) => Date.parse(`${d}T00:00:00Z`)),
);
const AuditQuerySchema = v.object({
  before: v.optional(v.pipe(v.string(), v.regex(/^[1-9][0-9]{0,15}$/), v.transform(Number))),
  // Filters (L27). Dates are whole days in UTC; `to` is included.
  club: v.optional(SlugSchema),
  account: v.optional(v.pipe(v.string(), v.regex(/^[1-9][0-9]{0,15}$/), v.transform(Number))),
  group: v.optional(v.picklist(/** @type {[string, ...string[]]} */ (Object.keys(AUDIT_GROUPS)))),
  from: v.optional(DaySchema),
  to: v.optional(DaySchema),
});

const AnnouncementSchema = v.object({
  subject: v.pipe(
    v.string('Write a subject'),
    v.trim(),
    v.minLength(1, 'Write a subject'),
    v.maxLength(150, 'Use at most 150 characters'),
  ),
  text: v.pipe(
    v.string('Write the message'),
    v.trim(),
    v.minLength(1, 'Write the message'),
    v.maxLength(20000, 'Use at most 20,000 characters'),
  ),
});

const UnsubscribeSchema = v.object({ token: TokenSchema });

/**
 * @typedef {object} ServerInfo
 * @property {string} version
 * @property {number} startedAt Epoch ms.
 * @property {() => number} clock
 * @property {() => import('./health.js').DbInfo | null} getDbInfo
 * @property {'log' | 'memory' | 'ses'} mailTransport
 * @property {'disk' | 's3'} storageKind The nightly copy runs only with `s3`.
 * @property {boolean} photosOn
 */

/** @param {string} file @returns {number | null} */
function fileBytes(file) {
  try {
    return statSync(file).size;
  } catch {
    return null;
  }
}

/** @param {string} dir @returns {number | null} Bytes free to this process. */
function freeBytes(dir) {
  try {
    const s = statfsSync(dir);
    return Number(s.bavail) * Number(s.bsize);
  } catch {
    return null;
  }
}

/**
 * Site admin (NR-02, L9): the approval queue, every club (suspend, reactivate, merge, delete),
 * every account (disable, site admin), the whole history, unclaimed old backups, and news to
 * every club's Admins with a link to stop it. All on the platform host, for site admins only,
 * except the unsubscribe link.
 *
 * @param {object} deps
 * @param {import('../db/sqlite.js').Db} deps.db
 * @param {import('../mail/mailer.js').Mailer} deps.mailer
 * @param {import('./clubs.js').Urls} deps.urls
 * @param {import('../clubs/directory.js').ClubDirectory} deps.directory
 * @param {import('../storage/storage.js').Storage | null} [deps.storage] To remove a deleted
 *   club's files.
 * @param {import('../storage/storage.js').Storage | null} [deps.photoFiles] The photo storage
 *   (L18), for a deleted club's photo files.
 * @param {import('../log.js').Logger} deps.log
 * @param {import('../realtime/hub.js').Hub} deps.hub
 * @param {ServerInfo} [deps.server] What the Overview's status shows (L23).
 * @returns {import('express').Router}
 */
export function siteAdminRouter({
  db,
  mailer,
  urls,
  directory,
  storage = null,
  photoFiles = null,
  log,
  hub,
  server = {
    version: '',
    startedAt: Date.now(),
    clock: Date.now,
    getDbInfo: () => null,
    mailTransport: 'log',
    storageKind: 'disk',
    photosOn: false,
  },
}) {
  const router = Router();
  const approvals = approvalsRepo(db);
  const clubs = clubsRepo(db);
  const users = usersRepo(db);
  const audit = auditRepo(db);

  router.get('/admin/approvals', requireSiteAdmin, (req, res) => {
    mustBePlatform(req);
    res.setHeader('Cache-Control', 'no-store');
    res.json({ approvals: approvals.listOpen() });
  });

  // Approving puts the club live; rejecting deletes it and frees its address.
  router.post('/admin/approvals/:id', requireSiteAdmin, async (req, res) => {
    mustBePlatform(req);
    const auth = mustAuth(req);
    const id = parseBody(IdParamSchema, req.params.id);
    const { decision } = parseBody(DecisionSchema, req.body);
    const { club, creator } = db.transaction(() => {
      const approval = approvals.getById(id);
      if (!approval) throw new HttpError('not_found', 'No such approval');
      if (!approvals.decide(id, decision, auth.user.id)) {
        throw new HttpError('conflict', 'That club was already decided');
      }
      const club = /** @type {import('../db/repos/clubs.js').Club} */ (
        clubs.getById(approval.clubId)
      );
      const creator = club.createdBy == null ? null : users.getById(club.createdBy);
      const detail = { name: club.name, slug: club.slug, reason: approval.reason };
      if (decision === 'approved') {
        clubs.setStatus(club.id, 'active');
        audit.add({
          clubId: club.id,
          userId: auth.user.id,
          action: 'club.approved',
          detail,
          ip: req.ip,
        });
      } else {
        clubs.remove(club.id);
        audit.add({
          clubId: null,
          userId: auth.user.id,
          action: 'club.rejected',
          detail,
          ip: req.ip,
        });
      }
      return { club, creator };
    });
    directory.refresh();
    log.info(`Club ${decision}`, { slug: club.slug });
    if (creator) {
      await notify(
        { mailer, log },
        [creator.email],
        decision === 'approved'
          ? templates.clubApproved({
              name: creator.name,
              clubName: club.name,
              link: urls.club(club.slug, '/admin'),
            })
          : templates.clubRejected({ name: creator.name, clubName: club.name }),
      );
    }
    res.json({ ok: true });
  });

  // RM 2.3 backups from the old site that no club has claimed (L7, NR-12), one group per old
  // club. Only counts and names: the files stay closed until a club has them.
  router.get('/admin/old-backups', requireSiteAdmin, (req, res) => {
    mustBePlatform(req);
    res.setHeader('Cache-Control', 'no-store');
    res.json({ groups: oldBackupsRepo(db).unclaimedGroups() });
  });

  // For a club that lost its old key, or zips with none inside: the site admin, having checked
  // who the club is, gives one old club's backups to a club. Its RM 2.3 key is left as it is.
  router.post('/admin/old-backups/assign', requireSiteAdmin, (req, res) => {
    mustBePlatform(req);
    const auth = mustAuth(req);
    const { oldClubId, slug } = parseBody(AssignOldBackupsSchema, req.body);
    const added = db.transaction(() => {
      const club = clubs.getBySlug(slug);
      if (!club) throw new HttpError('not_found', 'No club has that address');
      const rows = oldBackupsRepo(db).unclaimedByOldClub(oldClubId);
      if (!rows.length) throw new HttpError('not_found', 'No unclaimed backups from that old club');
      const n = giveOldBackups(db, rows, club.id);
      audit.add({
        clubId: club.id,
        userId: auth.user.id,
        action: 'backup.assigned',
        detail: { oldClubId, count: n },
        ip: req.ip,
      });
      return n;
    });
    res.json({ added });
  });

  /** Every club for the site admin, with a link to its admin page. */
  const siteClubs = () =>
    clubs.listForSiteAdmin().map((c) => ({ ...c, adminUrl: urls.club(c.slug, '/admin') }));

  /** @param {string} slug */
  function clubBySlug(slug) {
    const club = clubs.getBySlug(slug);
    if (!club) throw new HttpError('not_found', 'No club has that address');
    return club;
  }

  /** Remove the files queued for removal; any storage won't remove are tried again later. */
  const removeFiles = () => removePendingFiles({ db, storage, photoFiles, log });

  /** @param {number} clubId @param {string} clubName @param {string} what */
  async function tellAdmins(clubId, clubName, what) {
    const to = membershipsRepo(db)
      .admins(clubId)
      .map((a) => a.email);
    await notify({ mailer, log }, to, templates.clubStatusChanged({ clubName, what }));
  }

  // The Overview (L23): what needs a site admin, how big the site is, and the server's state.
  // It reads files on disk for its sizes, so it is limited per address like the claim routes
  // (express-rate-limit, which CodeQL recognises): far more than a person reloading needs.
  const overviewLimit = rateLimit({
    windowMs: 60 * 1000,
    limit: 60,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, _res, next) =>
      next(new HttpError('validation', 'Too many requests. Wait a minute.', { status: 429 })),
  });
  router.get('/admin/overview', overviewLimit, requireSiteAdmin, (req, res) => {
    mustBePlatform(req);
    res.setHeader('Cache-Control', 'no-store');
    const dbInfo = server.getDbInfo();
    const runs = nightlyRunsRepo(db);
    res.json({
      ...siteOverviewRepo(db).get(),
      server: {
        version: server.version,
        node: process.version,
        uptimeSec: Math.floor((server.clock() - server.startedAt) / 1000),
        schemaVersion: dbInfo?.schemaVersion ?? null,
        dbBytes: dbInfo ? fileBytes(dbInfo.path) : null,
        walBytes: dbInfo ? (fileBytes(`${dbInfo.path}-wal`) ?? 0) : null,
        diskFreeBytes: dbInfo ? freeBytes(path.dirname(dbInfo.path)) : null,
        mail: server.mailTransport,
        storage: server.storageKind,
        photos: server.photosOn,
        nightly: server.storageKind === 's3',
        lastNightly: runs.last(),
        lastCopy: runs.lastCopy(),
      },
    });
  });

  // Every club, with its status, last RM version (Q-07) and counts (AD-01, AD-02, AD-11).
  router.get('/admin/clubs', requireSiteAdmin, (req, res) => {
    mustBePlatform(req);
    res.setHeader('Cache-Control', 'no-store');
    res.json({ clubs: siteClubs() });
  });

  // Suspend or reactivate (AD-04). A suspended club's pages are gone and RM's keys refused;
  // nothing is deleted.
  router.patch('/admin/clubs/:slug', requireSiteAdmin, async (req, res) => {
    mustBePlatform(req);
    const auth = mustAuth(req);
    const slug = parseBody(SlugSchema, req.params.slug);
    const { status } = parseBody(ClubStatusSchema, req.body);
    const club = db.transaction(() => {
      const club = clubBySlug(slug);
      if (club.status === 'pending') {
        throw new HttpError('conflict', 'That club is waiting for approval; decide it there');
      }
      if (club.status === status) return null;
      clubs.setStatus(club.id, status);
      audit.add({
        clubId: club.id,
        userId: auth.user.id,
        action: status === 'suspended' ? 'club.suspended' : 'club.reactivated',
        detail: { name: club.name, slug: club.slug },
        ip: req.ip,
      });
      return club;
    });
    if (club) {
      directory.refresh();
      if (status === 'suspended') hub.clubGone(club.id);
      log.info(`Club ${status}`, { slug });
      await tellAdmins(
        club.id,
        club.name,
        status === 'suspended'
          ? `${club.name} was suspended on RM Live: its pages are offline and RM can't send to it`
          : `${club.name} is back on RM Live`,
      );
    }
    res.json({ club: siteClubs().find((c) => c.slug === slug) });
  });

  // Fold a club registered twice into the other (L9). The club kept wins any duplicate.
  router.post('/admin/clubs/:slug/merge', requireSiteAdmin, async (req, res) => {
    mustBePlatform(req);
    const auth = mustAuth(req);
    const slug = parseBody(SlugSchema, req.params.slug);
    const { into, confirm } = parseBody(MergeSchema, req.body);
    if (confirm !== slug) {
      throw new HttpError('validation', 'Type the address of the club being merged away', {
        fields: { confirm: 'Type the address of the club being merged away' },
      });
    }
    if (into === slug) {
      throw new HttpError('validation', 'Choose another club', {
        fields: { into: 'Choose another club' },
      });
    }
    const { from, kept, result } = db.transaction(() => {
      const from = clubBySlug(slug);
      const kept = clubBySlug(into);
      const result = mergeClubs(db, from.id, kept.id);
      audit.add({
        clubId: kept.id,
        userId: auth.user.id,
        action: 'club.merged',
        detail: {
          name: from.name,
          slug: from.slug,
          people: result.people,
          events: result.events,
          reports: result.reports,
          backups: result.backups,
          dropped: result.dropped,
        },
        ip: req.ip,
      });
      fileRemovalsRepo(db).add(result.dropFiles);
      return { from, kept, result };
    });
    directory.refresh();
    hub.clubGone(from.id);
    await removeFiles();
    log.info('Clubs merged', { from: from.slug, into: kept.slug });
    await tellAdmins(
      kept.id,
      kept.name,
      `${from.name} (${from.slug}) was merged into ${kept.name} on RM Live. Its people, events, posted results, backups and photos are now ${kept.name}'s; if RM used ${from.name}'s key, check the key in the club's admin page`,
    );
    const { dropFiles, ...counts } = result;
    res.json(counts);
  });

  // Delete a suspended club and everything it has (AD-17), files included.
  router.delete('/admin/clubs/:slug', requireSiteAdmin, async (req, res) => {
    mustBePlatform(req);
    const auth = mustAuth(req);
    const slug = parseBody(SlugSchema, req.params.slug);
    const { confirm } = parseBody(DeleteClubSchema, req.body ?? {});
    if (confirm !== slug) {
      throw new HttpError('validation', 'Type the club’s address to delete it', {
        fields: { confirm: 'Type the club’s address to delete it' },
      });
    }
    const gone = db.transaction(() => {
      const club = clubBySlug(slug);
      // An unclaimed club from the old site (L25) has never been used here: no need to suspend
      // it first.
      if (club.status !== 'suspended' && !club.unclaimed) {
        throw new HttpError('conflict', 'Suspend the club before deleting it');
      }
      fileRemovalsRepo(db).add(clubFiles(db, club.id));
      forgetClaimedOldBackups(db, club.id);
      clubs.remove(club.id);
      audit.add({
        clubId: null,
        userId: auth.user.id,
        action: 'club.deleted',
        detail: { name: club.name, slug: club.slug },
        ip: req.ip,
      });
      return club;
    });
    directory.refresh();
    hub.clubGone(gone.id);
    await removeFiles();
    log.info('Club deleted', { slug });
    res.status(204).end();
  });

  // Every account with the clubs each helps run (AD-13).
  router.get('/admin/users', requireSiteAdmin, (req, res) => {
    mustBePlatform(req);
    res.setHeader('Cache-Control', 'no-store');
    res.json({ users: users.listAll() });
  });

  // Disable or enable an account, or make it a site admin (AD-14). Not your own.
  router.patch('/admin/users/:id', requireSiteAdmin, (req, res) => {
    mustBePlatform(req);
    const auth = mustAuth(req);
    const id = parseBody(IdParamSchema, req.params.id);
    const change = parseBody(UserChangeSchema, req.body);
    if (id === auth.user.id) {
      throw new HttpError('forbidden', 'Ask another site admin to change your own account');
    }
    const user = db.transaction(() => {
      const user = users.getById(id);
      if (!user) throw new HttpError('not_found', 'No such account');
      // The account's id too (L24), so its history follows it across email changes and deletion.
      const detail = { userId: id, name: user.name, email: user.email };
      if (change.disabled !== undefined && change.disabled !== user.disabled) {
        users.setDisabled(id, change.disabled);
        if (change.disabled) sessionStore(db).destroyForUser(id);
        audit.add({
          clubId: null,
          userId: auth.user.id,
          action: change.disabled ? 'user.disabled' : 'user.enabled',
          detail,
          ip: req.ip,
        });
      }
      if (change.siteAdmin !== undefined && change.siteAdmin !== user.isSiteAdmin) {
        // A site admin always has a confirmed address and a password chosen on this site
        // (L17): an old-site account is confirmed only once it's taken back with a reset link.
        if (change.siteAdmin && user.emailVerifiedAt == null) {
          throw new HttpError(
            'conflict',
            'Only an account that has confirmed its email can be a site admin',
          );
        }
        if (change.siteAdmin && (change.disabled ?? user.disabled)) {
          throw new HttpError('conflict', 'Enable the account before making it a site admin');
        }
        users.setSiteAdmin(id, change.siteAdmin);
        audit.add({
          clubId: null,
          userId: auth.user.id,
          action: change.siteAdmin ? 'user.site_admin' : 'user.not_site_admin',
          detail,
          ip: req.ip,
        });
      }
      return /** @type {import('../db/repos/users.js').User} */ (users.getById(id));
    });
    res.json({ user });
  });

  // The whole history, every club's and the site's, newest first, 100 at a time.
  router.get('/admin/audit', requireSiteAdmin, (req, res) => {
    mustBePlatform(req);
    const q = parseBody(AuditQuerySchema, req.query);
    // An unknown club matches nothing rather than everything.
    const clubId = q.club === undefined ? undefined : (clubs.getBySlug(q.club)?.id ?? -1);
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      entries: audit.listAll({
        before: q.before,
        clubId,
        userId: q.account,
        group: /** @type {import('../db/repos/audit.js').AuditGroup | undefined} */ (q.group),
        from: q.from,
        to: q.to === undefined ? undefined : q.to + 24 * 60 * 60 * 1000,
      }),
    });
  });

  // News to every active club's Admins (AD-16, Q-12), each with their own unsubscribe link.
  router.post('/admin/announcements', requireSiteAdmin, async (req, res) => {
    mustBePlatform(req);
    const auth = mustAuth(req);
    const { subject, text } = parseBody(AnnouncementSchema, req.body);
    const to = users.announcementRecipients();
    let sent = 0;
    for (const person of to) {
      const token = randomBytes(32).toString('base64url');
      users.setUnsubscribeHash(person.id, hashToken(token));
      const mail = templates.announcement({
        name: person.name,
        subject,
        text,
        unsubscribe: urls.platform(`/unsubscribe#${token}`),
      });
      try {
        await mailer.send({ to: person.email, ...mail });
        sent += 1;
      } catch (err) {
        log.warn('Announcement not sent', { err });
      }
    }
    audit.add({
      clubId: null,
      userId: auth.user.id,
      action: 'site.announcement',
      detail: { subject, recipients: to.length, sent },
      ip: req.ip,
    });
    res.json({ recipients: to.length, sent });
  });

  // The link in an announcement. No login: the token is the proof.
  router.post('/unsubscribe', (req, res) => {
    mustBePlatform(req);
    const { token } = parseBody(UnsubscribeSchema, req.body);
    if (!users.unsubscribe(hashToken(token))) {
      throw new HttpError('not_found', 'That link is not known; it may be from an older email');
    }
    res.json({ ok: true });
  });

  return router;
}

/** @param {string} token */
function hashToken(token) {
  return createHash('sha256').update(token).digest('base64url');
}
