// SPDX-License-Identifier: AGPL-3.0-only

/** Sends are kept this long (Chris, 2026-12-15). */
export const KEEP_MAIL_MS = 90 * 24 * 60 * 60 * 1000;

/**
 * The 90-day log of mail sent (L27): which template, when, and whether it went. Never an address,
 * subject or body.
 * @param {import('../sqlite.js').Db} db
 */
export function mailSendsRepo(db) {
  return {
    /** @param {{ kind: string, ok: boolean, error?: string | null }} s */
    add(s) {
      db.prepare('INSERT INTO mail_sends (sent_at, kind, ok, error) VALUES (?, ?, ?, ?)').run(
        db.clock(),
        s.kind,
        s.ok ? 1 : 0,
        s.error ?? null,
      );
    },

    /** Forget sends older than 90 days. @param {number} now @returns {number} */
    purge(now) {
      return Number(
        db.prepare('DELETE FROM mail_sends WHERE sent_at < ?').run(now - KEEP_MAIL_MS).changes,
      );
    },

    /**
     * Per kind since a time: how many went, how many failed, the last send and the last error.
     * @param {number} since
     * @returns {{ kind: string, sent: number, failed: number, lastAt: number, lastError: string | null }[]}
     */
    byKind(since) {
      return db
        .prepare(
          `SELECT kind, SUM(ok) AS sent, SUM(1 - ok) AS failed, MAX(sent_at) AS last_at,
             (SELECT error FROM mail_sends f WHERE f.kind = m.kind AND f.ok = 0 AND f.sent_at >= ?
               ORDER BY f.sent_at DESC, f.id DESC LIMIT 1) AS last_error
           FROM mail_sends m WHERE sent_at >= ? GROUP BY kind ORDER BY last_at DESC`,
        )
        .all(since, since)
        .map((row) => ({
          kind: String(row.kind),
          sent: Number(row.sent),
          failed: Number(row.failed),
          lastAt: Number(row.last_at),
          lastError: row.last_error == null ? null : String(row.last_error),
        }));
    },

    /**
     * Sends per day since a time, for a small chart of the last weeks.
     * @param {number} since
     * @returns {{ day: string, sent: number, failed: number }[]}
     */
    byDay(since) {
      return db
        .prepare(
          `SELECT date(sent_at / 1000, 'unixepoch') AS day, SUM(ok) AS sent, SUM(1 - ok) AS failed
           FROM mail_sends WHERE sent_at >= ? GROUP BY day ORDER BY day`,
        )
        .all(since)
        .map((row) => ({
          day: String(row.day),
          sent: Number(row.sent),
          failed: Number(row.failed),
        }));
    },
  };
}
