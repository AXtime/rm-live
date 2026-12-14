// SPDX-License-Identifier: AGPL-3.0-only
import { createHash, randomBytes } from 'node:crypto';
import express from 'express';
import * as v from 'valibot';
import { decrypt, encrypt } from '../backups/crypto.js';
import { createGate } from '../backups/store.js';
import { clubKeysRepo } from '../db/repos/clubKeys.js';
import { fileRemovalsRepo } from '../db/repos/fileRemovals.js';
import { photoBackupsRepo } from '../db/repos/photoBackups.js';
import { whileUploading } from '../storage/removals.js';
import { HttpError } from './errors.js';
import { authorize, readBody } from './ingest.js';
import { parseBody } from './validate.js';

// Photo backups from RM 3 (L21, conversion/sync-protocol.md "Photos"): the private channel.
// Originals, and the copies of photos the club doesn't show on live, kept encrypted with the
// backup key in the private file storage like cloud backups, and only ever given back to the
// club's own key. Stored once per club by fingerprint.

/** The protocol's limit for one photo backup. */
export const MAX_PHOTO_BACKUP_BYTES = 30 * 1024 * 1024;

/** Most backups listed at once. */
const PAGE = 1000;

const ShaSchema = v.pipe(
  v.string(),
  v.toLowerCase(),
  v.regex(/^[0-9a-f]{64}$/, 'must be a SHA-256 in hex'),
);
const ListSchema = v.object({
  after: v.optional(ShaSchema),
  limit: v.optional(
    v.pipe(v.string(), v.regex(/^\d{1,4}$/), v.transform(Number), v.minValue(1), v.maxValue(PAGE)),
  ),
});

/**
 * RM 3's photo backup calls. Mounted before the JSON body parser: uploads are the raw file.
 * @param {object} deps
 * @param {import('../db/sqlite.js').Db} deps.db
 * @param {import('../storage/storage.js').Storage} deps.storage The private file storage.
 * @param {Buffer} deps.key The backup key.
 * @param {number} deps.quotaBytes Most photo backup bytes one club may keep.
 * @param {ReturnType<typeof import('../auth/rateLimit.js').createRateLimiter>} deps.ingestLimit
 * @returns {import('express').Router}
 */
export function photoBackupsRouter({ db, storage, key, quotaBytes, ingestLimit }) {
  const router = express.Router();
  const repo = photoBackupsRepo(db);
  const removals = fileRemovalsRepo(db);
  // Uploads are held in memory while read and encrypted, and downloads while decrypted: two of
  // each at once at most. An upload waits first for the club's own turn (one at a time per club),
  // so a club on a slow link only ever holds up itself while its file arrives.
  const uploads = createGate(2);
  const downloads = createGate(2);
  /** @type {Map<number, ReturnType<typeof createGate>>} */
  const clubTurns = new Map();
  /** @template T @param {number} clubId @param {() => Promise<T>} fn @returns {Promise<T>} */
  const clubTurn = async (clubId, fn) => {
    let gate = clubTurns.get(clubId);
    if (!gate) {
      gate = createGate(1);
      clubTurns.set(clubId, gate);
    }
    try {
      return await gate.run(fn);
    } finally {
      if (!gate.busy()) clubTurns.delete(clubId);
    }
  };
  const full = () =>
    new HttpError('validation', "The club's photo backup space on live is full", { status: 507 });

  router.put('/photo-backups/:sha256', async (req, res) => {
    const { club, keyId } = authorize(db, ingestLimit, req, res);
    const sha256 = parseBody(ShaSchema, req.params.sha256);
    clubKeysRepo(db).touch(keyId);
    if (repo.get(club.id, sha256)) {
      // Sent before: retries are safe and cost nothing.
      req.resume();
      res.status(200).json({ ok: true, sha256 });
      return;
    }
    const data = await clubTurn(club.id, () => readBody(req, MAX_PHOTO_BACKUP_BYTES));
    const outcome = await uploads.run(async () => {
      if (!data.length) throw new HttpError('validation', 'The file is empty');
      if (createHash('sha256').update(data).digest('hex') !== sha256) {
        throw new HttpError('validation', 'The file does not match its fingerprint');
      }
      if (repo.usage(club.id).bytes + data.length > quotaBytes) throw full();
      const storageKey = `photo-backups/${club.id}/${randomBytes(16).toString('hex')}.bin`;
      // Queued first, so the file is found again (nightly, or with the club) if anything below
      // fails before it is recorded or removed; nightly leaves it alone while this runs.
      removals.add([storageKey]);
      /** @type {'added' | 'held' | 'full'} */
      const result = await whileUploading(storageKey, async () => {
        await storage.put(storageKey, encrypt(key, data), {
          contentType: 'application/octet-stream',
        });
        return db.transaction(() => {
          if (repo.get(club.id, sha256)) return 'held';
          if (repo.usage(club.id).bytes + data.length > quotaBytes) return 'full';
          repo.insert({ clubId: club.id, sha256, bytes: data.length, storageKey });
          removals.done(storageKey);
          return 'added';
        });
      });
      if (result !== 'added') {
        await storage.remove(storageKey).then(
          () => removals.done(storageKey),
          () => {}, // Stays queued for the nightly retry.
        );
      }
      return result;
    });
    if (outcome === 'full') throw full();
    res.status(outcome === 'added' ? 201 : 200).json({ ok: true, sha256 });
  });

  router.get('/photo-backups', (req, res) => {
    const { club, keyId } = authorize(db, ingestLimit, req, res);
    clubKeysRepo(db).touch(keyId);
    const { after, limit = PAGE } = parseBody(ListSchema, req.query);
    const page = repo.list(club.id, { after, limit });
    res.set('Cache-Control', 'no-store');
    res.json({
      items: page.map((b) => ({ sha256: b.sha256, size: b.bytes, createdAt: b.createdAt })),
      next: page.length === limit ? (page.at(-1)?.sha256 ?? null) : null,
    });
  });

  router.get('/photo-backups/:sha256', async (req, res) => {
    const { club, keyId } = authorize(db, ingestLimit, req, res);
    clubKeysRepo(db).touch(keyId);
    const backup = repo.get(club.id, parseBody(ShaSchema, req.params.sha256));
    if (!backup) throw new HttpError('not_found', 'No such photo backup');
    await downloads.run(async () => {
      const file = await storage.get(backup.storageKey);
      if (!file) throw new HttpError('internal', 'The photo backup file is missing');
      const data = decrypt(key, file);
      if (createHash('sha256').update(data).digest('hex') !== backup.sha256) {
        throw new HttpError('internal', 'The photo backup file is damaged');
      }
      res.set({ 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store' });
      // The turn ends once the file has gone out, so at most two are held in memory.
      await new Promise((resolve) => {
        res.once('finish', resolve);
        res.once('close', resolve);
        res.send(data);
      });
    });
  });

  router.delete('/photo-backups/:sha256', async (req, res) => {
    const { club, keyId } = authorize(db, ingestLimit, req, res);
    clubKeysRepo(db).touch(keyId);
    const sha256 = parseBody(ShaSchema, req.params.sha256);
    const storageKey = db.transaction(() => {
      const removed = repo.remove(club.id, sha256);
      if (removed) removals.add([removed]);
      return removed;
    });
    if (!storageKey) throw new HttpError('not_found', 'No such photo backup');
    await storage.remove(storageKey).then(
      () => removals.done(storageKey),
      () => {}, // Stays queued for the nightly retry.
    );
    res.json({ ok: true });
  });

  return router;
}
