// SPDX-License-Identifier: AGPL-3.0-only
import express from 'express';
import { clubFromKey } from '../auth/clubKey.js';
import { clubKeysRepo } from '../db/repos/clubKeys.js';
import { clubsRepo } from '../db/repos/clubs.js';
import { applyIngest } from '../ingest/apply.js';
import { HttpError } from './errors.js';
import { IngestSchema, MAX_CHANGES, PROTOCOL } from './schemas/ingest.js';
import { parseBody } from './validate.js';

// The API RM 3 calls (conversion/sync-protocol.md). It lives on the platform host and takes the
// club from the key, never from the request.

/** Most bytes RM may send, compressed (the protocol's limit). */
export const MAX_COMPRESSED_BYTES = 5 * 1024 * 1024;

/** Most bytes once decompressed: a whole event of a big club is a few MB of JSON. */
export const MAX_JSON_BYTES = '50mb';

/**
 * Parses ingest bodies before the API's general 1 MB JSON parser sees them: RM sends them
 * gzip-compressed and a whole event can be larger.
 * @returns {import('express').RequestHandler[]}
 */
export function ingestBodyParser() {
  return [
    (req, _res, next) => {
      if (req.path !== '/ingest' || req.method !== 'POST') return next();
      const length = Number(req.headers['content-length'] ?? 0);
      if (length > MAX_COMPRESSED_BYTES) {
        throw new HttpError('validation', 'Request body is too large', { status: 413 });
      }
      next();
    },
    (req, res, next) => {
      if (req.path !== '/ingest') return next();
      return express.json({ limit: MAX_JSON_BYTES, inflate: true })(req, res, next);
    },
  ];
}

/**
 * @param {object} deps
 * @param {import('../db/sqlite.js').Db} deps.db
 * @param {import('./clubs.js').Urls} deps.urls
 * @param {ReturnType<typeof import('../auth/rateLimit.js').createRateLimiter>} deps.ingestLimit
 *   Requests per club key.
 * @returns {import('express').Router}
 */
export function ingestRouter({ db, urls, ingestLimit }) {
  const router = express.Router();

  /** 404 unless on the platform host, then the key's club; with a per-key rate limit. */
  /** @param {import('express').Request} req @param {import('express').Response} res */
  function authorize(req, res) {
    if (req.tenant?.kind !== 'platform') throw new HttpError('not_found', 'No such API endpoint');
    const access = clubFromKey(db, req);
    const gate = ingestLimit.hit(String(access.keyId));
    if (!gate.allowed) {
      res.setHeader('Retry-After', String(Math.ceil(gate.retryAfterMs / 1000)));
      throw new HttpError('validation', 'Too many requests: try again shortly', { status: 429 });
    }
    return access;
  }

  // RM's settings call this to test a key and show which club it belongs to.
  router.get('/hello', (req, res) => {
    const { club } = authorize(req, res);
    res.set('Cache-Control', 'no-store');
    res.json({
      protocol: PROTOCOL,
      club: { name: club.name, slug: club.slug, url: urls.club(club.slug, '/') },
    });
  });

  router.post('/ingest', (req, res) => {
    const { club, keyId } = authorize(req, res);
    const body = parseBody(IngestSchema, req.body);
    const total = body.events.reduce((n, e) => n + e.changes.length, 0);
    if (total > MAX_CHANGES) {
      throw new HttpError('validation', `At most ${MAX_CHANGES} changes in one request`, {
        status: 413,
      });
    }
    const outcomes = db.transaction(() => {
      const result = applyIngest(db, club.id, body);
      clubKeysRepo(db).touch(keyId);
      if (body.rmVersion) clubsRepo(db).seenRm(club.id, body.rmVersion);
      return result;
    });
    res.json({
      ok: true,
      events: outcomes.map((o) => ({
        liveId: o.liveId,
        url: o.pathId ? urls.club(club.slug, `/e/${o.pathId}`) : null,
        resync: o.resync,
      })),
    });
  });

  return router;
}
