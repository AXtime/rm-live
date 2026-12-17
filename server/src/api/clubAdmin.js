// SPDX-License-Identifier: AGPL-3.0-only
import express from 'express';
import * as v from 'valibot';
import { requireClubRole } from '../auth/clubAccess.js';
import { changeClubAddress } from '../clubs/address.js';
import { recordClubChange } from '../clubs/changes.js';
import { matchClub, nameKey, shortNameKey, websiteHost } from '../clubs/match.js';
import { auditRepo } from '../db/repos/audit.js';
import { clubsRepo } from '../db/repos/clubs.js';
import { eventsRepo } from '../db/repos/events.js';
import { reportsRepo } from '../db/repos/reports.js';
import { HttpError } from './errors.js';
import { RegisterClubSchema, SlugSchema } from './schemas/clubs.js';
import { parseBody } from './validate.js';

// The club admin page (L8, CA-04, SY-11, NR-03): the club's details, its events (hide, ask RM
// for a resync, delete) and its posted reports. People, keys, backups and the history are in
// club.js and backups.js. The club is always the host's (req.tenant).

const DetailsSchema = v.object({
  name: RegisterClubSchema.entries.name,
  shortName: RegisterClubSchema.entries.shortName,
  website: RegisterClubSchema.entries.website,
  nationalBody: RegisterClubSchema.entries.nationalBody,
  timeZone: RegisterClubSchema.entries.timeZone,
});

const AddressSchema = v.object({ slug: SlugSchema });

const PathIdSchema = v.pipe(
  v.string(),
  v.maxLength(80),
  v.regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'not an event address'),
);
const HiddenSchema = v.object({ hidden: v.boolean('Say whether the event is hidden') });
const ReportIdSchema = v.pipe(v.string(), v.regex(/^[A-Za-z0-9_-]{6,20}$/, 'not a report id'));

/** What the details form shows and changes. @param {import('../db/repos/clubs.js').Club} c */
const details = (c) => ({
  slug: c.slug,
  name: c.name,
  shortName: c.shortName,
  website: c.website,
  nationalBody: c.nationalBody,
  timeZone: c.timeZone,
});

/**
 * @param {object} deps
 * @param {import('../db/sqlite.js').Db} deps.db
 * @param {import('../storage/storage.js').Storage} [deps.storage]
 * @param {import('../realtime/hub.js').Hub} deps.hub
 * @param {import('../mail/mailer.js').Mailer} deps.mailer
 * @param {import('./clubs.js').Urls} deps.urls
 * @param {import('../clubs/directory.js').ClubDirectory} deps.directory
 * @param {import('../log.js').Logger} deps.log
 * @returns {import('express').Router}
 */
export function clubAdminRouter({ db, storage, hub, mailer, urls, directory, log }) {
  const router = express.Router();
  const clubs = clubsRepo(db);
  const events = eventsRepo(db);
  const reports = reportsRepo(db);
  const audit = auditRepo(db);
  const tell = { db, mailer, urls, log };

  // --- Details ---

  router.get('/club/details', (req, res) => {
    const { club } = requireClubRole(db, req, 'manager');
    res.setHeader('Cache-Control', 'no-store');
    res.json({ club: details(/** @type {any} */ (clubs.getById(club.id))) });
  });

  // Changing the name, short name or website is checked against other clubs like a new one, so
  // a club can't be renamed into looking like another (NR-03).
  router.patch('/club/details', async (req, res) => {
    const { club, auth } = requireClubRole(db, req, 'admin');
    const body = parseBody(DetailsSchema, req.body);
    const { before, after, changed } = db.transaction(() => {
      const before = /** @type {import('../db/repos/clubs.js').Club} */ (clubs.getById(club.id));
      const changed = /** @type {(keyof typeof body)[]} */ (Object.keys(body)).filter(
        (k) => (body[k] ?? null) !== (before[k] ?? null),
      );
      if (changed.some((k) => k === 'name' || k === 'shortName' || k === 'website')) {
        const others = clubs.listForMatching().filter((c) => c.id !== club.id);
        // Only what changed is checked: an unchanged name or the fixed address never blocks an
        // edit (blank values match nothing).
        const match = matchClub(
          {
            name: changed.includes('name') ? body.name : '',
            shortName: changed.includes('shortName') ? body.shortName : '',
            website: changed.includes('website') ? body.website : null,
            slug: '',
          },
          others,
        );
        // A site admin may give a club a name that needs approval: they are the approval.
        if (match.kind !== 'none' && !(match.club === null && auth.user.isSiteAdmin)) {
          const message = match.club
            ? `That looks too much like ${match.club.name} (${match.reason}). Ask the site admin if this club really should have it.`
            : 'Names like this one need the site admin’s approval. Please ask them to change it.';
          const field =
            match.reason === 'same website'
              ? 'website'
              : match.reason === 'same short name'
                ? 'shortName'
                : 'name';
          throw new HttpError('conflict', message, { fields: { [field]: message } });
        }
      }
      if (changed.length) {
        clubs.updateDetails(club.id, {
          name: body.name,
          shortName: body.shortName,
          website: body.website ?? null,
          nationalBody: body.nationalBody ?? null,
          timeZone: body.timeZone,
          nameKey: nameKey(body.name),
          shortNameKey: shortNameKey(body.shortName),
          websiteHost: websiteHost(body.website),
        });
      }
      return {
        before,
        after: /** @type {import('../db/repos/clubs.js').Club} */ (clubs.getById(club.id)),
        changed,
      };
    });
    if (changed.length) {
      directory.refresh();
      const from = Object.fromEntries(changed.map((k) => [k, before[k]]));
      const to = Object.fromEntries(changed.map((k) => [k, after[k]]));
      await recordClubChange(tell, {
        club: { ...club, name: after.name },
        actor: auth.user,
        action: 'club.details_changed',
        detail: { from, to },
        summary: `The club's details changed: ${changed
          .map((k) => `${LABELS[k]} "${before[k] ?? ''}" → "${after[k] ?? ''}"`)
          .join('; ')}`,
        ip: req.ip,
      });
    }
    res.json({ club: details(after) });
  });

  // A new web address (L25, Chris 2026-12-15: a club's Admins may move it). The old one keeps
  // redirecting; the page then opens on the new address, where the Admin signs in again.
  router.put('/club/address', async (req, res) => {
    const { club, auth, asSiteAdmin } = requireClubRole(db, req, 'admin');
    const { slug } = parseBody(AddressSchema, req.body);
    const after = await changeClubAddress(
      { db, mailer, urls, log, directory },
      {
        clubId: club.id,
        slug,
        actor: auth.user,
        ip: req.ip ?? null,
        bySiteAdmin: Boolean(asSiteAdmin),
      },
    );
    res.json({ club: details(after), url: urls.club(after.slug, '/admin') });
  });

  // --- Events ---

  router.get('/club/events', (req, res) => {
    const { club } = requireClubRole(db, req, 'manager');
    res.setHeader('Cache-Control', 'no-store');
    res.json({ events: events.listForAdmin(club.id) });
  });

  /** The host club's event, hidden or not. */
  function clubEvent(/** @type {number} */ clubId, /** @type {unknown} */ param) {
    const event = events.byPath(clubId, parseBody(PathIdSchema, param));
    if (!event) throw new HttpError('not_found', 'No such event');
    return event;
  }

  /** Tell anyone watching the event that it is gone from the public pages. */
  function tellViewersGone(/** @type {import('../db/repos/events.js').EventRecord} */ event) {
    const seq = events.bumpSeq(event.id);
    return () =>
      hub.publish(event.id, {
        pathId: event.pathId,
        seq,
        full: false,
        removed: true,
        event: null,
        rows: [],
      });
  }

  // Hiding takes an event off the public pages without touching its results; RM keeps updating it.
  router.patch('/club/events/:pathId', (req, res) => {
    const { club, auth } = requireClubRole(db, req, 'manager');
    const { hidden } = parseBody(HiddenSchema, req.body);
    const publish = db.transaction(() => {
      const event = clubEvent(club.id, req.params.pathId);
      if (event.hidden === hidden) return null;
      events.setHidden(event.id, hidden);
      audit.add({
        clubId: club.id,
        userId: auth.user.id,
        action: hidden ? 'event.hidden' : 'event.shown',
        detail: { name: event.name, date: event.date },
        ip: req.ip,
      });
      return hidden ? tellViewersGone(event) : null;
    });
    publish?.();
    res.json({ ok: true });
  });

  // RM sends the event whole the next time it sends anything for it (SY-11's "resync").
  router.post('/club/events/:pathId/resync', (req, res) => {
    const { club, auth } = requireClubRole(db, req, 'manager');
    db.transaction(() => {
      const event = clubEvent(club.id, req.params.pathId);
      events.setResync(event.id, true);
      audit.add({
        clubId: club.id,
        userId: auth.user.id,
        action: 'event.resync',
        detail: { name: event.name, date: event.date },
        ip: req.ip,
      });
    });
    res.json({ ok: true });
  });

  // Deleting removes the results from RM Live. If RM still has the event published, its next
  // send brings it back whole; hide it to keep it off the pages.
  router.delete('/club/events/:pathId', async (req, res) => {
    const { club, auth } = requireClubRole(db, req, 'admin');
    const { event, publish } = db.transaction(() => {
      const event = clubEvent(club.id, req.params.pathId);
      const publish = tellViewersGone(event);
      events.remove(event.id);
      audit.add({
        clubId: club.id,
        userId: auth.user.id,
        action: 'event.deleted',
        detail: { name: event.name, date: event.date },
        ip: req.ip,
      });
      return { event, publish };
    });
    publish();
    await recordClubChange(tell, {
      club,
      actor: auth.user,
      action: 'event.deleted',
      summary: `The event ${event.name || event.pathId} (${event.date}) and its results were deleted`,
      audited: true,
    });
    res.status(204).end();
  });

  // --- Posted reports ---

  router.get('/club/reports', (req, res) => {
    const { club } = requireClubRole(db, req, 'manager');
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      reports: reports.listForClub(club.id, 1000).map((r) => ({
        id: r.id,
        name: r.name,
        season: r.season,
        eventNumber: r.eventNumber,
        eventDate: r.eventDate,
        size: r.size,
        updatedAt: r.updatedAt,
      })),
    });
  });

  router.delete('/club/reports/:id', async (req, res) => {
    const { club, auth } = requireClubRole(db, req, 'manager');
    if (!storage) throw new HttpError('internal', 'Reports are not set up on this server');
    const report = reports.get(club.id, parseBody(ReportIdSchema, req.params.id));
    if (!report) throw new HttpError('not_found', 'No such report');
    await storage.remove(report.storageKey);
    // RM posted the event again while the file was being removed: keep the new one.
    if (!reports.removeIfFile(club.id, report.id, report.storageKey)) {
      throw new HttpError('conflict', 'The report was posted again just now. Try again.');
    }
    audit.add({
      clubId: club.id,
      userId: auth.user.id,
      action: 'report.deleted',
      detail: { name: report.name, eventDate: report.eventDate },
      ip: req.ip,
    });
    res.status(204).end();
  });

  return router;
}

const LABELS = {
  name: 'name',
  shortName: 'short name',
  website: 'website',
  nationalBody: 'sanctioning body',
  timeZone: 'time zone',
};
