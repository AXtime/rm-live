// SPDX-License-Identifier: AGPL-3.0-only
import express from 'express';
import { tenantClub } from '../auth/clubAccess.js';
import { eventRowsRepo, eventsRepo } from '../db/repos/events.js';
import { photosRepo } from '../db/repos/photos.js';
import { HttpError } from './errors.js';
import { EventListQuerySchema, PathIdSchema } from './schemas/events.js';
import { parseBody } from './validate.js';

// The public read API (SY-12): a club's events and one event's results, on the club's own host.
// Only what RM sent, which is results-sheet fields only; nothing about sync state.

/**
 * @param {import('../db/repos/events.js').PublicEvent} e
 * @param {import('../db/repos/events.js').EventGlance} [glance] Entries and top time, for the
 *   club home's list.
 */
function eventSummary(e, glance = { entries: 0, topTime: null }) {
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
  const { id: _id, seq, ...fields } = event;
  return { event: fields, seq, participants, runs, stats };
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
    const { limit } = parseBody(EventListQuerySchema, req.query);
    res.set('Cache-Control', 'no-cache');
    const events = eventsRepo(db).listVisible(club.id, Number(limit));
    const glances = eventRowsRepo(db).glances(events.map((e) => e.id));
    res.json({ events: events.map((e) => eventSummary(e, glances.get(e.id))) });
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
