// SPDX-License-Identifier: AGPL-3.0-only
import express from 'express';
import { tenantClub } from '../auth/clubAccess.js';
import { eventRowsRepo, eventsRepo } from '../db/repos/events.js';
import { photosRepo } from '../db/repos/photos.js';
import { driversNotBack, publicMultiDay } from '../results/multiDay.js';
import { HttpError } from './errors.js';
import { PathIdSchema, SeasonListQuerySchema } from './schemas/events.js';
import { parseBody } from './validate.js';

// The public read API (SY-12): a club's events and one event's results, on the club's own host.
// Only what RM sent, which is results-sheet fields only; nothing about sync state.

/**
 * @param {import('../db/repos/events.js').PublicEvent} e
 * @param {import('../db/repos/events.js').EventGlance} [glance] Entries and top time, for the
 *   club home's list.
 * @param {ReadonlyMap<string, string>} [paths] The club's visible events by live id, for the
 *   days of a multi-day event (L22).
 */
function eventSummary(
  e,
  glance = { entries: 0, topTime: null, combinedTop: null },
  paths = new Map(),
) {
  return {
    pathId: e.pathId,
    name: e.name,
    date: e.date,
    seasonName: e.seasonName,
    eventNumber: e.eventNumber,
    locationName: e.locationName,
    updatedAt: e.updatedAt,
    entries: glance.entries,
    topTime: glance.topTime,
    multiDay: publicMultiDay(e.multiDay, paths),
    combinedTop: glance.combinedTop,
  };
}

/**
 * One event as the live page loads it: the event, every participant and run, the stats and the
 * update number its pushes continue from.
 * @param {import('../db/sqlite.js').Db} db
 * @param {number} clubId
 * @param {string} pathId
 */
export function eventSnapshot(db, clubId, pathId) {
  const event = eventsRepo(db).getVisible(clubId, pathId);
  if (!event) return null;
  /** @type {Record<string, unknown>[]} */
  const participants = [];
  /** @type {Record<string, unknown>[]} */
  const runs = [];
  /** @type {Record<string, unknown> | null} */
  let stats = null;
  for (const row of eventRowsRepo(db).list(event.id)) {
    if (row.kind === 'participant') participants.push({ id: row.rowId, ...row.data });
    else if (row.kind === 'run') runs.push({ id: row.rowId, ...row.data });
    else stats = row.data;
  }
  const { id: _id, seq, multiDay, ...fields } = event;
  const days = multiDay
    ? eventsRepo(db).visibleByLiveIds(
        clubId,
        multiDay.days.flatMap((d) => (d.liveId ? [d.liveId] : [])),
      )
    : new Map();
  return {
    event: { ...fields, multiDay: publicMultiDay(multiDay, days) },
    seq,
    participants,
    runs,
    stats,
    notBack: multiDay ? notBackOf(db, multiDay, days, event.id, participants) : [],
  };
}

/**
 * L22: on day 2 or later, the earlier days' drivers who didn't come back, for the combined board.
 * @param {import('../db/sqlite.js').Db} db
 * @param {import('../db/repos/events.js').MultiDay} multiDay
 * @param {Map<string, { id: number, pathId: string }>} days Visible days by live id.
 * @param {number} eventId This day.
 * @param {Record<string, unknown>[]} today This day's entries.
 */
function notBackOf(db, multiDay, days, eventId, today) {
  const k = multiDay.dayNumber;
  if (k < 2 || k > multiDay.days.length) return [];
  const rows = eventRowsRepo(db);
  /** @type {(import('../results/multiDay.js').DayEntry[] | null)[]} */
  const entries = multiDay.days.slice(0, k).map((d, i) => {
    if (i === k - 1) return /** @type {any[]} */ (today);
    const day = d.liveId ? days.get(d.liveId) : undefined;
    if (!day || day.id === eventId) return null;
    return rows
      .list(day.id)
      .filter((r) => r.kind === 'participant')
      .map((r) => ({ id: r.rowId, ...r.data }));
  });
  return driversNotBack(entries).map((e) => {
    const day = multiDay.days[e.dayNumber - 1];
    return { ...e, pathId: (day.liveId && days.get(day.liveId)?.pathId) || null };
  });
}

/**
 * @param {object} deps
 * @param {import('../db/sqlite.js').Db} deps.db
 * @param {((key: string) => string) | null} [deps.photoUrl] Where a photo file is served; null
 *   when this server takes no photos.
 * @returns {import('express').Router}
 */
export function eventsRouter({ db, photoUrl = null }) {
  const router = express.Router();

  router.get('/events', (req, res) => {
    const club = tenantClub(req);
    const { season, limit } = parseBody(SeasonListQuerySchema, req.query);
    res.set('Cache-Control', 'no-cache');
    const repo = eventsRepo(db);
    const events =
      season === undefined
        ? repo.listVisible(club.id, Number(limit ?? 50))
        : repo.listVisibleInSeason(club.id, season, Number(limit ?? 200));
    const glances = eventRowsRepo(db).glances(events.map((e) => e.id));
    const paths = events.some((e) => e.multiDay) ? repo.visiblePathsByLiveId(club.id) : new Map();
    res.json({ events: events.map((e) => eventSummary(e, glances.get(e.id), paths)) });
  });

  // The seasons of the club's events with how many each has, latest first: the club home's
  // season switch reaches every season, however many events the club has (old-site imports have
  // hundreds). Before `/events/:pathId`; no event has this address (they start with a date).
  router.get('/events/seasons', (req, res) => {
    const club = tenantClub(req);
    res.set('Cache-Control', 'no-cache');
    res.json({ seasons: eventsRepo(db).visibleSeasons(club.id) });
  });

  // An event's photos (L19): what RM sent and the club didn't hide, with both files here. Only
  // what a results sheet could show: the cars by RM entry id, caption and credit.
  router.get('/events/:pathId/photos', (req, res) => {
    const club = tenantClub(req);
    const pathId = parseBody(PathIdSchema, req.params.pathId);
    const event = eventsRepo(db).getVisible(club.id, pathId);
    if (!event) throw new HttpError('not_found', 'No such event');
    const items = photoUrl
      ? photosRepo(db)
          .shown(club.id, event.id)
          .map((p) => ({
            id: p.rowId,
            kind: p.photoKind,
            url: photoUrl(p.displayKey),
            thumbUrl: photoUrl(p.thumbKey),
            width: p.width,
            height: p.height,
            caption: p.caption ?? '',
            credit: p.credit ?? '',
            takenAt: p.takenAt ?? null,
            participantIds: p.participantIds ?? [],
          }))
      : [];
    res.set('Cache-Control', 'no-cache');
    res.json({ items });
  });

  router.get('/events/:pathId', (req, res) => {
    const club = tenantClub(req);
    const pathId = parseBody(PathIdSchema, req.params.pathId);
    const snapshot = eventSnapshot(db, club.id, pathId);
    if (!snapshot) throw new HttpError('not_found', 'No such event');
    res.set('Cache-Control', 'no-cache');
    res.json(snapshot);
  });

  return router;
}
