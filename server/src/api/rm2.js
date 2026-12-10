// SPDX-License-Identifier: AGPL-3.0-only
import { randomBytes } from 'node:crypto';
import { gzipSync, unzipSync } from 'node:zlib';
import express from 'express';
import * as v from 'valibot';
import { hashClubKey } from '../clubs/keys.js';
import { backupsRepo } from '../db/repos/backups.js';
import { clubKeysRepo } from '../db/repos/clubKeys.js';
import { clubsRepo } from '../db/repos/clubs.js';
import { reportsRepo } from '../db/repos/reports.js';
import { applyRm2, LegacyIdSchema, PAYLOADS, RM2_TYPES } from '../ingest/rm2.js';
import { sendBackup } from './backups.js';
import { HttpError } from './errors.js';
import { MAX_JSON_BYTES, MAX_WIRE_BYTES, readBody } from './ingest.js';

// The calls RM 2.3 makes, unchanged (feature-parity D-02), at /api on the platform host:
// - POST /api/olr?cloudkey=…           live results (SY-01..07)
// - POST /api/version/latest           version check on start (UP-01; no key)
// - GET  /api/upgrade?cloudkey=…       upgrade list (UP-02)
// - POST /api/results?cloudkey=…       post the event's HTML results report (PR-01)
// - DELETE /api/result/<id>?cloudkey=… delete one of the club's reports (PR-02)
// RM 2.3 reads `{ success, message }` answers, so errors here take that shape, not the API's.
// The key is in the query string because that's what RM 2.3 sends; `logPath` keeps query
// strings out of the logs. Only RM 2.3 keys (kind rm2-legacy) work here, never RM 3 keys.

/** Q-16: RM 2.3's last version, the answer when the check doesn't say its own. */
export const RM2_LATEST = '2.3.7';

const LEGACY_KEY = /^[A-Za-z0-9_-]{8,64}$/;

/** Most bytes a posted report may take on the wire. */
export const MAX_REPORT_BYTES = 10 * 1024 * 1024;

/** Most bytes of one RM 2.3 cloud backup (they are zips of 3 to 4 MB). */
export const MAX_RM2_BACKUP_BYTES = 50 * 1024 * 1024;

/**
 * RM 2.3's backup file names, `axtime-backup_<label>_YYYY-MM-DD-HH-MM-SS.zip`. RM puts the name
 * in the download address as it is, and reads the date back from after the last `_`, so the
 * label may not hold anything that would break either.
 */
export const RM2_BACKUP_NAME =
  /^axtime-backup_([^/\\?#%&\s\p{Cc}]{0,120})_(\d{4}-\d{2}-\d{2}-\d{2}-\d{2}-\d{2})\.zip$/u;

/**
 * The one file of an RM 2.3 backup upload (multipart, field `file`).
 * @param {import('express').Request} req
 * @returns {Promise<{ name: string, data: Buffer }>}
 */
async function readBackupUpload(req) {
  const type = String(req.headers['content-type'] ?? '');
  if (!/^multipart\/form-data\s*;/i.test(type)) {
    throw new HttpError('validation', 'Send the backup as a multipart form.');
  }
  const raw = await readBody(req, MAX_RM2_BACKUP_BYTES + 64 * 1024);
  let file;
  try {
    file = (await new Response(raw, { headers: { 'content-type': type } }).formData()).get('file');
  } catch {
    throw new HttpError('validation', 'The backup upload could not be read.');
  }
  if (!file || typeof file === 'string')
    throw new HttpError('validation', 'No backup file was sent.');
  const data = Buffer.from(await file.arrayBuffer());
  if (data.length > MAX_RM2_BACKUP_BYTES) {
    throw new HttpError('validation', 'The backup file is too large.', { status: 413 });
  }
  // A zip starts with a local file header, PK\x03\x04 (or PK\x05\x06 when empty).
  const signature = data.subarray(0, 4).toString('latin1');
  if (signature !== 'PK\x03\x04' && signature !== 'PK\x05\x06') {
    throw new HttpError('validation', 'The backup file is not a zip.');
  }
  return { name: file.name, data };
}

const REPORT_ID = /^[A-Za-z0-9_-]{6,20}$/;

const optionalText = (/** @type {number} */ max) =>
  v.optional(v.pipe(v.string(), v.trim(), v.maxLength(max)), '');

/** The fields RM 2.3 posts with a report. */
const ReportSchema = v.object({
  eventId: LegacyIdSchema,
  htmlData: v.pipe(v.string(), v.minLength(1), v.maxLength(MAX_REPORT_BYTES)),
  eventName: optionalText(200),
  season: optionalText(50),
  eventNumber: v.optional(
    v.pipe(
      v.string(),
      v.regex(/^\d{0,6}$/),
      v.transform((n) => Number(n || 0)),
    ),
    '0',
  ),
  eventDateInt: v.optional(v.pipe(v.string(), v.regex(/^(\d{8})?$/)), ''),
});

/**
 * The club whose RM 2.3 key the request carries in `?cloudkey=`. Throws 404 off the platform
 * host, 401 for a bad key, 403 for a club that isn't active and 429 past the key's rate limit.
 * @param {import('../db/sqlite.js').Db} db
 * @param {ReturnType<typeof import('../auth/rateLimit.js').createRateLimiter>} limit
 * @param {import('express').Request} req
 * @param {import('express').Response} res
 */
function legacyClub(db, limit, req, res) {
  if (req.tenant?.kind !== 'platform') throw new HttpError('not_found', 'No such API endpoint');
  const given = req.query.cloudkey;
  const key =
    typeof given === 'string' && LEGACY_KEY.test(given)
      ? clubKeysRepo(db).findLive(hashClubKey(given))
      : null;
  if (key?.kind !== 'rm2-legacy') {
    throw new HttpError('unauthorized', 'Invalid Cloud Key or Club does not exist.');
  }
  const club = clubsRepo(db).getById(key.clubId);
  if (!club) throw new HttpError('unauthorized', 'Invalid Cloud Key or Club does not exist.');
  if (club.status !== 'active')
    throw new HttpError('forbidden', 'This club is not active on RM Live');
  const gate = limit.hit(String(key.id));
  if (!gate.allowed) {
    res.setHeader('Retry-After', String(Math.ceil(gate.retryAfterMs / 1000)));
    throw new HttpError('validation', 'Too many requests: try again shortly', { status: 429 });
  }
  return { club, keyId: key.id };
}

/**
 * Read a form-encoded body of at most `max` bytes.
 * @param {import('express').Request} req
 * @param {number} max
 */
async function readForm(req, max) {
  const type = String(req.headers['content-type'] ?? '')
    .split(';')[0]
    .trim()
    .toLowerCase();
  const raw = await readBody(req, max);
  if (type === 'application/json') {
    try {
      const body = JSON.parse(raw.toString('utf8'));
      return new Map(Object.entries(body ?? {}).map(([k, value]) => [k, String(value)]));
    } catch {
      throw new HttpError('validation', 'The body is not valid JSON');
    }
  }
  if (type === 'multipart/form-data') {
    // RM 2.3 posts reports as multipart; the web platform's parser reads it.
    try {
      const data = await new Response(raw, {
        headers: { 'content-type': String(req.headers['content-type']) },
      }).formData();
      /** @type {Map<string, string>} */
      const fields = new Map();
      for (const [k, value] of data) if (typeof value === 'string') fields.set(k, value);
      return fields;
    } catch {
      throw new HttpError('validation', 'The form could not be read');
    }
  }
  if (type !== 'application/x-www-form-urlencoded') {
    throw new HttpError('validation', 'Send a form', { status: 415 });
  }
  return new Map(new URLSearchParams(raw.toString('utf8')));
}

/**
 * Send an error the way RM 2.3 reads it.
 * @param {unknown} err
 * @param {import('express').Request} _req
 * @param {import('express').Response} res
 * @param {import('express').NextFunction} next
 */
function legacyErrors(err, _req, res, next) {
  if (!(err instanceof HttpError)) return next(err);
  res.status(err.status).json({ success: false, message: err.message });
}

/**
 * @param {object} deps
 * @param {import('../db/sqlite.js').Db} deps.db
 * @param {ReturnType<typeof import('../auth/rateLimit.js').createRateLimiter>} deps.ingestLimit
 * @param {import('../realtime/hub.js').Hub} deps.hub
 * @param {import('../log.js').Logger} [deps.log]
 * @param {import('../storage/storage.js').Storage} [deps.storage] For posted reports.
 * @param {import('../backups/store.js').BackupStore} [deps.backups] For cloud backups.
 * @param {import('./clubs.js').Urls} deps.urls
 * @returns {import('express').Router}
 */
export function rm2Router({ db, ingestLimit, hub, log, storage, backups, urls }) {
  const router = express.Router();

  router.post('/olr', async (req, res) => {
    const { club, keyId } = legacyClub(db, ingestLimit, req, res);
    const form = await readForm(req, MAX_WIRE_BYTES);
    const type = /** @type {import('../ingest/rm2.js').Rm2Type} */ (form.get('type') ?? '');
    const eid = form.get('eid') ?? '';
    if (!RM2_TYPES.includes(type)) throw new HttpError('validation', 'Invalid task type.');
    if (!v.is(LegacyIdSchema, eid)) throw new HttpError('validation', 'Invalid event id.');

    let json;
    try {
      const inflated = unzipSync(Buffer.from(form.get('data') ?? '', 'base64'), {
        maxOutputLength: MAX_JSON_BYTES,
      });
      json = JSON.parse(inflated.toString('utf8'));
    } catch (err) {
      if (/** @type {any} */ (err)?.code === 'ERR_BUFFER_TOO_LARGE') {
        throw new HttpError('validation', 'Request body is too large', { status: 413 });
      }
      // As below: a change that can't be read is replaced by the whole event.
      if (type !== 'full') return res.json({ success: false, action: 'full' });
      throw new HttpError('validation', 'Uncompress error: the data is not deflated JSON');
    }
    const parsed = v.safeParse(PAYLOADS[type], json);
    if (!parsed.success) {
      // RM 2.3 retries a refused change forever. For anything but a whole event, asking for the
      // whole event gets it unstuck; a bad whole event can only be refused.
      log?.warn('RM 2.3 sent data we could not read', { club: club.slug, type });
      if (type !== 'full') return res.json({ success: false, action: 'full' });
      throw new HttpError('validation', 'The event data could not be read.');
    }

    let outcome;
    try {
      outcome = db.transaction(() => {
        const result = applyRm2(db, club.id, type, eid, parsed.output);
        clubKeysRepo(db).touch(keyId);
        return result;
      });
    } catch (err) {
      // A value that passed the payload check but not the results-row check: the transaction
      // rolled back, and RM 2.3 is answered as for unreadable data.
      if (!v.isValiError(err)) throw err;
      log?.warn('RM 2.3 sent data we could not store', { club: club.slug, type });
      if (type !== 'full') return res.json({ success: false, action: 'full' });
      throw new HttpError('validation', 'The event data could not be read.');
    }
    if (outcome.update) hub.publish(outcome.eventId, outcome.update);
    if (outcome.needFull) return res.json({ success: false, action: 'full' });
    if (!outcome.eventId) {
      return res.status(409).json({ success: false, message: 'This event comes from RM 3.' });
    }
    res.json({ success: true });
  });

  // Q-16: downloads are gone (D-04), so the answer is always "you're up to date": the version
  // RM 2.3 says it runs, or its last version. With a valid key, the club's RM version is noted.
  router.post('/version/latest', async (req, res) => {
    if (req.tenant?.kind !== 'platform') throw new HttpError('not_found', 'No such API endpoint');
    const form = await readForm(req, 16 * 1024);
    const given = form.get('v') ?? '';
    const version = /^\d{1,3}\.\d{1,3}\.\d{1,4}$/.test(given) ? given : RM2_LATEST;
    const cloudKey = form.get('cloudKey') ?? '';
    if (LEGACY_KEY.test(cloudKey) && version === given) {
      const key = clubKeysRepo(db).findLive(hashClubKey(cloudKey));
      if (key?.kind === 'rm2-legacy') clubsRepo(db).seenRm(key.clubId, version);
    }
    const [major, minor, build] = version.split('.');
    res.json({ major, minor, build, current: version });
  });

  router.get('/upgrade', (req, res) => {
    legacyClub(db, ingestLimit, req, res);
    res.json({ success: true, builds: [] });
  });

  // PR-01: one report per club and RM event; posting it again replaces the HTML and keeps the
  // address. The HTML is kept gzipped in file storage and shown from L5b, in a sandboxed frame.
  router.post('/results', async (req, res) => {
    const { club, keyId } = legacyClub(db, ingestLimit, req, res);
    if (!storage) throw new HttpError('internal', 'Reports are not set up on this server');
    const form = await readForm(req, MAX_REPORT_BYTES);
    const parsed = v.safeParse(ReportSchema, Object.fromEntries(form));
    if (!parsed.success) throw new HttpError('validation', 'The results report could not be read.');
    const r = parsed.output;
    const reports = reportsRepo(db);
    // Each post writes its own file, then the row is pointed at it in one step. Posts of the same
    // event that overlap all land on one row (the first one's id), and each replaced file is
    // removed, so no file is left untracked and every answer names the stored report.
    const storageKey = `reports/${club.id}/${randomBytes(12).toString('base64url')}.html.gz`;
    const html = Buffer.from(r.htmlData, 'utf8');
    await storage.put(storageKey, gzipSync(html), { contentType: 'application/gzip' });
    let saved;
    let replaced;
    try {
      ({ saved, replaced } = db.transaction(() => {
        const before = reports.forEvent(club.id, r.eventId);
        const row = reports.save({
          id: before?.id ?? randomBytes(9).toString('base64url'),
          clubId: club.id,
          rmEventId: r.eventId,
          name: r.eventName,
          season: r.season,
          eventNumber: r.eventNumber,
          eventDate: r.eventDateInt
            ? `${r.eventDateInt.slice(0, 4)}-${r.eventDateInt.slice(4, 6)}-${r.eventDateInt.slice(6, 8)}`
            : '',
          storageKey,
          size: html.length,
        });
        clubKeysRepo(db).touch(keyId);
        return { saved: row, replaced: before?.storageKey };
      }));
    } catch (err) {
      await storage.remove(storageKey).catch(() => {});
      throw err;
    }
    if (replaced && replaced !== storageKey) {
      await storage.remove(replaced).catch((/** @type {unknown} */ e) => {
        log?.warn('Could not remove a replaced report file', { key: replaced, error: String(e) });
      });
    }
    const id = saved.id;
    res.json({ success: true, message: '', url: urls.club(club.slug, `/results/${id}`) });
  });

  // PR-02: only the club's own reports (the old server let any club delete any report).
  router.delete('/result/:id', async (req, res) => {
    const { club } = legacyClub(db, ingestLimit, req, res);
    const reports = reportsRepo(db);
    const report = REPORT_ID.test(req.params.id) ? reports.get(club.id, req.params.id) : null;
    if (!report) throw new HttpError('not_found', 'No such results report.');
    if (!storage) throw new HttpError('internal', 'Reports are not set up on this server');
    // The file first: if that fails, the row stays so a retry can finish the job.
    await storage.remove(report.storageKey);
    // A post of the same event while the file was being removed replaced it: keep that one.
    if (!reports.removeIfFile(club.id, report.id, report.storageKey)) {
      throw new HttpError('conflict', 'The report was posted again while it was being deleted.');
    }
    res.json({ success: true, message: '' });
  });

  // Cloud backups (BK-01..04): RM 2.3 sees and restores only its own club's RM 2.3 zips, by
  // file name. Uploading a name again replaces that backup.
  const needBackups = () => {
    if (!backups) throw new HttpError('internal', 'Backups are not set up on this server');
    return backups;
  };

  router.post('/backup', async (req, res) => {
    const { club, keyId } = legacyClub(db, ingestLimit, req, res);
    const store = needBackups();
    await store.upload(async () => {
      const { name, data } = await readBackupUpload(req);
      const match = RM2_BACKUP_NAME.exec(name);
      if (!match) throw new HttpError('validation', 'The backup file name is not one RM makes.');
      await store.save({ clubId: club.id, format: 'rm2', label: match[1], fileName: name, data });
    });
    clubKeysRepo(db).touch(keyId);
    res.json({ success: true, message: '' });
  });

  router.get('/backup', (req, res) => {
    const { club } = legacyClub(db, ingestLimit, req, res);
    needBackups();
    res.set('Cache-Control', 'no-store');
    res.json(
      backupsRepo(db)
        .list(club.id, 'rm2')
        .map((b) => ({ filename: b.fileName, size: b.size })),
    );
  });

  /** @param {import('express').Request} req @param {number} clubId */
  const findBackup = (req, clubId) => {
    const name = String(req.params.filename);
    const backup = RM2_BACKUP_NAME.test(name) ? backupsRepo(db).byFileName(clubId, name) : null;
    if (!backup || backup.format !== 'rm2') {
      throw new HttpError('not_found', 'The backup file does not exist on the server.');
    }
    return backup;
  };

  router.get('/backup/:filename', async (req, res) => {
    const { club } = legacyClub(db, ingestLimit, req, res);
    const store = needBackups();
    const backup = findBackup(req, club.id);
    sendBackup(res, backup, await store.open(backup));
  });

  router.delete('/backup/:filename', async (req, res) => {
    const { club } = legacyClub(db, ingestLimit, req, res);
    const store = needBackups();
    await store.remove(findBackup(req, club.id));
    res.json({ success: true, message: '' });
  });

  router.use(legacyErrors);
  return router;
}
