// SPDX-License-Identifier: AGPL-3.0-only
import { existsSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { loadBackupKey } from '../backups/crypto.js';
import { loadConfig } from '../config.js';
import { auditRepo } from '../db/repos/audit.js';
import { usersRepo } from '../db/repos/users.js';
import { DB_FILE_NAME, openDatabase } from '../db/sqlite.js';
import { backupDatabase, fetchDatabaseBackup } from '../ops/dbBackup.js';
import { createStorage } from '../storage/storage.js';

const USAGE = `Usage:
  npm run db -- backup             Copy the database to file storage now (as the nightly job does)
  npm run db -- fetch <YYYY-MM-DD> <file>
                                   Download that day's copy, decrypted, to <file> (a new file)
  npm run db -- site-admin <email> Make that account a site admin (for the first one; after
                                   that, site admins do it on the site admin page)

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
  if (command === 'site-admin' && day) {
    const db = openDatabase(path.join(config.dataDir, DB_FILE_NAME));
    try {
      const users = usersRepo(db);
      const user = users.getByEmail(day);
      if (!user || user.emailVerifiedAt == null || user.disabled) {
        out(`No verified, enabled account uses ${day}; sign up on the site first`);
        return 1;
      }
      users.setSiteAdmin(user.id, true);
      auditRepo(db).add({
        clubId: null,
        userId: null,
        action: 'user.site_admin',
        detail: { name: user.name, email: user.email, by: 'command line' },
      });
      out(`${user.email} is a site admin`);
      return 0;
    } finally {
      db.close();
    }
  }
  if (command === 'fetch' && /^\d{4}-\d{2}-\d{2}$/.test(day ?? '') && file) {
    if (existsSync(file)) {
      out(`${file} already exists; choose a new file name`);
      return 1;
    }
    const data = await fetchDatabaseBackup({ storage, key }, day);
    if (!data) {
      out(`No copy for ${day}`);
      return 1;
    }
    writeFileSync(file, data, { mode: 0o600, flag: 'wx' });
    out(`Wrote ${file} (${data.length} bytes). See docs/deploy.md to restore it.`);
    return 0;
  }
  out(USAGE);
  return 2;
}

if (import.meta.main) process.exitCode = await run(process.argv.slice(2));
