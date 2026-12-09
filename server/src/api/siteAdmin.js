// SPDX-License-Identifier: AGPL-3.0-only
import { Router } from 'express';
import { mustBePlatform } from '../auth/clubAccess.js';
import { mustAuth, requireSiteAdmin } from '../auth/middleware.js';
import { approvalsRepo } from '../db/repos/approvals.js';
import { auditRepo } from '../db/repos/audit.js';
import { clubsRepo } from '../db/repos/clubs.js';
import { usersRepo } from '../db/repos/users.js';
import { notify } from '../mail/notify.js';
import * as templates from '../mail/templates.js';
import { HttpError } from './errors.js';
import { DecisionSchema, IdParamSchema } from './schemas/clubs.js';
import { parseBody } from './validate.js';

/**
 * The site admin's queue of clubs waiting for approval (NR-02). The rest of site admin comes in
 * L9.
 *
 * @param {object} deps
 * @param {import('../db/sqlite.js').Db} deps.db
 * @param {import('../mail/mailer.js').Mailer} deps.mailer
 * @param {import('./clubs.js').Urls} deps.urls
 * @param {import('../clubs/directory.js').ClubDirectory} deps.directory
 * @param {import('../log.js').Logger} deps.log
 * @returns {import('express').Router}
 */
export function siteAdminRouter({ db, mailer, urls, directory, log }) {
  const router = Router();
  const approvals = approvalsRepo(db);
  const clubs = clubsRepo(db);
  const users = usersRepo(db);
  const audit = auditRepo(db);

  router.get('/admin/approvals', requireSiteAdmin, (req, res) => {
    mustBePlatform(req);
    res.setHeader('Cache-Control', 'no-store');
    res.json({ approvals: approvals.listOpen() });
  });

  // Approving puts the club live; rejecting deletes it and frees its address.
  router.post('/admin/approvals/:id', requireSiteAdmin, async (req, res) => {
    mustBePlatform(req);
    const auth = mustAuth(req);
    const id = parseBody(IdParamSchema, req.params.id);
    const { decision } = parseBody(DecisionSchema, req.body);
    const { club, creator } = db.transaction(() => {
      const approval = approvals.getById(id);
      if (!approval) throw new HttpError('not_found', 'No such approval');
      if (!approvals.decide(id, decision, auth.user.id)) {
        throw new HttpError('conflict', 'That club was already decided');
      }
      const club = /** @type {import('../db/repos/clubs.js').Club} */ (
        clubs.getById(approval.clubId)
      );
      const creator = club.createdBy == null ? null : users.getById(club.createdBy);
      const detail = { name: club.name, slug: club.slug, reason: approval.reason };
      if (decision === 'approved') {
        clubs.setStatus(club.id, 'active');
        audit.add({
          clubId: club.id,
          userId: auth.user.id,
          action: 'club.approved',
          detail,
          ip: req.ip,
        });
      } else {
        clubs.remove(club.id);
        audit.add({
          clubId: null,
          userId: auth.user.id,
          action: 'club.rejected',
          detail,
          ip: req.ip,
        });
      }
      return { club, creator };
    });
    directory.refresh();
    log.info(`Club ${decision}`, { slug: club.slug });
    if (creator) {
      await notify(
        { mailer, log },
        [creator.email],
        decision === 'approved'
          ? templates.clubApproved({
              name: creator.name,
              clubName: club.name,
              link: urls.club(club.slug, '/admin'),
            })
          : templates.clubRejected({ name: creator.name, clubName: club.name }),
      );
    }
    res.json({ ok: true });
  });

  return router;
}
