// SPDX-License-Identifier: AGPL-3.0-only
import { createHash, randomBytes } from 'node:crypto';
import express from 'express';
import * as v from 'valibot';
import { clubKeysRepo } from '../db/repos/clubKeys.js';
import { eventsRepo } from '../db/repos/events.js';
import { fileRemovalsRepo } from '../db/repos/fileRemovals.js';
import { photosRepo } from '../db/repos/photos.js';
import { whileUploading } from '../storage/removals.js';
import { HttpError } from './errors.js';
import { authorize, readBody } from './ingest.js';
import { mediaType, parseBody } from './validate.js';

// Photo files from RM 3 (L18, conversion/sync-protocol.md "Photos"): RM asks which fingerprints
// live lacks, then sends each file raw. The record that names them comes through the ingest
// (kind `photo`). Files are kept once per club under a random key in the photo bucket.

/** Largest display copy or thumbnail (the protocol's limit; RM's own is 2 MB too). */
export const MAX_PHOTO_BYTES = 2 * 1024 * 1024;

/** Most fingerprints in one `missing` question. */
export const MAX_MISSING = 500;

/** A `missing` question is a short JSON list. */
const MAX_MISSING_BYTES = 64 * 1024;

const SHA256 = /^[0-9a-f]{64}$/;

const UploadSchema = v.object({
  sha256: v.pipe(v.string(), v.toLowerCase(), v.regex(SHA256, 'must be a SHA-256 in hex')),
  'x-photo-size': v.picklist(['display', 'thumb'], 'X-Photo-Size must be display or thumb'),
});

const MissingSchema = v.object({
  sha256: v.pipe(
    v.array(
      v.pipe(
        v.string('must be text'),
        v.toLowerCase(),
        v.regex(SHA256, 'must be a SHA-256 in hex'),
      ),
      'must be a list',
    ),
    v.maxLength(MAX_MISSING, `at most ${MAX_MISSING} at a time`),
  ),
});

/**
 * Whether the bytes look like a whole JPEG: the start-of-image marker and a frame marker right
 * after it, and the end-of-image marker last (RM drops anything after it).
 * @param {Buffer} data
 */
function looksLikeJpeg(data) {
  return (
    data.length >= 4 &&
    data[0] === 0xff &&
    data[1] === 0xd8 &&
    data[2] === 0xff &&
    data[data.length - 2] === 0xff &&
    data[data.length - 1] === 0xd9
  );
}

/**
 * RM 3's photo calls. Mounted before the JSON body parser: uploads are the raw file.
 * @param {object} deps
 * @param {import('../db/sqlite.js').Db} deps.db
 * @param {import('../storage/storage.js').PhotoStorage} deps.photos
 * @param {number} deps.quotaBytes Most photo bytes one club may keep.
 * @param {ReturnType<typeof import('../auth/rateLimit.js').createRateLimiter>} deps.ingestLimit
 * @param {import('../realtime/hub.js').Hub} [deps.hub] Tells the event pages when a photo
 *   whose record came first can show (L19).
 * @returns {import('express').Router}
 */
export function photosRouter({ db, photos, quotaBytes, ingestLimit, hub }) {
  const router = express.Router();
  const repo = photosRepo(db);

  router.post('/photos/missing', async (req, res) => {
    const { club } = authorize(db, ingestLimit, req, res);
    if (mediaType(req.headers['content-type']) !== 'application/json') {
      throw new HttpError('validation', 'Send JSON (Content-Type: application/json)', {
        status: 415,
      });
    }
    let body;
    try {
      body = JSON.parse((await readBody(req, MAX_MISSING_BYTES)).toString('utf8'));
    } catch (err) {
      if (err instanceof HttpError) throw err;
      throw new HttpError('validation', 'The body is not valid JSON');
    }
    const { sha256 } = parseBody(MissingSchema, body);
    res.set('Cache-Control', 'no-store');
    res.json({ missing: repo.missing(club.id, sha256) });
  });

  router.put('/photos/:sha256', async (req, res) => {
    const { club, keyId } = authorize(db, ingestLimit, req, res);
    const { sha256, 'x-photo-size': sizeName } = parseBody(UploadSchema, {
      sha256: req.params.sha256,
      'x-photo-size': req.headers['x-photo-size'],
    });
    if (mediaType(req.headers['content-type']) !== 'image/jpeg') {
      throw new HttpError('validation', 'Send the JPEG (Content-Type: image/jpeg)', {
        status: 415,
      });
    }
    if (repo.blob(club.id, sha256) || repo.deletedFile(club.id, sha256)) {
      // Sent before: retries are safe and cost nothing. A file of a photo the club deleted on
      // live (L20) is taken as sent, and not kept.
      req.resume();
      res.status(200).json({ ok: true, sha256 });
      return;
    }
    const data = await readBody(req, MAX_PHOTO_BYTES);
    if (createHash('sha256').update(data).digest('hex') !== sha256) {
      throw new HttpError('validation', 'The file does not match its fingerprint');
    }
    if (!looksLikeJpeg(data)) throw new HttpError('validation', 'The file is not a JPEG');
    const full = () =>
      new HttpError('validation', "The club's photo space on live is full", { status: 507 });
    if (repo.usage(club.id) + data.length > quotaBytes) throw full();
    const storageKey = `p/${randomBytes(16).toString('hex')}.jpg`;
    const removals = fileRemovalsRepo(db);
    // Queued first, so the public file is found again (nightly, or with the club) if anything
    // below fails before it is recorded or removed.
    removals.add([storageKey]);
    /** @type {{ eventId: number, pathId: string, seq: number }[]} */
    let showable = [];
    /** @type {'added' | 'held' | 'full'} */
    const outcome = await whileUploading(storageKey, async () => {
      await photos.files.put(storageKey, data, { contentType: 'image/jpeg' });
      return db.transaction(() => {
        // Another upload of the same file may have finished meanwhile: that is a success, even
        // if it used up the space.
        if (repo.blob(club.id, sha256)) return 'held';
        // The quota again, with the insert: another upload may have finished meanwhile.
        if (repo.usage(club.id) + data.length > quotaBytes) return 'full';
        repo.addBlob({ clubId: club.id, sha256, sizeName, bytes: data.length, storageKey });
        removals.done(storageKey);
        // Photos whose records came before their files may show now (L19). Counted in the same
        // transaction, so a retry that finds the file here never misses telling the viewers.
        showable = repo.eventsShowing(club.id, sha256).map(({ eventId, pathId }) => ({
          eventId,
          pathId,
          seq: eventsRepo(db).bumpSeq(eventId, { resultsChanged: false }),
        }));
        return 'added';
      });
    });
    if (outcome !== 'added') {
      await photos.files.remove(storageKey).then(
        () => removals.done(storageKey),
        () => {}, // Stays queued for the nightly retry.
      );
    }
    if (outcome === 'full') throw full();
    for (const { eventId, pathId, seq } of showable) {
      hub?.publish(eventId, {
        pathId,
        seq,
        full: false,
        removed: false,
        event: null,
        rows: [],
        photos: true,
      });
    }
    clubKeysRepo(db).touch(keyId);
    res.status(outcome === 'added' ? 201 : 200).json({ ok: true, sha256 });
  });

  return router;
}

/**
 * With disk storage (development), this server serves the photo files. Names are random and a
 * file never changes, so browsers may keep it.
 * @param {import('../storage/storage.js').PhotoStorage} photos
 * @returns {import('express').Router}
 */
export function photoFilesRouter(photos) {
  const router = express.Router();
  router.get('/photo-files/p/:name', async (req, res, next) => {
    // The platform host only, as photos.axti.me stands apart from every club's address.
    if (req.tenant?.kind !== 'platform') return next();
    const name = String(req.params.name);
    if (!/^[0-9a-f]{32}\.jpg$/.test(name)) return next();
    const data = await photos.files.get(`p/${name}`);
    if (!data) return next();
    res.set({
      'Content-Type': 'image/jpeg',
      'Cache-Control': 'public, max-age=31536000, immutable',
    });
    res.send(data);
  });
  return router;
}
