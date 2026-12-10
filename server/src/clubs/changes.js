// SPDX-License-Identifier: AGPL-3.0-only
import { auditRepo } from '../db/repos/audit.js';
import { membershipsRepo } from '../db/repos/memberships.js';
import { notify } from '../mail/notify.js';
import * as templates from '../mail/templates.js';

/**
 * Record a change to a club in its history and email every Admin about it (NR-03). Call after
 * the change is committed; mail failures are logged, never thrown.
 * @param {object} deps
 * @param {import('../db/sqlite.js').Db} deps.db
 * @param {import('../mail/mailer.js').Mailer} deps.mailer
 * @param {import('../api/clubs.js').Urls} deps.urls
 * @param {import('../log.js').Logger} deps.log
 * @param {object} change
 * @param {import('../tenant/host.js').TenantClub} change.club
 * @param {import('../db/repos/users.js').User} change.actor
 * @param {string} change.action Audit action, like `event.deleted`.
 * @param {Record<string, unknown>} [change.detail]
 * @param {string} change.summary One line for the email.
 * @param {string | null} [change.ip]
 * @param {boolean} [change.audited] The history row is already written (inside the change's
 *   transaction); only email.
 */
export async function recordClubChange({ db, mailer, urls, log }, change) {
  if (!change.audited) {
    auditRepo(db).add({
      clubId: change.club.id,
      userId: change.actor.id,
      action: change.action,
      detail: change.detail ?? {},
      ip: change.ip ?? null,
    });
  }
  await notify(
    { mailer, log },
    membershipsRepo(db)
      .admins(change.club.id)
      .map((a) => a.email),
    templates.clubChanged({
      clubName: change.club.name,
      change: change.summary,
      by: `${change.actor.name} <${change.actor.email}>`,
      link: urls.club(change.club.slug, '/admin'),
    }),
  );
}
