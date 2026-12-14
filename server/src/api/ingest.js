// SPDX-License-Identifier: AGPL-3.0-only
import { gunzipSync } from 'node:zlib';
import express from 'express';
import { clubFromKey } from '../auth/clubKey.js';
import { clubKeysRepo } from '../db/repos/clubKeys.js';
import { clubsRepo } from '../db/repos/clubs.js';
import { linksRepo } from '../db/repos/links.js';
import { applyIngest } from '../ingest/apply.js';
import { HttpError } from './errors.js';
import { IngestSchema, MAX_CHANGES, PROTOCOL } from './schemas/ingest.js';
import { mediaType, parseBody } from './validate.js';

// The API RM 3 calls (conversion/sync-protocol.md). It lives on the platform host and takes the
// club from the key, never from the request.

/** Most bytes RM may send on the wire (the protocol's limit). */
export const MAX_WIRE_BYTES = 5 * 1024 * 1024;

/** Most bytes once decompressed. */
export const MAX_JSON_BYTES = 50 * 1024 * 1024;

/** @typedef {{ club: import('../db/repos/clubs.js').Club, keyId: number }} IngestAccess */

/**
 * Check the host, the club key and the key's rate limit. Throws 404, 401, 403 or 429.
 * @param {import('../db/sqlite.js').Db} db
 * @param {ReturnType<typeof import('../auth/rateLimit.js').createRateLimiter>} limit
 * @param {import('express').Request} req
 * @param {import('express').Response} res
 * @returns {IngestAccess}
 */
export function authorize(db, limit, req, res) {
  if (req.tenant?.kind !== 'platform') throw new HttpError('not_found', 'No such API endpoint');
  const access = clubFromKey(db, req);
  const gate = limit.hit(String(access.keyId));
  if (!gate.allowed) {
    res.setHeader('Retry-After', String(Math.ceil(gate.retryAfterMs / 1000)));
    throw new HttpError('validation', 'Too many requests: try again shortly', { status: 429 });
  }
  return access;
}

/**
 * The paths whose JSON this parser reads, matched as Express routes them: any case, with or
 * without a trailing slash (otherwise `/Standings/` would reach the route unparsed).
 */
const BODY_PATHS = /^\/(ingest|standings)\/?$/i;

const tooLarge = () => new HttpError('validation', 'Request body is too large', { status: 413 });

/**
 * Read the request body, refusing it (413) as soon as more than `max` bytes arrive, whatever
 * Content-Length says (chunked requests have none).
 * @param {import('express').Request} req
 * @param {number} max
 * @returns {Promise<Buffer>}
 */
export function readBody(req, max) {
  return new Promise((resolve, reject) => {
    if (Number(req.headers['content-length'] ?? 0) > max) {
      reject(tooLarge());
      req.resume();
      return;
    }
    /** @type {Buffer[]} */
    const chunks = [];
    let size = 0;
    let done = false;
    req.on('data', (/** @type {Buffer} */ chunk) => {
      if (done) return;
      size += chunk.length;
      if (size > max) {
        done = true;
        reject(tooLarge());
        req.resume();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!done) resolve(Buffer.concat(chunks));
    });
    req.on('error', (err) => {
      if (!done) reject(err);
    });
  });
}

/**
 * Handles `POST /ingest` ahead of the API's general JSON parser: it checks the host, key and rate
 * limit first, so nobody can make the server read or inflate a body without a valid key. It then
 * reads at most 5 MB from the wire, inflates gzip up to 50 MB (stopped while inflating), and
 * parses the JSON. The checked access is left on `res.locals.ingest`.
 * @param {object} deps
 * @param {import('../db/sqlite.js').Db} deps.db
 * @param {ReturnType<typeof import('../auth/rateLimit.js').createRateLimiter>} deps.ingestLimit
 * @returns {import('express').RequestHandler}
 */
export function ingestBodyParser({ db, ingestLimit }) {
  return async (req, res, next) => {
    // RM's two JSON sends that may be large and gzip'd: results, and season standings (L14).
    if (req.method !== 'POST' || !BODY_PATHS.test(req.path)) return next();
    res.locals.ingest = authorize(db, ingestLimit, req, res);
    if (mediaType(req.headers['content-type']) !== 'application/json') {
      throw new HttpError('validation', 'Send JSON (Content-Type: application/json)', {
        status: 415,
      });
    }
    const encoding = (req.headers['content-encoding'] ?? 'identity').trim().toLowerCase();
    if (encoding !== 'gzip' && encoding !== 'identity') {
      throw new HttpError('validation', 'Send the body as gzip or uncompressed', { status: 415 });
    }
    const raw = await readBody(req, MAX_WIRE_BYTES);
    let text;
    try {
      text = (
        encoding === 'gzip' ? gunzipSync(raw, { maxOutputLength: MAX_JSON_BYTES }) : raw
      ).toString('utf8');
    } catch (err) {
      if (/** @type {any} */ (err)?.code === 'ERR_BUFFER_TOO_LARGE') throw tooLarge();
      throw new HttpError('validation', 'The body is not valid gzip');
    }
    try {
      req.body = JSON.parse(text);
    } catch {
      throw new HttpError('validation', 'The body is not valid JSON');
    }
    // Tell express.json() the body is already read.
    /** @type {any} */ (req)._body = true;
    next();
  };
}

/**
 * @param {object} deps
 * @param {import('../db/sqlite.js').Db} deps.db
 * @param {import('./clubs.js').Urls} deps.urls
 * @param {ReturnType<typeof import('../auth/rateLimit.js').createRateLimiter>} deps.ingestLimit
 *   Requests per club key (shared with ingestBodyParser).
 * @param {import('../realtime/hub.js').Hub} deps.hub Where updates go once committed.
 * @param {boolean} [deps.photos] Whether this server takes photos (L18): `hello` says so in
 *   `capabilities`, and RM sends photos only then.
 * @param {boolean} [deps.photoBackups] Whether this server keeps photo backups (L21): `hello`
 *   lists `photo-backups`.
 * @returns {import('express').Router}
 */
export function ingestRouter({ db, urls, ingestLimit, hub, photos = false, photoBackups = false }) {
  const router = express.Router();

  // RM's settings call this to test a key and show which club it belongs to.
  router.get('/hello', (req, res) => {
    const { club } = authorize(db, ingestLimit, req, res);
    res.set('Cache-Control', 'no-store');
    // L12: RM names its install, so its settings can show which computer this is on live.
    const name = installOf(req) ? linksRepo(db).seenInstall(club.id, installOf(req)) : null;
    res.json({
      protocol: PROTOCOL,
      club: { name: club.name, slug: club.slug, url: urls.club(club.slug, '/') },
      install: name ? { name } : null,
      capabilities: [...(photos ? ['photos'] : []), ...(photoBackups ? ['photo-backups'] : [])],
    });
  });

  router.post('/ingest', (req, res) => {
    // ingestBodyParser checked the key and the rate limit before reading the body.
    const { club, keyId } = /** @type {IngestAccess} */ (res.locals.ingest);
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
      if (installOf(req)) linksRepo(db).seenInstall(club.id, installOf(req));
      return result;
    });
    // Only after the commit, so viewers never see changes that were rolled back.
    for (const o of outcomes) if (o.update) hub.publish(o.eventId, o.update);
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

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The install id RM sends in `X-RM-Install` (L12), when it is one.
 * @param {import('express').Request} req
 */
function installOf(req) {
  const id = req.headers['x-rm-install'];
  return typeof id === 'string' && UUID.test(id) ? id.toLowerCase() : '';
}
