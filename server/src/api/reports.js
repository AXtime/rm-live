// SPDX-License-Identifier: AGPL-3.0-only
import { gunzipSync } from 'node:zlib';
import express from 'express';
import * as v from 'valibot';
import { tenantClub } from '../auth/clubAccess.js';
import { reportsRepo } from '../db/repos/reports.js';
import { HttpError } from './errors.js';
import { EventListQuerySchema } from './schemas/events.js';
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
    const { limit } = parseBody(EventListQuerySchema, req.query);
    res.set('Cache-Control', 'no-cache');
    res.json({ reports: reportsRepo(db).listForClub(club.id, Number(limit)).map(reportSummary) });
  });

  router.get('/reports/:id', (req, res) => {
    const club = tenantClub(req);
    const report = reportsRepo(db).get(club.id, parseBody(ReportIdSchema, req.params.id));
    if (!report) throw new HttpError('not_found', 'No such results report');
    res.set('Cache-Control', 'no-cache');
    res.json({ report: reportSummary(report) });
  });

  router.get('/reports/:id/html', async (req, res) => {
    const club = tenantClub(req);
    const report = reportsRepo(db).get(club.id, parseBody(ReportIdSchema, req.params.id));
    const stored = report && storage ? await storage.get(report.storageKey) : null;
    if (!report || !stored) throw new HttpError('not_found', 'No such results report');
    res.set({
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Security-Policy': REPORT_CSP,
      'Cache-Control': 'no-cache',
    });
    res.send(gunzipSync(stored));
  });

  return router;
}
