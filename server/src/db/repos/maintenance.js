// SPDX-License-Identifier: AGPL-3.0-only

/**
 * Write a consistent copy of the whole database to `file` (which must not exist), while the
 * server keeps running (L10 nightly backup).
 * @param {import('../sqlite.js').Db} db
 * @param {string} file
 */
export function copyDatabaseTo(db, file) {
  db.prepare('VACUUM INTO ?').run(file);
}
