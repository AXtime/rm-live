// SPDX-License-Identifier: AGPL-3.0-only
import { promisify } from 'node:util';
import { gunzip } from 'node:zlib';
import express from 'express';
import * as v from 'valibot';
import { tenantClub } from '../auth/clubAccess.js';
import { reportsRepo } from '../db/repos/reports.js';
import { parseSheet } from '../reports/sheet.js';
import { HttpError } from './errors.js';
import { SeasonListQuerySchema } from './schemas/events.js';
import { parseBody } from './validate.js';

// Posted results reports on a club's address (PB-07, PB-08). The HTML is RM 2.3's own and is
// never trusted: it is served under a CSP `sandbox` policy, which gives it an opaque origin with
// no scripts, no forms and no access to the site's cookies, and the page shows it in a sandboxed
// frame (Q-09, SEC-07).

/** What a report's HTML may do: show itself, with its own inline styles and data: images. */
export const REPORT_CSP = [
  'sandbox',
  "default-src 'none'",
  "style-src 'unsafe-inline'",
  'img-src data:',
  "frame-ancestors 'self'",
].join('; ');

const gunzipAsync = promisify(gunzip);

/** Parsed sheets kept in memory, by storage key (a new post gets a new key). */
const SHEET_CACHE_SIZE = 50;

const ReportIdSchema = v.pipe(v.string(), v.regex(/^[A-Za-z0-9_-]{6,20}$/, 'not a report id'));

/**
 * A report as the public sees it.
 * @param {import('../db/repos/reports.js').Report} r
 */
export const reportSummary = (r) => ({
  id: r.id,
  name: r.name,
  season: r.season,
  eventNumber: r.eventNumber,
  eventDate: r.eventDate,
  postedAt: r.updatedAt,
});

/**
 * @param {object} deps
 * @param {import('../db/sqlite.js').Db} deps.db
 * @param {import('../storage/storage.js').Storage} [deps.storage]
 * @returns {import('express').Router}
 */
export function reportsRouter({ db, storage }) {
  const router = express.Router();

  router.get('/reports', (req, res) => {
    const club = tenantClub(req);
    const { season, limit } = parseBody(SeasonListQuerySchema, req.query);
    const reports =
      season === undefined
        ? reportsRepo(db).listPublic(club.id, Number(limit ?? 50))
        : reportsRepo(db).listPublicInSeason(club.id, season, Number(limit ?? 200));
    res.set('Cache-Control', 'no-cache');
    res.json({ reports: reports.map(reportSummary) });
  });

  // The seasons of the club's posted sheets with how many each has, newest first, and the total:
  // the results archive counts every sheet, not only the newest the lists send. Before
  // `/reports/:id`: new ids are 12 characters and the old-site import never keeps `seasons`.
  router.get('/reports/seasons', (req, res) => {
    const club = tenantClub(req);
    const seasons = reportsRepo(db).publicSeasons(club.id);
    res.set('Cache-Control', 'no-cache');
    res.json({ seasons, total: seasons.reduce((n, s) => n + s.reports, 0) });
  });

  router.get('/reports/:id', (req, res) => {
    const club = tenantClub(req);
    const report = reportsRepo(db).getPublic(club.id, parseBody(ReportIdSchema, req.params.id));
    if (!report) throw new HttpError('not_found', 'No such results report');
    res.set('Cache-Control', 'no-cache');
    res.json({ report: reportSummary(report) });
  });

  // The sheet read back into rows (PB-08), for the page to show like live results. `sheet` is
  // null when the HTML isn't a sheet the reader knows; the page then shows it as posted.
  /** @type {Map<string, import('../reports/sheet.js').Sheet | null>} */
  const sheets = new Map();
  router.get('/reports/:id/sheet', async (req, res) => {
    const club = tenantClub(req);
    const report = reportsRepo(db).getPublic(club.id, parseBody(ReportIdSchema, req.params.id));
    let sheet = report ? sheets.get(report.storageKey) : undefined;
    if (report && sheet === undefined) {
      const stored = storage ? await storage.get(report.storageKey) : null;
      if (!stored) throw new HttpError('not_found', 'No such results report');
      sheet = parseSheet((await gunzipAsync(stored)).toString('utf8'));
      sheets.set(report.storageKey, sheet);
      // Oldest out first: a Map keeps insertion order.
      if (sheets.size > SHEET_CACHE_SIZE)
        sheets.delete(/** @type {string} */ (sheets.keys().next().value));
    }
    if (!report || sheet === undefined) throw new HttpError('not_found', 'No such results report');
    res.set('Cache-Control', 'no-cache');
    res.json({ sheet });
  });

  router.get('/reports/:id/html', async (req, res) => {
    const club = tenantClub(req);
    const report = reportsRepo(db).getPublic(club.id, parseBody(ReportIdSchema, req.params.id));
    const stored = report && storage ? await storage.get(report.storageKey) : null;
    if (!report || !stored) throw new HttpError('not_found', 'No such results report');
    res.set({
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Security-Policy': REPORT_CSP,
      'Cache-Control': 'no-cache',
      Vary: 'Accept-Encoding',
    });
    // The stored file is already gzipped: send it as it is to any browser that takes gzip, and
    // unzip it off the main thread for the rest.
    if (req.acceptsEncodings('gzip', 'identity') === 'gzip') {
      res.set('Content-Encoding', 'gzip');
      res.send(stored);
      return;
    }
    res.send(await gunzipAsync(stored));
  });

  return router;
}
