// SPDX-License-Identifier: AGPL-3.0-only
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { mustBePlatform } from '../auth/clubAccess.js';
import { mustAuth, requireSiteAdmin } from '../auth/middleware.js';
import { auditRepo } from '../db/repos/audit.js';
import { nightlyRunsRepo } from '../db/repos/nightlyRuns.js';
import { siteStorageRepo } from '../db/repos/siteStorage.js';
import { KEEP_DAYS } from '../ops/dbBackup.js';
import { removePendingFiles } from '../storage/removals.js';
import { HttpError } from './errors.js';

/**
 * The site admin's Storage tab (L26): space per club and in all, against the photo quotas; the
 * nightly database copies; files waiting to be removed, with a button to try now; and which
 * clubs show results from the old site. Nothing here downloads data (Chris, 2026-12-15: the
 * database copy stays on the command line).
 *
 * @param {object} deps
 * @param {import('../db/sqlite.js').Db} deps.db
 * @param {import('../storage/storage.js').Storage | null | undefined} deps.storage
 * @param {import('../storage/storage.js').Storage | null} deps.photoFiles
 * @param {number} deps.photoQuotaBytes
 * @param {number | null} deps.photoBackupQuotaBytes
 * @param {import('../log.js').Logger} deps.log
 * @returns {import('express').Router}
 */
export function siteStorageRouter({
  db,
  storage,
  photoFiles,
  photoQuotaBytes,
  photoBackupQuotaBytes,
  log,
}) {
  const router = Router();
  const repo = siteStorageRepo(db);

  const limit = rateLimit({
    windowMs: 60 * 1000,
    limit: 30,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, _res, next) =>
      next(new HttpError('validation', 'Too many requests. Wait a minute.', { status: 429 })),
  });

  router.get('/admin/storage', limit, requireSiteAdmin, (req, res) => {
    mustBePlatform(req);
    const clubs = repo.perClub();
    const sum = (/** @type {'backupBytes' | 'photoBytes' | 'photoBackupBytes' | 'backups'} */ k) =>
      clubs.reduce((n, c) => n + c[k], 0);
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      totals: {
        backups: sum('backups'),
        backupBytes: sum('backupBytes'),
        photoBytes: sum('photoBytes'),
        photoBackupBytes: sum('photoBackupBytes'),
      },
      quotas: { photoBytes: photoQuotaBytes, photoBackupBytes: photoBackupQuotaBytes },
      clubs,
      copies: {
        keepDays: KEEP_DAYS,
        runs: nightlyRunsRepo(db)
          .recent(14)
          .map((r) => ({
            startedAt: r.startedAt,
            finishedAt: r.finishedAt,
            copied: r.copyKey != null,
            copyBytes: r.copyBytes,
            problems: r.problems,
          })),
      },
      removals: repo.removals(),
      visibility: repo.visibility(),
    });
  });

  // Try the files waiting to be removed now, rather than at night.
  router.post('/admin/storage/removals/retry', limit, requireSiteAdmin, async (req, res) => {
    mustBePlatform(req);
    const auth = mustAuth(req);
    const result = await removePendingFiles({ db, storage, photoFiles, log });
    auditRepo(db).add({
      clubId: null,
      userId: auth.user.id,
      action: 'storage.removals_retried',
      detail: result,
      ip: req.ip ?? null,
    });
    res.json({ ...result, waiting: repo.removals().count });
  });

  return router;
}
