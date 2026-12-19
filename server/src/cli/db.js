// SPDX-License-Identifier: AGPL-3.0-only
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { loadBackupKey } from '../backups/crypto.js';
import { loadConfig } from '../config.js';
import { DB_FILE_NAME, openDatabase } from '../db/sqlite.js';
import { backupDatabase, fetchDatabaseBackup } from '../ops/dbBackup.js';
import { createStorage } from '../storage/storage.js';
import { siteAdminCommand } from './siteAdmin.js';

const USAGE = `Usage:
  npm run db -- backup             Copy the database to file storage now (as the nightly job does)
  npm run db -- fetch <YYYY-MM-DD> <file>
                                   Download that day's copy, decrypted, to <file> (a new file)
  npm run db -- site-admin <email> [--name <name>]
                                   Make that account a site admin (for the first one; after
                                   that, site admins do it on the site admin page). With no
                                   account yet, or its email not confirmed, prints a one-time
                                   link to set its password
  npm run db -- site-admin <email> --remove
                                   Take site admin away (to undo a mistake)
  npm run db -- site-admins        List the site admins

Uses the same settings as the server (data/rmlive.config.json and RMLIVE_* variables).`;

/**
 * @param {string[]} args
 * @param {{ env?: Record<string, string | undefined>, cwd?: string, out?: (s: string) => void }} [options]
 * @returns {Promise<number>} Exit code.
 */
export async function run(
  args,
  { env = process.env, cwd = process.cwd(), out = console.log } = {},
) {
  const config = loadConfig({ env, cwd });
  const storage = createStorage(config);
  const key = loadBackupKey(config);
  const [command, day, file] = args;
  if (command === 'backup') {
    const db = openDatabase(path.join(config.dataDir, DB_FILE_NAME));
    try {
      const saved = await backupDatabase({ db, storage, key, dataDir: config.dataDir });
      out(`Saved ${saved.key} (${saved.bytes} bytes)`);
      return 0;
    } finally {
      db.close();
    }
  }
  if (command === 'site-admin' || command === 'site-admins') {
    const db = openDatabase(path.join(config.dataDir, DB_FILE_NAME));
    try {
      const list = command === 'site-admins';
      if (list && args.length > 1) {
        out(USAGE);
        return 2;
      }
      const code = siteAdminCommand({ db, config, args: args.slice(1), list, out });
      if (code === 2) out(`\n${USAGE}`);
      return code;
    } finally {
      db.close();
    }
  }
  if (command === 'fetch' && /^\d{4}-\d{2}-\d{2}$/.test(day ?? '') && file) {
    const data = await fetchDatabaseBackup({ storage, key }, day);
    if (!data) {
      out(`No copy for ${day}`);
      return 1;
    }
    // `wx` never writes over a file, and checks in the same step as it writes.
    try {
      writeFileSync(file, data, { mode: 0o600, flag: 'wx' });
    } catch (err) {
      if (/** @type {any} */ (err)?.code !== 'EEXIST') throw err;
      out(`${file} already exists; choose a new file name`);
      return 1;
    }
    out(`Wrote ${file} (${data.length} bytes). See docs/deploy.md to restore it.`);
    return 0;
  }
  out(USAGE);
  return 2;
}

if (import.meta.main) process.exitCode = await run(process.argv.slice(2));
