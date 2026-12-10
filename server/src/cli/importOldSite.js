// SPDX-License-Identifier: AGPL-3.0-only
import { existsSync, rmSync } from 'node:fs';
import path from 'node:path';
import { loadConfig } from '../config.js';
import { migrate } from '../db/migrate.js';
import { copyDatabaseTo } from '../db/repos/maintenance.js';
import { DB_FILE_NAME, openDatabase } from '../db/sqlite.js';
import { createLogger } from '../log.js';
import { importOldSite } from '../oldSite/import.js';
import { createStorage } from '../storage/storage.js';

const USAGE = `Usage: npm run import:old-site -- <dump folder> [--dry-run]

Brings in the old live.axti.me's database from a mongodump folder (clubs.bson, events.bson,
participants.bson, runs.bson, resultfiles.bson, users.bson). Uses the server's settings. Run
again, it adds only what's new. Nothing imported is public until its club is claimed and an
Admin chooses to show it. --dry-run works on a copy of the database and stores no files.`;

/**
 * @param {string[]} args
 * @param {{ env?: Record<string, string | undefined>, cwd?: string, out?: (s: string) => void }} [options]
 * @returns {Promise<number>} Exit code.
 */
export async function main(
  args,
  { env = process.env, cwd = process.cwd(), out = console.log } = {},
) {
  const dryRun = args.includes('--dry-run');
  const [dir] = args.filter((a) => a !== '--dry-run');
  if (!dir || !existsSync(path.join(dir, 'clubs.bson'))) {
    out(USAGE);
    return 2;
  }
  const config = loadConfig({ env, cwd });
  const log = createLogger({ level: 'warn', stdout: null });
  const live = path.join(config.dataDir, DB_FILE_NAME);
  const copy = path.join(config.dataDir, `old-site-dry-run-${process.pid}.db`);
  let dbPath = live;
  if (dryRun) {
    // The live database is only read, never migrated: the copy is migrated instead. With no
    // database yet, the dry run starts from an empty one.
    if (existsSync(live)) {
      const source = openDatabase(live, { readOnly: true });
      try {
        copyDatabaseTo(source, copy);
      } finally {
        source.close();
      }
    }
    dbPath = copy;
  }
  const db = openDatabase(dbPath);
  try {
    migrate(db, { log });
    /** @type {import('../storage/storage.js').Storage} */
    const storage = dryRun
      ? { put: async () => {}, get: async () => null, remove: async () => {} }
      : createStorage(config);
    const summary = await importOldSite({ db, storage, dir, report: out });
    for (const s of summary.skipped) out(`Skipped ${s.what}: ${s.reason}`);
    out(dryRun ? 'Dry run: nothing was changed.' : 'Done.');
    return 0;
  } finally {
    db.close();
    log.close();
    if (dryRun) for (const f of [copy, `${copy}-wal`, `${copy}-shm`]) rmSync(f, { force: true });
  }
}

if (import.meta.main) process.exitCode = await main(process.argv.slice(2));
