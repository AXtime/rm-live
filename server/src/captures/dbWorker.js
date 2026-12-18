// SPDX-License-Identifier: AGPL-3.0-only
import { DatabaseSync } from 'node:sqlite';
import { parentPort, workerData } from 'node:worker_threads';

// Checks and copies a recording's start.db off the main thread (L33): SQLite's check and
// VACUUM INTO are synchronous and can take a while on a large database, and every club's live
// results share the main thread. Started by check.js `rewriteDatabase`, one per database.

/**
 * Opens `source` read-only in defensive mode, checks it is a sound RM database, and copies it to
 * `target` with VACUUM INTO. Throws an Error a person can read.
 * @param {string} source
 * @param {string} target
 */
function checkAndCopy(source, target) {
  let db;
  try {
    db = new DatabaseSync(source, { readOnly: true });
  } catch {
    throw new Error('start.db is not an SQLite database');
  }
  try {
    // Newer Node has the switch; the pragmas below cover the rest on Node 24.
    /** @type {any} */ (db).enableDefensive?.(true);
    db.exec('PRAGMA trusted_schema = OFF; PRAGMA cell_size_check = ON;');
    let check;
    try {
      check = db.prepare('PRAGMA quick_check').all();
    } catch {
      throw new Error('start.db is damaged');
    }
    if (check.length !== 1 || Object.values(check[0] ?? {})[0] !== 'ok') {
      throw new Error('start.db is damaged');
    }
    const schema = db.prepare('SELECT type, name, sql FROM sqlite_schema').all();
    const tables = new Set(schema.filter((r) => r.type === 'table').map((r) => String(r.name)));
    if (!tables.has('schema_migrations') || !tables.has('events')) {
      throw new Error('start.db is not an RM database');
    }
    if (schema.some((r) => /^\s*CREATE\s+VIRTUAL\s/i.test(String(r.sql ?? '')))) {
      throw new Error('start.db has tables RM never makes');
    }
    try {
      db.prepare('VACUUM INTO ?').run(target);
    } catch {
      throw new Error('start.db is damaged');
    }
  } finally {
    db.close();
  }
}

try {
  checkAndCopy(workerData.source, workerData.target);
  parentPort?.postMessage({ ok: true });
} catch (err) {
  parentPort?.postMessage({ ok: false, message: /** @type {Error} */ (err).message });
}
