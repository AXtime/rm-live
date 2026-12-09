// SPDX-License-Identifier: AGPL-3.0-only
import express from 'express';
import { tenantClub } from '../auth/clubAccess.js';
import { eventRowsRepo, eventsRepo } from '../db/repos/events.js';
import { HttpError } from './errors.js';
import { EventListQuerySchema, PathIdSchema } from './schemas/events.js';
import { parseBody } from './validate.js';

// The public read API (SY-12): a club's events and one event's results, on the club's own host.
// Only what RM sent, which is results-sheet fields only; nothing about sync state.

/**
 * @param {import('../db/repos/events.js').PublicEvent} e
 */
function eventSummary(e) {
  return {
    pathId: e.pathId,
    name: e.name,
    date: e.date,
    seasonName: e.seasonName,
    eventNumber: e.eventNumber,
    locationName: e.locationName,
    updatedAt: e.updatedAt,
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
 * @returns {import('express').Router}
 */
export function eventsRouter({ db }) {
  const router = express.Router();

  router.get('/events', (req, res) => {
    const club = tenantClub(req);
    const { limit } = parseBody(EventListQuerySchema, req.query);
    res.set('Cache-Control', 'no-cache');
    res.json({ events: eventsRepo(db).listVisible(club.id, Number(limit)).map(eventSummary) });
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
