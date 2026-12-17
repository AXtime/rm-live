// SPDX-License-Identifier: AGPL-3.0-only

/** Nightly runs older than this are forgotten. */
const KEEP_MS = 60 * 24 * 60 * 60 * 1000;

/**
 * One night's jobs (L23).
 * @typedef {object} NightlyRun
 * @property {number} startedAt
 * @property {number} finishedAt
 * @property {string | null} copyKey Where the database copy went, or null when it failed.
 * @property {number | null} copyBytes
 * @property {string[]} problems
 */

/** @param {Record<string, any>} row @returns {NightlyRun} */
function toRun(row) {
  return {
    startedAt: Number(row.started_at),
    finishedAt: Number(row.finished_at),
    copyKey: row.copy_key == null ? null : String(row.copy_key),
    copyBytes: row.copy_bytes == null ? null : Number(row.copy_bytes),
    problems: JSON.parse(String(row.problems)),
  };
}

/** @param {import('../sqlite.js').Db} db */
export function nightlyRunsRepo(db) {
  return {
    /** Record a run and forget the ones older than 60 days. @param {NightlyRun} run */
    add(run) {
      db.prepare(
        `INSERT INTO nightly_runs (started_at, finished_at, copy_key, copy_bytes, problems)
         VALUES (?, ?, ?, ?, ?)`,
      ).run(
        run.startedAt,
        run.finishedAt,
        run.copyKey,
        run.copyBytes,
        JSON.stringify(run.problems),
      );
      db.prepare('DELETE FROM nightly_runs WHERE started_at < ?').run(run.startedAt - KEEP_MS);
    },

    /** @returns {NightlyRun | null} The latest run. */
    last() {
      const row = db
        .prepare(
          `SELECT started_at, finished_at, copy_key, copy_bytes, problems FROM nightly_runs
           ORDER BY started_at DESC, id DESC LIMIT 1`,
        )
        .get();
      return row ? toRun(row) : null;
    },

    /**
     * The latest runs, newest first (the Storage tab, L26).
     * @param {number} [limit]
     * @returns {NightlyRun[]}
     */
    recent(limit = 14) {
      return db
        .prepare(
          `SELECT started_at, finished_at, copy_key, copy_bytes, problems FROM nightly_runs
           ORDER BY started_at DESC, id DESC LIMIT ?`,
        )
        .all(limit)
        .map(toRun);
    },

    /** @returns {NightlyRun | null} The latest run whose database copy worked. */
    lastCopy() {
      const row = db
        .prepare(
          `SELECT started_at, finished_at, copy_key, copy_bytes, problems FROM nightly_runs
           WHERE copy_key IS NOT NULL ORDER BY started_at DESC, id DESC LIMIT 1`,
        )
        .get();
      return row ? toRun(row) : null;
    },
  };
}
