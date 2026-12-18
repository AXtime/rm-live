// SPDX-License-Identifier: AGPL-3.0-only
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { makeZip } from './zip.js';

// Made-up timer captures and event-day recordings shaped as RM writes them (L33). No real data.

/** An `.axtcap` (format 2): a header, two reads, a write and a marker. */
export const AXTCAP = [
  JSON.stringify({ format: 2, device: 'jacircuits-chrono', baud: 1200, splits: 0 }),
  JSON.stringify({ t: 0, b: Buffer.from('B1 123456\r').toString('base64') }),
  JSON.stringify({ t: 15, m: { kind: 'step', step: 'basics' } }),
  JSON.stringify({ t: 20, o: Buffer.from('ping').toString('base64') }),
  JSON.stringify({ t: 1200, b: Buffer.from('F1 654321\r').toString('base64') }),
  '',
].join('\n');

/** A guided timer test's zip, as RM's capture kit packs it. */
export const CAPTURE_ZIP = makeZip({
  'README.txt': 'A timer test recorded with AXti.me RM.',
  'cap-20261216-0101-jacircuits-chrono.axtcap': AXTCAP,
  'cap-20261216-0101-jacircuits-chrono.truth.json': '{"runs":[]}',
  'cap-20261216-0101-jacircuits-chrono.report.json': '{"steps":[]}',
});

/**
 * A small RM-like database: the tables live looks for, and a row.
 * @param {(db: DatabaseSync) => void} [more] Changes to make before it's read back.
 * @returns {Buffer}
 */
export function startDb(more) {
  const dir = mkdtempSync(path.join(tmpdir(), 'rmlive-startdb-'));
  try {
    const file = path.join(dir, 'start.db');
    const db = new DatabaseSync(file);
    db.exec(`CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, name TEXT);
      CREATE TABLE events (id INTEGER PRIMARY KEY, name TEXT);
      INSERT INTO schema_migrations VALUES (1, 'init');
      INSERT INTO events (name) VALUES ('Event 1');`);
    more?.(db);
    db.close();
    return readFileSync(file);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * An anonymized `.axtrec`, as RM's export writes it.
 * @param {Record<string, string | Buffer>} [changes] Entries to add or replace.
 */
export function axtrec(changes = {}) {
  return makeZip({
    'manifest.json': JSON.stringify({ format: 1, anonymized: true, inputs: 1 }),
    'start.db': startDb(),
    'inputs.jsonl': '{"n":1,"kind":"request","method":"POST"}\n',
    'end.json': '{"entries":[]}',
    ...changes,
  });
}

/** An event-day recording's zip. @param {Buffer} [rec] */
export const recordingZip = (rec = axtrec()) =>
  makeZip({ 'event-12-2026-12-17.axtrec': rec }, { store: true });
