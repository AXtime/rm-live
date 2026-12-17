// SPDX-License-Identifier: AGPL-3.0-only
import { mailSendsRepo } from '../db/repos/mailSends.js';

/**
 * The mailer, with every send noted in the 90-day log (L27): the template's kind and whether
 * it went. A failure to note never stops the mail.
 * @param {import('./mailer.js').Mailer} mailer
 * @param {import('../db/sqlite.js').Db} db
 * @param {import('../log.js').Logger} log
 * @returns {import('./mailer.js').Mailer}
 */
export function withSendLog(mailer, db, log) {
  const sends = mailSendsRepo(db);
  /** @param {{ kind: string, ok: boolean, error?: string | null }} s */
  const note = (s) => {
    try {
      sends.add(s);
    } catch (err) {
      log.warn('Mail send not logged', { err });
    }
  };
  return {
    ...mailer,
    async send(mail) {
      const kind = mail.kind ?? 'other';
      try {
        await mailer.send(mail);
      } catch (err) {
        // The error's name only (SES: MessageRejected, Throttling…): its message may hold the
        // address.
        note({ kind, ok: false, error: err instanceof Error ? err.name : 'Error' });
        throw err;
      }
      note({ kind, ok: true });
    },
  };
}
