// SPDX-License-Identifier: AGPL-3.0-only
import express from 'express';
import * as v from 'valibot';
import { requireClubRole, tenantClub } from '../auth/clubAccess.js';
import { recordClubChange } from '../clubs/changes.js';
import { auditRepo } from '../db/repos/audit.js';
import { eventsRepo } from '../db/repos/events.js';
import { fileRemovalsRepo } from '../db/repos/fileRemovals.js';
import { membershipsRepo } from '../db/repos/memberships.js';
import { photoBackupsRepo } from '../db/repos/photoBackups.js';
import { photosRepo } from '../db/repos/photos.js';
import { notify } from '../mail/notify.js';
import * as templates from '../mail/templates.js';
import { HttpError } from './errors.js';
import { PathIdSchema } from './schemas/events.js';
import { parseBody } from './validate.js';

// Photos on live after they arrive (L20): viewers report one; the club's Admins and Managers see
// every photo, hide or show one, and Admins delete one or all of an event's. A hide is kept by
// the photo's display copy, so it lasts whatever RM sends later; a delete also drops the files.
// The club is always the host's (req.tenant).

const ShaSchema = v.pipe(v.string(), v.regex(/^[0-9a-f]{64}$/, 'not a photo fingerprint'));
const RowIdSchema = v.pipe(
  v.string(),
  v.regex(/^\d{1,15}$/, 'not a photo id'),
  v.transform(Number),
);
const ReportSchema = v.object({
  reason: v.picklist(['me', 'inappropriate', 'other'], 'Choose why'),
  note: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(500, 'At most 500 characters')), ''),
});
const HiddenSchema = v.object({ hidden: v.boolean('Say whether the photo is hidden') });
const RecentSchema = v.object({
  limit: v.optional(
    v.pipe(v.string(), v.regex(/^\d{1,2}$/), v.transform(Number), v.minValue(1), v.maxValue(24)),
    '12',
  ),
});

/**
 * @param {object} deps
 * @param {import('../db/sqlite.js').Db} deps.db
 * @param {import('../realtime/hub.js').Hub} deps.hub
 * @param {import('../mail/mailer.js').Mailer} deps.mailer
 * @param {import('./clubs.js').Urls} deps.urls
 * @param {import('../log.js').Logger} deps.log
 * @param {((key: string) => string) | null} deps.photoUrl Where a photo file is served; null when
 *   this server takes no photos.
 * @param {import('../storage/storage.js').Storage | null} deps.photoFiles
 * @param {number} deps.quotaBytes
 * @param {number | null} [deps.backupQuotaBytes] The photo backup quota (L21); null when this
 *   server keeps no photo backups.
 * @param {ReturnType<typeof import('../auth/rateLimit.js').createRateLimiter>} deps.reportLimit
 *   Reports per address.
 * @returns {import('express').Router}
 */
export function photoAdminRouter({
  db,
  hub,
  mailer,
  urls,
  log,
  photoUrl,
  photoFiles,
  quotaBytes,
  backupQuotaBytes = null,
  reportLimit,
}) {
  const router = express.Router();
  const photos = photosRepo(db);
  const events = eventsRepo(db);
  const audit = auditRepo(db);
  const removals = fileRemovalsRepo(db);
  const url = (/** @type {string | null} */ key) => (key && photoUrl ? photoUrl(key) : null);

  /** Photos must be set up on this server. */
  function photosOn() {
    if (!photoUrl) throw new HttpError('not_found', 'Photos are not set up on this server');
  }

  /**
   * Count an update of each event and return a function that tells its viewers to load the
   * photos again. Call in the change's transaction.
   * @param {{ eventId: number, pathId: string }[]} list
   */
  function tellViewers(list) {
    const updates = list.map(({ eventId, pathId }) => ({
      eventId,
      pathId,
      seq: events.bumpSeq(eventId, { resultsChanged: false }),
    }));
    return () => {
      for (const { eventId, pathId, seq } of updates) {
        hub.publish(eventId, {
          pathId,
          seq,
          full: false,
          removed: false,
          event: null,
          rows: [],
          photos: true,
        });
      }
    };
  }

  /** Remove dropped files now; any that fail stay queued for the nightly retry. */
  async function removeNow(/** @type {string[]} */ keys) {
    if (!photoFiles) return;
    for (const key of keys) {
      await photoFiles.remove(key).then(
        () => removals.done(key),
        (err) => log.warn('Photo file not removed; will try again', { err, key }),
      );
    }
  }

  // --- Viewers ---

  // The newest photos of the club's events, for the club's home page.
  router.get('/photos/recent', (req, res) => {
    const club = tenantClub(req);
    const { limit } = parseBody(RecentSchema, req.query);
    const items = photoUrl
      ? photos.recent(club.id, limit).map((p) => ({
          id: p.rowId,
          pathId: p.pathId,
          eventName: p.eventName,
          thumbUrl: url(p.thumbKey),
          width: p.width,
          height: p.height,
          caption: p.caption ?? '',
        }))
      : [];
    res.set('Cache-Control', 'no-cache');
    res.json({ items });
  });

  // A viewer reports a photo. No login: limited per address, and nothing about them is kept.
  router.post('/events/:pathId/photos/:id/report', async (req, res) => {
    const club = tenantClub(req);
    photosOn();
    const pathId = parseBody(PathIdSchema, req.params.pathId);
    const rowId = parseBody(RowIdSchema, req.params.id);
    const body = parseBody(ReportSchema, req.body);
    const gate = reportLimit.hit(`photo-report|${req.ip}`);
    if (!gate.allowed) {
      res.setHeader('Retry-After', String(Math.ceil(gate.retryAfterMs / 1000)));
      throw new HttpError('validation', 'Too many reports: try again later', { status: 429 });
    }
    const outcome = db.transaction(() => {
      const event = events.getVisible(club.id, pathId);
      const photo = event ? photos.record(event.id, rowId) : null;
      // Only a photo the page shows: not hidden, both files here.
      if (!event || !photo || photos.hideState(club.id, photo.sha256).hidden) return null;
      if (!photos.blob(club.id, photo.sha256) || !photos.blob(club.id, photo.thumbSha256)) {
        return null;
      }
      const added = photos.addReport({
        clubId: club.id,
        eventId: event.id,
        rowId,
        sha256: photo.sha256,
        reason: body.reason,
        note: body.note,
      });
      return { ...added, eventName: event.name || event.pathId };
    });
    if (!outcome) throw new HttpError('not_found', 'No such photo');
    // One email while a photo has reports waiting, so a flood of reports is one email.
    if (outcome.first) {
      await notify(
        { mailer, log },
        membershipsRepo(db)
          .admins(club.id)
          .map((a) => a.email),
        templates.photoReported({
          clubName: club.name,
          eventName: outcome.eventName,
          reason: body.reason,
          note: body.note,
          link: urls.club(club.slug, '/admin#photos'),
        }),
      );
    }
    res.status(201).json({ ok: true });
  });

  // --- Club admin ---

  router.get('/club/photos', (req, res) => {
    const { club } = requireClubRole(db, req, 'manager');
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      enabled: Boolean(photoUrl),
      usage: { bytes: photos.usage(club.id), quotaBytes },
      backups:
        backupQuotaBytes === null
          ? null
          : { ...photoBackupsRepo(db).usage(club.id), quotaBytes: backupQuotaBytes },
      events: photos.adminEvents(club.id),
      reports: photos.openReports(club.id).map((r) => ({
        id: r.id,
        pathId: r.pathId,
        eventName: r.eventName,
        eventDate: r.eventDate,
        photoId: r.rowId,
        sha256: r.sha256,
        reason: r.reason,
        note: r.note,
        createdAt: r.createdAt,
        thumbUrl: url(r.thumbKey),
      })),
    });
  });

  router.get('/club/photos/events/:pathId', (req, res) => {
    const { club } = requireClubRole(db, req, 'manager');
    const event = events.byPath(club.id, parseBody(PathIdSchema, req.params.pathId));
    if (!event) throw new HttpError('not_found', 'No such event');
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      photos: photos.adminList(club.id, event.id).map((p) => ({
        id: p.rowId,
        sha256: p.sha256,
        kind: p.photoKind,
        url: url(p.displayKey),
        thumbUrl: url(p.thumbKey),
        width: p.width,
        height: p.height,
        caption: p.caption ?? '',
        credit: p.credit ?? '',
        participantIds: p.participantIds ?? [],
        hidden: p.hidden,
        reports: p.openReports,
      })),
    });
  });

  // Hide or show a photo. Hiding closes its reports.
  router.patch('/club/photos/:sha256', (req, res) => {
    const { club, auth } = requireClubRole(db, req, 'manager');
    const sha256 = parseBody(ShaSchema, req.params.sha256);
    const { hidden } = parseBody(HiddenSchema, req.body);
    const publish = db.transaction(() => {
      const where = photos.eventsWith(club.id, sha256);
      const state = photos.hideState(club.id, sha256);
      if (!where.length && !state.hidden) throw new HttpError('not_found', 'No such photo');
      if (!hidden && state.filesRemoved) {
        throw new HttpError('conflict', 'This photo was deleted, so it can’t be shown again');
      }
      if (hidden) photos.closeReports(club.id, { sha256 });
      if (state.hidden === hidden) return null;
      if (hidden) photos.hide(club.id, sha256);
      else photos.unhide(club.id, sha256);
      audit.add({
        clubId: club.id,
        userId: auth.user.id,
        action: hidden ? 'photo.hidden' : 'photo.shown',
        detail: { sha256 },
        ip: req.ip,
      });
      return tellViewers(where);
    });
    publish?.();
    res.json({ ok: true });
  });

  // Delete a photo: hidden for good and its files dropped. RM may send it again; it stays hidden.
  router.delete('/club/photos/:sha256', async (req, res) => {
    const { club, auth } = requireClubRole(db, req, 'admin');
    photosOn();
    const sha256 = parseBody(ShaSchema, req.params.sha256);
    const { keys, publish } = db.transaction(() => {
      const where = photos.eventsWith(club.id, sha256);
      const state = photos.hideState(club.id, sha256);
      if (!where.length && !state.hidden) throw new HttpError('not_found', 'No such photo');
      const keys = photos.deleteFiles(club.id, sha256);
      removals.add(keys);
      photos.closeReports(club.id, { sha256 });
      audit.add({
        clubId: club.id,
        userId: auth.user.id,
        action: 'photo.deleted',
        detail: { sha256 },
        ip: req.ip,
      });
      return { keys, publish: state.hidden ? null : tellViewers(where) };
    });
    publish?.();
    await removeNow(keys);
    res.status(204).end();
  });

  // Delete every photo of an event (RM's later sends of the same photos stay hidden).
  router.delete('/club/events/:pathId/photos', async (req, res) => {
    const { club, auth } = requireClubRole(db, req, 'admin');
    photosOn();
    const pathId = parseBody(PathIdSchema, req.params.pathId);
    const { event, keys, count, publish } = db.transaction(() => {
      const event = events.byPath(club.id, pathId);
      if (!event) throw new HttpError('not_found', 'No such event');
      const shas = photos.eventShas(event.id);
      if (!shas.length) return { event, keys: [], count: 0, publish: null };
      // A photo may show on other events too (hides are per club): tell their viewers as well.
      /** @type {Map<number, { eventId: number, pathId: string }>} */
      const where = new Map();
      /** @type {string[]} */
      const keys = [];
      for (const sha256 of shas) {
        for (const e of photos.eventsWith(club.id, sha256)) where.set(e.eventId, e);
        keys.push(...photos.deleteFiles(club.id, sha256));
        photos.closeReports(club.id, { sha256 });
      }
      removals.add(keys);
      audit.add({
        clubId: club.id,
        userId: auth.user.id,
        action: 'event.photos_deleted',
        detail: { name: event.name, date: event.date, photos: shas.length },
        ip: req.ip,
      });
      return { event, keys, count: shas.length, publish: tellViewers([...where.values()]) };
    });
    publish?.();
    await removeNow(keys);
    if (count) {
      await recordClubChange(
        { db, mailer, urls, log },
        {
          club,
          actor: auth.user,
          action: 'event.photos_deleted',
          summary: `The ${count} photos of ${event.name || event.pathId} (${event.date}) were deleted`,
          audited: true,
        },
      );
    }
    res.json({ ok: true, deleted: count });
  });

  // A report needs nothing done: the photo stays.
  router.post('/club/photo-reports/:id/dismiss', (req, res) => {
    const { club, auth } = requireClubRole(db, req, 'manager');
    const id = parseBody(RowIdSchema, req.params.id);
    db.transaction(() => {
      if (!photos.closeReports(club.id, { id })) {
        throw new HttpError('not_found', 'No such report waiting');
      }
      audit.add({
        clubId: club.id,
        userId: auth.user.id,
        action: 'photo.report_dismissed',
        detail: { report: id },
        ip: req.ip,
      });
    });
    res.json({ ok: true });
  });

  return router;
}
