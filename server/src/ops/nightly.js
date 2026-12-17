// SPDX-License-Identifier: AGPL-3.0-only

import { fileRemovalsRepo } from '../db/repos/fileRemovals.js';
import { nightlyRunsRepo } from '../db/repos/nightlyRuns.js';
import { photosRepo, UNUSED_FILE_GRACE_MS } from '../db/repos/photos.js';
import { usersRepo } from '../db/repos/users.js';
import { notify } from '../mail/notify.js';
import { removePendingFiles } from '../storage/removals.js';
import { certificateExpiry } from './certCheck.js';
import { backupDatabase } from './dbBackup.js';

const DAY = 24 * 60 * 60 * 1000;

/** Logged on start and every night while nobody would get the site admins' emails (L17). */
export const NO_SITE_ADMIN =
  'There is no site admin, so nobody is told about clubs waiting for approval or nightly problems. Make one: npm run db -- site-admin <email>';

/** Warn site admins when the certificate has fewer days than this left. */
export const CERT_WARN_DAYS = 14;

/**
 * The night's jobs (L10): copy the database to file storage, and check the site's certificate.
 * A failure is logged and emailed to the site admins; it never stops the server.
 * @param {object} deps
 * @param {import('../db/sqlite.js').Db} deps.db
 * @param {import('../storage/storage.js').Storage} deps.storage
 * @param {import('../storage/storage.js').Storage | null} [deps.photoFiles] The photo storage (L18).
 * @param {Buffer} deps.key
 * @param {string} deps.dataDir
 * @param {import('../mail/mailer.js').Mailer} deps.mailer
 * @param {import('../log.js').Logger} deps.log
 * @param {string | null} deps.certHost The platform host to check, or null to skip (plain HTTP).
 * @param {(host: string) => Promise<Date>} [deps.expiry] For tests.
 * @param {() => number} [deps.clock]
 * @returns {Promise<string[]>} The problems found, also emailed.
 */
export async function runNightly({
  db,
  storage,
  photoFiles = null,
  key,
  dataDir,
  mailer,
  log,
  certHost,
  expiry = certificateExpiry,
  clock = Date.now,
}) {
  /** @type {string[]} */
  const problems = [];
  const startedAt = clock();
  /** @type {{ key: string, bytes: number } | null} */
  let copy = null;
  try {
    const { key: where, bytes } = await backupDatabase({ db, storage, key, dataDir, clock });
    copy = { key: where, bytes };
    log.info('Database copied to file storage', { key: where, bytes });
  } catch (err) {
    log.error('Nightly database copy failed', { err });
    problems.push(`The nightly database copy failed: ${err instanceof Error ? err.message : err}`);
  }
  if (photoFiles) {
    try {
      // Photo files no photo uses any more (L20): RM removed the photo, or sent a file whose
      // record never came. Queued here, removed just below.
      const dropped = dropUnusedPhotoFiles(db, clock);
      if (dropped) log.info('Unused photo files dropped', { files: dropped });
    } catch (err) {
      log.error('Dropping unused photo files failed', { err });
    }
  }
  try {
    // Files a club deletion or merge couldn't remove at the time (L9), and the photo files above.
    const { failed } = await removePendingFiles({ db, storage, photoFiles, log });
    if (failed) problems.push(`${failed} files could not be removed from file storage.`);
  } catch (err) {
    log.error('Retrying file removals failed', { err });
  }
  if (certHost) {
    try {
      const ends = await expiry(certHost);
      const days = Math.floor((ends.getTime() - clock()) / DAY);
      if (days < CERT_WARN_DAYS) {
        problems.push(
          `The certificate for ${certHost} expires in ${days} days (${ends.toISOString()}). Check that whatever serves it (Cloudflare or Caddy) is renewing it.`,
        );
      }
    } catch (err) {
      problems.push(
        `Could not check the certificate for ${certHost}: ${err instanceof Error ? err.message : err}`,
      );
    }
  }
  // Kept for the site admin's Overview (L23); a failure here never stops the night's mail.
  try {
    nightlyRunsRepo(db).add({
      startedAt,
      finishedAt: clock(),
      copyKey: copy?.key ?? null,
      copyBytes: copy?.bytes ?? null,
      problems,
    });
  } catch (err) {
    log.error('Recording the nightly run failed', { err });
  }
  const siteAdmins = usersRepo(db).siteAdminEmails();
  if (!siteAdmins.length) log.warn(NO_SITE_ADMIN);
  if (problems.length) {
    log.warn('Nightly checks found problems', { problems });
    await notify({ mailer, log }, siteAdmins, {
      kind: 'nightlyProblems',
      subject: 'RM Live: nightly checks need a look',
      text: `${problems.map((p) => `- ${p}`).join('\n')}\n\n— RM Live`,
    });
  }
  return problems;
}

/**
 * Drop the photo files no photo record uses, sent more than a week ago, and queue them for
 * removal (L20).
 * @param {import('../db/sqlite.js').Db} db
 * @param {() => number} clock
 * @returns {number} How many.
 */
export function dropUnusedPhotoFiles(db, clock) {
  let total = 0;
  for (;;) {
    const keys = db.transaction(() => {
      const dropped = photosRepo(db).dropUnused(clock() - UNUSED_FILE_GRACE_MS, 500);
      fileRemovalsRepo(db).add(dropped);
      return dropped;
    });
    total += keys.length;
    if (keys.length < 500) return total;
  }
}

/**
 * Run `job` every day at `hourUtc`:00 UTC. Returns a function that stops it.
 * @param {number} hourUtc
 * @param {() => Promise<unknown>} job
 * @param {() => number} [clock]
 */
export function everyDayAt(hourUtc, job, clock = Date.now) {
  /** @type {NodeJS.Timeout | undefined} */
  let timer;
  const next = () => {
    const now = clock();
    const at = new Date(now);
    at.setUTCHours(hourUtc, 0, 0, 0);
    if (at.getTime() <= now) at.setTime(at.getTime() + DAY);
    timer = setTimeout(async () => {
      await job().catch(() => {});
      next();
    }, at.getTime() - now);
    timer.unref();
  };
  next();
  return () => clearTimeout(timer);
}
