// SPDX-License-Identifier: AGPL-3.0-only
import { randomBytes } from 'node:crypto';
import express from 'express';
import * as v from 'valibot';
import { requireClubRole } from '../auth/clubAccess.js';
import { giveOldBackups } from '../backups/oldBackups.js';
import { backupItem, MAX_BACKUP_BYTES } from '../backups/store.js';
import { hashClubKey } from '../clubs/keys.js';
import { auditRepo } from '../db/repos/audit.js';
import { backupsRepo } from '../db/repos/backups.js';
import { clubKeysRepo } from '../db/repos/clubKeys.js';
import { membershipsRepo } from '../db/repos/memberships.js';
import { oldBackupsRepo } from '../db/repos/oldBackups.js';
import { notify } from '../mail/notify.js';
import * as templates from '../mail/templates.js';
import { HttpError } from './errors.js';
import { authorize, readBody } from './ingest.js';
import { parseBody } from './validate.js';

// Cloud backups (L6, BK-01..04, CA-03, NR-05): RM 3's calls with its club key
// (conversion/sync-protocol.md, "Cloud backups"), and the club's backups page. RM 2.3's calls
// are in rm2.js. A key or a person only ever reaches its own club's backups.

const BackupIdSchema = v.pipe(v.string(), v.regex(/^[A-Za-z0-9_-]{6,20}$/, 'not a backup id'));

const ClaimSchema = v.object({
  key: v.pipe(
    v.string('Enter the cloud key from RM 2.3'),
    v.trim(),
    v.minLength(8, 'That is too short to be an RM 2.3 cloud key'),
    v.maxLength(200, 'That is too long to be an RM 2.3 cloud key'),
    v.regex(/^[^\s\p{Cc}]+$/u, 'A cloud key has no spaces'),
  ),
});

const UploadHeadersSchema = v.object({
  'x-backup-label': v.pipe(
    v.string('X-Backup-Label is required'),
    v.trim(),
    v.minLength(1, 'X-Backup-Label is required'),
    v.maxLength(100, 'X-Backup-Label is at most 100 characters'),
    v.regex(/^[^\p{Cc}]*$/u, 'X-Backup-Label has control characters'),
  ),
  'x-backup-format': v.literal('axtbak', 'X-Backup-Format must be axtbak'),
});

/**
 * A file name for an RM 3 backup, in RM 2.3's pattern so both list alike.
 * @param {string} label
 * @param {number} ms
 */
function fileNameFor(label, ms) {
  const safe = label.replace(/[^A-Za-z0-9-]+/g, '_').slice(0, 60) || 'backup';
  const d = new Date(ms).toISOString();
  const stamp = `${d.slice(0, 10)}-${d.slice(11, 13)}-${d.slice(14, 16)}-${d.slice(17, 19)}`;
  // A random part, so two uploads with one label in one second never replace each other.
  return `axtime-backup_${safe}_${stamp}_${randomBytes(4).toString('hex')}.axtbak`;
}

/**
 * Send a backup's bytes as a download.
 * @param {import('express').Response} res
 * @param {import('../db/repos/backups.js').Backup} backup
 * @param {Buffer} data
 */
export function sendBackup(res, backup, data) {
  // attachment() encodes any file name safely (RFC 6266), Unicode labels included.
  res.attachment(backup.fileName);
  res.set({
    'Content-Type': backup.format === 'rm2' ? 'application/zip' : 'application/octet-stream',
    'Cache-Control': 'no-store',
  });
  res.send(data);
}

/**
 * RM 3's calls. Mounted before the JSON body parser: uploads are the raw file.
 * @param {object} deps
 * @param {import('../db/sqlite.js').Db} deps.db
 * @param {import('../backups/store.js').BackupStore} deps.store
 * @param {ReturnType<typeof import('../auth/rateLimit.js').createRateLimiter>} deps.ingestLimit
 * @returns {import('express').Router}
 */
export function backupsRouter({ db, store, ingestLimit }) {
  const router = express.Router();

  router.post('/backups', async (req, res) => {
    const { club, keyId } = authorize(db, ingestLimit, req, res);
    // RM 3 URL-encodes the label, so any text fits in a header.
    let label = req.headers['x-backup-label'];
    if (typeof label === 'string') {
      try {
        label = decodeURIComponent(label);
      } catch {
        throw new HttpError('validation', 'X-Backup-Label is not valid URL encoding', {
          fields: { 'x-backup-label': 'is not valid URL encoding' },
        });
      }
    }
    const headers = parseBody(UploadHeadersSchema, {
      'x-backup-label': label,
      'x-backup-format': req.headers['x-backup-format'],
    });
    const saved = await store.upload(async () => {
      const data = await readBody(req, MAX_BACKUP_BYTES);
      if (!data.length) throw new HttpError('validation', 'The backup file is empty');
      const name = headers['x-backup-label'];
      return store.save({
        clubId: club.id,
        format: 'axtbak',
        label: name,
        fileName: fileNameFor(name, db.clock()),
        data,
      });
    });
    clubKeysRepo(db).touch(keyId);
    res.status(201).json({ item: backupItem(saved) });
  });

  router.get('/backups', (req, res) => {
    const { club } = authorize(db, ingestLimit, req, res);
    res.set('Cache-Control', 'no-store');
    res.json({ items: backupsRepo(db).list(club.id).map(backupItem) });
  });

  router.get('/backups/:id', async (req, res) => {
    const { club } = authorize(db, ingestLimit, req, res);
    const backup = backupsRepo(db).get(club.id, parseBody(BackupIdSchema, req.params.id));
    if (!backup) throw new HttpError('not_found', 'No such backup');
    sendBackup(res, backup, await store.open(backup));
  });

  router.delete('/backups/:id', async (req, res) => {
    const { club } = authorize(db, ingestLimit, req, res);
    const backup = backupsRepo(db).get(club.id, parseBody(BackupIdSchema, req.params.id));
    if (!backup) throw new HttpError('not_found', 'No such backup');
    await store.remove(backup);
    res.json({ ok: true });
  });

  return router;
}

/**
 * The club's backups page (CA-03): Admins and Managers list, download and delete.
 * @param {object} deps
 * @param {import('../db/sqlite.js').Db} deps.db
 * @param {import('../backups/store.js').BackupStore} deps.store
 * @param {ReturnType<typeof import('../auth/rateLimit.js').createRateLimiter>} deps.claimLimit
 *   Claims per person, since each one tries a key.
 * @param {import('../mail/mailer.js').Mailer} deps.mailer
 * @param {import('./clubs.js').Urls} deps.urls
 * @param {import('../log.js').Logger} deps.log
 * @returns {import('express').Router}
 */
export function clubBackupsRouter({ db, store, claimLimit, mailer, urls, log }) {
  const router = express.Router();

  router.get('/club/backups', (req, res) => {
    const { club } = requireClubRole(db, req, 'manager');
    const items = backupsRepo(db).list(club.id);
    const use = backupsRepo(db).usage(club.id);
    res.set('Cache-Control', 'no-store');
    res.json({ items: items.map((b) => ({ ...backupItem(b), fileName: b.fileName })), usage: use });
  });

  router.get('/club/backups/:id/file', async (req, res) => {
    const { club } = requireClubRole(db, req, 'manager');
    const backup = backupsRepo(db).get(club.id, parseBody(BackupIdSchema, req.params.id));
    if (!backup) throw new HttpError('not_found', 'No such backup');
    sendBackup(res, backup, await store.open(backup));
  });

  router.delete('/club/backups/:id', async (req, res) => {
    const { club, auth } = requireClubRole(db, req, 'manager');
    const backup = backupsRepo(db).get(club.id, parseBody(BackupIdSchema, req.params.id));
    if (!backup) throw new HttpError('not_found', 'No such backup');
    await store.remove(backup);
    auditRepo(db).add({
      clubId: club.id,
      userId: auth.user.id,
      action: 'backup.deleted',
      detail: { fileName: backup.fileName },
      ip: req.ip,
    });
    res.status(204).end();
  });

  // The old site's RM 2.3 backups (L7, NR-12): an Admin enters the club's old cloud key, which
  // proves the backups are theirs. They join the club's backups, and the key becomes the club's
  // RM 2.3 key, so a laptop still set up with it keeps working.
  router.post('/club/backups/claim', async (req, res) => {
    const { club, auth } = requireClubRole(db, req, 'admin');
    const { key } = parseBody(ClaimSchema, req.body);
    const gate = claimLimit.hit(String(auth.user.id));
    if (!gate.allowed) {
      res.setHeader('Retry-After', String(Math.ceil(gate.retryAfterMs / 1000)));
      throw new HttpError('validation', 'Too many tries. Please wait an hour and try again.', {
        status: 429,
      });
    }
    const keyHash = hashClubKey(key);
    const keys = clubKeysRepo(db);
    const result = db.transaction(() => {
      // Key hashes stay unique after a key is revoked, so look at revoked keys too.
      const known = keys.findAny(keyHash);
      if (known && (known.clubId !== club.id || known.kind !== 'rm2-legacy')) {
        throw new HttpError('conflict', 'That key is already in use by another club.');
      }
      const live = known !== null && !known.revoked;
      const rows = oldBackupsRepo(db).unclaimedByKey(keyHash);
      if (!live && !rows.length) {
        throw new HttpError(
          'not_found',
          'No old backups were made with that key. Check the cloud key in RM 2.3’s settings.',
        );
      }
      const added = giveOldBackups(db, rows, club.id);
      // The club's own key from before, rotated away since: entering it brings it back.
      if (known && !live) keys.restore(known.id);
      else if (!live) {
        keys.replace({
          clubId: club.id,
          kind: 'rm2-legacy',
          keyHash,
          prefix: key.slice(0, 6),
          createdBy: auth.user.id,
        });
      }
      auditRepo(db).add({
        clubId: club.id,
        userId: auth.user.id,
        action: 'backup.claimed',
        detail: { count: added, keySet: !live },
        ip: req.ip,
      });
      return { added, keySet: !live };
    });
    // Like any RM 2.3 key change, every Admin is told: the key laptops used stopped working.
    if (result.keySet) {
      await notify(
        { mailer, log },
        membershipsRepo(db)
          .admins(club.id)
          .map((a) => a.email),
        templates.clubChanged({
          clubName: club.name,
          change: `The old site's backups were brought over, and the club's old RM 2.3 cloud key is its RM 2.3 key again (${key.slice(0, 6)}…); any other RM 2.3 key stopped working`,
          by: `${auth.user.name} <${auth.user.email}>`,
          link: urls.club(club.slug, '/admin'),
        }),
      );
    }
    res.json(result);
  });

  return router;
}
