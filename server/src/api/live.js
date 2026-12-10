// SPDX-License-Identifier: AGPL-3.0-only
import express from 'express';
import { clubsRepo } from '../db/repos/clubs.js';
import { eventsRepo } from '../db/repos/events.js';
import { reportsRepo } from '../db/repos/reports.js';
import { HttpError } from './errors.js';
import { reportSummary } from './reports.js';

// The platform's public lists (PB-01, PB-02, PB-07): today's events in every club, recently
// posted reports and the club directory. Only on live.<domain>; each item links to its club's
// own address.

const DAY = 24 * 60 * 60 * 1000;

/**
 * A day as YYYY-MM-DD in a time zone.
 * @param {number} ms
 * @param {string} timeZone
 */
export function dayIn(ms, timeZone) {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(ms);
  } catch {
    return new Date(ms).toISOString().slice(0, 10);
  }
}

/** @param {import('express').Request} req */
function platformOnly(req) {
  if (req.tenant?.kind !== 'platform') throw new HttpError('not_found', 'No such API endpoint');
}

/**
 * @param {object} deps
 * @param {import('../db/sqlite.js').Db} deps.db
 * @param {import('./clubs.js').Urls} deps.urls
 * @returns {import('express').Router}
 */
export function liveRouter({ db, urls }) {
  const router = express.Router();

  // "Today" is each club's own day, in its time zone.
  router.get('/live/today', (req, res) => {
    platformOnly(req);
    const now = db.clock();
    const from = new Date(now - DAY).toISOString().slice(0, 10);
    const to = new Date(now + DAY).toISOString().slice(0, 10);
    const events = eventsRepo(db)
      .listBetween(from, to)
      .filter((e) => e.date === dayIn(now, e.clubTimeZone))
      .map((e) => ({
        club: { slug: e.clubSlug, name: e.clubName },
        name: e.name,
        seasonName: e.seasonName,
        eventNumber: e.eventNumber,
        locationName: e.locationName,
        date: e.date,
        url: urls.club(e.clubSlug, `/e/${e.pathId}`),
      }));
    res.set('Cache-Control', 'no-cache');
    res.json({ events });
  });

  router.get('/live/results', (req, res) => {
    platformOnly(req);
    // The latest 20 of any age, or with ?days=7&limit=5 the last week's 5 (the home page).
    // `total` counts every report in the same window, without the limit.
    const since = req.query.days === '7' ? db.clock() - 7 * DAY : 0;
    const limit = req.query.limit === '5' ? 5 : 20;
    const reports = reportsRepo(db)
      .recent(since, limit)
      .map((r) => ({
        ...reportSummary(r),
        club: { slug: r.clubSlug, name: r.clubName },
        url: urls.club(r.clubSlug, `/results/${r.id}`),
      }));
    const total = reportsRepo(db).countRecent(since);
    res.set('Cache-Control', 'no-cache');
    res.json({ reports, total });
  });

  router.get('/live/clubs', (req, res) => {
    platformOnly(req);
    const clubs = clubsRepo(db)
      .listActive()
      .map((c) => ({
        slug: c.slug,
        name: c.name,
        shortName: c.shortName,
        url: urls.club(c.slug, '/'),
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
    res.set('Cache-Control', 'no-cache');
    res.json({ clubs });
  });

  return router;
}
