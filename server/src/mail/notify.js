// SPDX-License-Identifier: AGPL-3.0-only

/**
 * Send notices that must not fail the request that caused them (the change already happened).
 * Failures are logged.
 * @param {{ mailer: import('./mailer.js').Mailer, log: import('../log.js').Logger }} deps
 * @param {string[]} recipients
 * @param {{ subject: string, text: string, kind?: string }} mail
 */
export async function notify({ mailer, log }, recipients, mail) {
  for (const to of new Set(recipients)) {
    try {
      await mailer.send({ to, ...mail });
    } catch (err) {
      log.warn('Notice not sent', { err, subject: mail.subject });
    }
  }
}
