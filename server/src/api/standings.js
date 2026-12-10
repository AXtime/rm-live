// SPDX-License-Identifier: AGPL-3.0-only
import express from 'express';
import * as v from 'valibot';
import { tenantClub } from '../auth/clubAccess.js';
import { clubKeysRepo } from '../db/repos/clubKeys.js';
import { clubsRepo } from '../db/repos/clubs.js';
import { eventsRepo } from '../db/repos/events.js';
import { standingsRepo } from '../db/repos/standings.js';
import { HttpError } from './errors.js';
import { authorize } from './ingest.js';
import { StandingsBodySchema, StandingsRemoveSchema, YearSchema } from './schemas/standings.js';
import { parseBody } from './validate.js';

// Season standings (L14). RM 3 works them out and sends each season whole with its club key
// (POST /standings, DELETE /standings/<year> on the platform host); anyone reads them on the
// club's own address (GET /standings, /standings/<year>). See conversion/sync-protocol.md.

/**
 * Whether a send is older than what live holds: same epoch and no higher `seq`. A new epoch (a
 * restore, or another computer of the club) always wins.
 * @param {import('../db/repos/standings.js').SeasonStandings | null} held
 * @param {{ epoch: string, seq: number }} sent
 */
const isStale = (held, sent) =>
  held !== null && held.epoch === sent.epoch.toLowerCase() && sent.seq <= held.seq;

/** @param {string} raw @returns {number} */
function yearOf(raw) {
  const parsed = v.safeParse(YearSchema, Number(raw));
  if (!parsed.success) throw new HttpError('not_found', 'No standings for that season');
  return parsed.output;
}

/**
 * Every entry has a points slot per event, and drops only name events in range.
 * @param {import('./schemas/standings.js').StandingsBody} body
 */
function checkShape(body) {
  const n = body.events.length;
  for (const [name, entries] of Object.entries(body.boards)) {
    for (const [i, e] of entries.entries()) {
      if (e.points.length !== n || e.dropped.some((d) => d >= n)) {
        throw new HttpError('validation', 'Please check the highlighted fields', {
          fields: { [`boards.${name}.${i}`]: `needs one points value per event (${n})` },
        });
      }
    }
  }
}

/**
 * @param {object} deps
 * @param {import('../db/sqlite.js').Db} deps.db
 * @param {import('./clubs.js').Urls} deps.urls
 * @param {ReturnType<typeof import('../auth/rateLimit.js').createRateLimiter>} deps.ingestLimit
 * @returns {import('express').Router}
 */
export function standingsRouter({ db, urls, ingestLimit }) {
  const router = express.Router();
  const repo = standingsRepo(db);

  router.post('/standings', (req, res) => {
    // ingestBodyParser checked the key and the rate limit and read the (gzip'd) body.
    const { club, keyId } = /** @type {import('./ingest.js').IngestAccess} */ (res.locals.ingest);
    const body = parseBody(StandingsBodySchema, req.body);
    checkShape(body);
    const applied = db.transaction(() => {
      clubKeysRepo(db).touch(keyId);
      if (body.rmVersion) clubsRepo(db).seenRm(club.id, body.rmVersion);
      if (isStale(repo.get(club.id, body.year), body)) return false;
      repo.put({
        clubId: club.id,
        year: body.year,
        name: body.season.name,
        epoch: body.epoch.toLowerCase(),
        seq: body.seq,
        data: { season: body.season, events: body.events, boards: body.boards },
      });
      return true;
    });
    res.json({ ok: true, applied, url: urls.club(club.slug, `/standings/${body.year}`) });
  });

  router.delete('/standings/:year', (req, res) => {
    const { club, keyId } = authorize(db, ingestLimit, req, res);
    const year = yearOf(req.params.year);
    const body = parseBody(StandingsRemoveSchema, req.body);
    const applied = db.transaction(() => {
      clubKeysRepo(db).touch(keyId);
      if (isStale(repo.get(club.id, year), body)) return false;
      repo.put({
        clubId: club.id,
        year,
        name: '',
        epoch: body.epoch.toLowerCase(),
        seq: body.seq,
        data: null,
      });
      return true;
    });
    res.json({ ok: true, applied });
  });

  router.get('/standings', (req, res) => {
    const club = tenantClub(req);
    res.set('Cache-Control', 'no-cache');
    res.json({ seasons: repo.list(club.id) });
  });

  router.get('/standings/:year', (req, res) => {
    const club = tenantClub(req);
    const held = repo.get(club.id, yearOf(req.params.year));
    if (!held?.data) throw new HttpError('not_found', 'No standings for that season');
    const paths = eventsRepo(db).visiblePathsByLiveId(club.id);
    const events = held.data.events.map(({ liveId, ...e }) => {
      const path = liveId ? paths.get(liveId.toLowerCase()) : undefined;
      return { ...e, url: path ? `/e/${path}` : null };
    });
    res.set('Cache-Control', 'no-cache');
    res.json({
      year: held.year,
      season: held.data.season,
      events,
      boards: held.data.boards,
      updatedAt: held.updatedAt,
    });
  });

  return router;
}
