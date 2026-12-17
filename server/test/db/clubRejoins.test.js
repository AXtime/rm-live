// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { copyFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { listMigrations, MIGRATIONS_DIR, migrate } from '../../src/db/migrate.js';
import { testDb } from '../helpers/db.js';
import { tempDir } from '../helpers/tmp.js';

// Migration 024 (L11): in a club already claimed from the old site, the other Admins the import
// made leave its people and wait to rejoin. People who joined after the claim stay.

test('a club claimed before the upgrade keeps only its claimer and later people', (t) => {
  let now = 1000;
  const db = testDb(t, { migrated: false, clock: () => now });
  const before = tempDir(t);
  for (const m of listMigrations().filter((m) => m.version < 24)) {
    const name = path.basename(m.file);
    copyFileSync(path.join(MIGRATIONS_DIR, name), path.join(before, name));
  }
  migrate(db, { dir: before });

  const user = (/** @type {string} */ email) =>
    Number(
      db
        .prepare(
          `INSERT INTO users (email, name, password_hash, is_site_admin, created_at, updated_at)
           VALUES (?, ?, 'x', 0, 0, 0)`,
        )
        .run(email, email).lastInsertRowid,
    );
  const club = (/** @type {string} */ slug, /** @type {number} */ unclaimed) =>
    Number(
      db
        .prepare(
          `INSERT INTO clubs (slug, name, short_name, time_zone, status, name_key, short_name_key,
             created_at, updated_at, unclaimed) VALUES (?, ?, ?, 'UTC', 'active', ?, ?, 0, 0, ?)`,
        )
        .run(slug, slug, slug, slug, slug, unclaimed).lastInsertRowid,
    );
  const member = (/** @type {number} */ c, /** @type {number} */ u, /** @type {number} */ at) =>
    db
      .prepare(
        `INSERT INTO memberships (club_id, user_id, role, created_at, updated_at)
         VALUES (?, ?, 'admin', ?, ?)`,
      )
      .run(c, u, at, at);

  const [oldA, oldB, claimer, later] = ['a@x.test', 'b@x.test', 'c@x.test', 'd@x.test'].map(user);
  const claimed = club('claimed', 0);
  const waiting = club('waiting', 1);
  const left = club('left', 0);
  // The import made two Admins of each club at 100.
  for (const c of [claimed, waiting]) {
    member(c, oldA, 100);
    member(c, oldB, 100);
  }
  // One of them claimed `claimed` at 200 (by key, after the claimer signed up), and someone was
  // invited at 300.
  member(claimed, claimer, 200);
  db.prepare(
    `INSERT INTO audit_log (club_id, user_id, action, created_at) VALUES (?, ?, 'club.claimed', 200)`,
  ).run(claimed, claimer);
  member(claimed, later, 300);
  // In `left`, the claimer has since left: its old Admins run it and stay.
  member(left, oldA, 100);
  db.prepare(
    `INSERT INTO audit_log (club_id, user_id, action, created_at) VALUES (?, ?, 'club.claimed', 200)`,
  ).run(left, claimer);

  now = 5000;
  migrate(db);
  const people = (/** @type {number} */ c) =>
    db
      .prepare('SELECT user_id FROM memberships WHERE club_id = ? ORDER BY user_id')
      .all(c)
      .map((r) => Number(r.user_id));
  assert.deepEqual(people(claimed), [claimer, later]);
  assert.deepEqual(
    db
      .prepare(
        'SELECT club_id, user_id, role, asked_at, answered_at FROM club_rejoins ORDER BY user_id',
      )
      .all()
      .map((r) => ({ ...r })),
    [
      { club_id: claimed, user_id: oldA, role: 'admin', asked_at: null, answered_at: null },
      { club_id: claimed, user_id: oldB, role: 'admin', asked_at: null, answered_at: null },
    ],
  );
  // A club still waiting to be claimed keeps its old Admins: they are the ones who may claim it.
  assert.deepEqual(people(waiting), [oldA, oldB]);
  // A club whose claimer has gone keeps its Admins, so it isn't left with none.
  assert.deepEqual(people(left), [oldA]);
});
