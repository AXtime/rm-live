// SPDX-License-Identifier: AGPL-3.0-only
import { createHash, randomBytes } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { hashClubKey } from '../clubs/keys.js';
import { backupsRepo } from '../db/repos/backups.js';
import { clubKeysRepo } from '../db/repos/clubKeys.js';
import { oldBackupsRepo } from '../db/repos/oldBackups.js';
import { encrypt } from './crypto.js';
import { RM2_BACKUP_NAME } from './store.js';
import { readZipEntry } from './zip.js';

// The RM 2.3 cloud backups from the old site (L7, NR-12, D-01). The importer files each zip
// under a hash of the cloud key inside it; a club claims its history by entering that key.
// Keys are never stored or logged, only their hash.

/**
 * Documents in an RM 2.3 export file: a JSON array, one object, or one object per line.
 * @param {string} text
 * @returns {Record<string, unknown>[]}
 */
export function exportDocs(text) {
  const body = text.replace(/^﻿/, '').trim();
  if (!body) return [];
  try {
    const parsed = JSON.parse(body);
    return (Array.isArray(parsed) ? parsed : [parsed]).filter(
      (d) => d !== null && typeof d === 'object',
    );
  } catch {
    return body
      .split(/\r?\n/)
      .filter((line) => line.trim())
      .map((line) => JSON.parse(line));
  }
}

/**
 * What the importer needs from inside an RM 2.3 backup: the club's cloud key (RM keeps it on
 * the club, `clubs.json`; `settings.json` is checked too) and the club's name.
 * @param {Buffer} zip
 * @returns {{ cloudKey: string | null, clubName: string }}
 */
export function readOldBackup(zip) {
  let cloudKey = null;
  let clubName = '';
  let exports = 0;
  for (const file of ['clubs.json', 'settings.json']) {
    const bytes = readZipEntry(zip, file);
    if (!bytes) continue;
    exports++;
    for (const doc of exportDocs(bytes.toString('utf8'))) {
      if (!clubName && file === 'clubs.json' && typeof doc.name === 'string') {
        clubName = doc.name.trim().slice(0, 200);
      }
      if (!cloudKey && typeof doc.cloudKey === 'string' && doc.cloudKey.trim()) {
        cloudKey = doc.cloudKey.trim();
      }
    }
  }
  if (!exports) throw new Error('no clubs.json or settings.json inside, so not an RM 2.3 backup');
  return { cloudKey, clubName };
}

/**
 * When RM made a backup, from its file name (RM 2.3 wrote the laptop's local time; read as UTC).
 * @param {string} stamp `YYYY-MM-DD-HH-MM-SS`
 */
function madeAtFrom(stamp) {
  const [y, mo, d, h, mi, s] = stamp.split('-').map(Number);
  return Date.UTC(y, mo - 1, d, h, mi, s);
}

/**
 * Give old backups to a club: each becomes one of the club's backups, sharing the stored file,
 * and keeps the time RM made it. One the club already has by file name is left as it is. Call
 * inside a transaction.
 * @param {import('../db/sqlite.js').Db} db
 * @param {import('../db/repos/oldBackups.js').OldBackup[]} rows
 * @param {number} clubId
 * @returns {number} How many were added.
 */
export function giveOldBackups(db, rows, clubId) {
  const backups = backupsRepo(db);
  const old = oldBackupsRepo(db);
  let added = 0;
  for (const row of rows) {
    if (!backups.byFileName(clubId, row.fileName)) {
      backups.insert({
        id: randomBytes(9).toString('base64url'),
        clubId,
        format: 'rm2',
        label: row.label,
        fileName: row.fileName,
        size: row.size,
        sha256: row.sha256,
        storageKey: row.storageKey,
        createdAt: row.madeAt,
      });
      added++;
    }
    old.markClaimed(row.id, clubId);
  }
  return added;
}

/**
 * Every `.zip` under a folder, with the folder it is in relative to the root (the old bucket's
 * layout is `<old club id>/<file>.zip`).
 * @param {string} root
 * @returns {Promise<{ file: string, folder: string }[]>}
 */
async function findZips(root) {
  const entries = await readdir(root, { recursive: true, withFileTypes: true });
  return entries
    .filter((e) => e.isFile() && e.name.toLowerCase().endsWith('.zip'))
    .map((e) => {
      const file = path.join(e.parentPath, e.name);
      return { file, folder: path.relative(root, e.parentPath).split(path.sep).join('/') };
    })
    .sort((a, b) => a.file.localeCompare(b.file));
}

/**
 * @typedef {object} ImportSummary
 * @property {number} imported New files stored.
 * @property {number} attached Of those, how many went straight to a club that had claimed the key.
 * @property {number} already Files imported before.
 * @property {number} withoutKey New files with no cloud key inside (only the site admin can
 *   give them to a club).
 * @property {{ file: string, reason: string }[]} skipped Files left out, and why.
 */

/**
 * Import RM 2.3 backup zips from a folder (a copy of the old bucket). Safe to run again: files
 * already imported are skipped. A zip whose key a club has already claimed goes straight to it.
 * @param {object} deps
 * @param {import('../db/sqlite.js').Db} deps.db
 * @param {import('../storage/storage.js').Storage} deps.storage
 * @param {Buffer} deps.key The backup encryption key.
 * @param {string} deps.dir
 * @param {boolean} [deps.dryRun] Read and report, store nothing.
 * @param {(line: string) => void} [deps.report] Progress, one line per file.
 * @returns {Promise<ImportSummary>}
 */
export async function importOldBackups({ db, storage, key, dir, dryRun = false, report }) {
  const old = oldBackupsRepo(db);
  const keys = clubKeysRepo(db);
  /** @type {ImportSummary} */
  const summary = { imported: 0, attached: 0, already: 0, withoutKey: 0, skipped: [] };
  for (const { file, folder } of await findZips(dir)) {
    const name = path.basename(file);
    const shown = folder ? `${folder}/${name}` : name;
    const match = RM2_BACKUP_NAME.exec(name);
    if (!match) {
      summary.skipped.push({ file: shown, reason: 'not an RM 2.3 backup file name' });
      continue;
    }
    let data;
    try {
      data = await readFile(file);
    } catch (err) {
      summary.skipped.push({
        file: shown,
        reason: `can't read: ${/** @type {Error} */ (err).message}`,
      });
      continue;
    }
    const sha256 = createHash('sha256').update(data).digest('hex');
    if (old.has(sha256)) {
      summary.already++;
      continue;
    }
    let found;
    try {
      found = readOldBackup(data);
    } catch (err) {
      summary.skipped.push({
        file: shown,
        reason: `unreadable: ${/** @type {Error} */ (err).message}`,
      });
      continue;
    }
    const keyHash = found.cloudKey ? hashClubKey(found.cloudKey) : null;
    /** The club that has claimed this key, if any: asked again inside the transaction below. */
    const claimedBy = () => {
      const owner = keyHash ? keys.findLive(keyHash) : null;
      return owner?.kind === 'rm2-legacy' ? owner.clubId : null;
    };
    if (!keyHash) summary.withoutKey++;
    summary.imported++;
    const describe = `${shown}${found.clubName ? ` (${found.clubName})` : ''}${keyHash ? '' : ', no cloud key inside'}`;
    if (dryRun) {
      const club = claimedBy();
      if (club !== null) summary.attached++;
      report?.(`Would import ${describe}${club !== null ? ', given to its club' : ''}`);
      continue;
    }

    const storageKey = `backups/old/${randomBytes(12).toString('base64url')}.bin`;
    await storage.put(storageKey, encrypt(key, data), { contentType: 'application/octet-stream' });
    let given = false;
    try {
      given = db.transaction(() => {
        const row = old.insert({
          id: randomBytes(9).toString('base64url'),
          keyHash,
          oldClubId: folder.slice(0, 100),
          clubName: found.clubName,
          label: match[1],
          fileName: name,
          size: data.length,
          sha256,
          storageKey,
          madeAt: madeAtFrom(match[2]),
        });
        const club = claimedBy();
        if (club !== null) giveOldBackups(db, [row], club);
        return club !== null;
      });
    } catch (err) {
      await storage.remove(storageKey).catch(() => {});
      throw err;
    }
    if (given) summary.attached++;
    report?.(`Imported ${describe}${given ? ', given to its club' : ''}`);
  }
  return summary;
}

/**
 * An Admin's club takes the RM 2.3 backups made with this old cloud key (L7), and the key
 * becomes the club's RM 2.3 key unless it has it already. Call inside a transaction.
 * @param {import('../db/sqlite.js').Db} db
 * @param {{ clubId: number, keyHash: string, prefix: string, userId: number }} claim
 * @returns {{ status: 'ok', added: number, keySet: boolean } | { status: 'other_club' } | { status: 'unknown' }}
 *   `other_club`: the key belongs to another club; `unknown`: no backups or key match it.
 */
export function claimOldBackupsByKey(db, { clubId, keyHash, prefix, userId }) {
  const keys = clubKeysRepo(db);
  // Key hashes stay unique after a key is revoked, so look at revoked keys too.
  const known = keys.findAny(keyHash);
  if (known && (known.clubId !== clubId || known.kind !== 'rm2-legacy')) {
    return { status: 'other_club' };
  }
  const live = known !== null && !known.revoked;
  const rows = oldBackupsRepo(db).unclaimedByKey(keyHash);
  if (!live && !rows.length) return { status: 'unknown' };
  const added = giveOldBackups(db, rows, clubId);
  // The club's own key from before, rotated away since: entering it brings it back. One a site
  // admin stopped (leaked, L25) stays stopped; the club still gets its backups.
  if (known?.stopped) return { status: 'ok', added, keySet: false };
  if (known && !live) keys.restore(known.id);
  else if (!live) {
    keys.replace({ clubId, kind: 'rm2-legacy', keyHash, prefix, createdBy: userId });
  }
  return { status: 'ok', added, keySet: !live };
}
