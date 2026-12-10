// SPDX-License-Identifier: AGPL-3.0-only
import path from 'node:path';
import { parseArgs } from 'node:util';
import { loadBackupKey } from '../backups/crypto.js';
import { importOldBackups } from '../backups/oldBackups.js';
import { loadConfig } from '../config.js';
import { migrate } from '../db/migrate.js';
import { DB_FILE_NAME, openDatabase } from '../db/sqlite.js';
import { createStorage } from '../storage/storage.js';

// Bring the old site's RM 2.3 cloud backups into RM Live (L7, NR-12). Copy the old bucket to a
// folder first, then:
//   npm run import:old-backups -- <folder> [--dry-run]
// It uses the same settings as the server (data folder, file storage, backup key), and can run
// while the server does. Running it again only adds files it hasn't seen.

const USAGE = 'Usage: npm run import:old-backups -- <folder> [--dry-run]';

/**
 * @param {string[]} argv
 * @param {{ env?: Record<string, string | undefined>, cwd?: string, out?: (line: string) => void }} [options]
 * @returns {Promise<number>} The exit code.
 */
export async function main(
  argv,
  { env = process.env, cwd = process.cwd(), out = console.log } = {},
) {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      options: { 'dry-run': { type: 'boolean' } },
      allowPositionals: true,
    });
  } catch (err) {
    out(`${/** @type {Error} */ (err).message}\n${USAGE}`);
    return 2;
  }
  if (parsed.positionals.length !== 1) {
    out(USAGE);
    return 2;
  }
  const dir = path.resolve(cwd, parsed.positionals[0]);
  const dryRun = parsed.values['dry-run'] === true;
  const config = loadConfig({ env, cwd });
  const db = openDatabase(path.join(config.dataDir, DB_FILE_NAME));
  try {
    migrate(db);
    const summary = await importOldBackups({
      db,
      storage: createStorage(config),
      key: loadBackupKey(config),
      dir,
      dryRun,
      report: out,
    });
    for (const s of summary.skipped) out(`Skipped ${s.file}: ${s.reason}`);
    out(
      `${dryRun ? 'Would import' : 'Imported'} ${summary.imported} backups (${summary.attached} given to clubs that had claimed them, ${summary.withoutKey} with no cloud key inside). ${summary.already} were imported before; ${summary.skipped.length} skipped.`,
    );
    return 0;
  } finally {
    db.close();
  }
}

if (import.meta.main) process.exitCode = await main(process.argv.slice(2));
