// SPDX-License-Identifier: AGPL-3.0-only
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { mustBePlatform } from '../auth/clubAccess.js';
import { requireSiteAdmin } from '../auth/middleware.js';
import { KEEP_MAIL_MS, mailSendsRepo } from '../db/repos/mailSends.js';
import { HttpError } from './errors.js';

const DAY = 24 * 60 * 60 * 1000;

/**
 * The site admin's Mail tab (L27): how mail goes out (SES status: sandbox or production, the
 * day's quota, sending on or paused) and what went out in the last 90 days. Chris, 2026-12-15:
 * nothing more on this page for now.
 *
 * @param {object} deps
 * @param {import('../db/sqlite.js').Db} deps.db
 * @param {'log' | 'memory' | 'ses'} deps.transport
 * @param {(() => Promise<import('../mail/sesAccount.js').SesAccount>) | null} deps.sesAccount
 * @param {import('../log.js').Logger} deps.log
 * @returns {import('express').Router}
 */
export function siteMailRouter({ db, transport, sesAccount, log }) {
  const router = Router();
  const sends = mailSendsRepo(db);
  /** SES is asked at most once a minute, however often the page is opened. */
  /** @type {{ at: number, value: Promise<{ account: any, error: string | null }> } | null} */
  let cached = null;

  const limit = rateLimit({
    windowMs: 60 * 1000,
    limit: 30,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, _res, next) =>
      next(new HttpError('validation', 'Too many requests. Wait a minute.', { status: 429 })),
  });

  /** SES's answer, asked at most once a minute: pages loading together share one request. */
  function sesStatus() {
    if (transport !== 'ses' || !sesAccount) return Promise.resolve(null);
    const now = db.clock();
    if (cached && now - cached.at < 60 * 1000) return cached.value;
    cached = { at: now, value: readSes() };
    return cached.value;
  }

  async function readSes() {
    let value;
    try {
      value = { account: await sesAccount(), error: null };
    } catch (err) {
      const name = err instanceof Error ? err.name : 'Error';
      log.warn('SES status not read', { err });
      value = {
        account: null,
        error:
          name === 'AccessDeniedException'
            ? 'RM Live may not read the SES account. Add ses:GetAccount to the sending user’s policy.'
            : `SES did not answer (${name}).`,
      };
    }
    return value;
  }

  router.get('/admin/mail', limit, requireSiteAdmin, async (req, res) => {
    mustBePlatform(req);
    const now = db.clock();
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      transport,
      ses: await sesStatus(),
      keepDays: KEEP_MAIL_MS / DAY,
      byKind: sends.byKind(now - KEEP_MAIL_MS),
      byDay: sends.byDay(now - 14 * DAY),
    });
  });

  return router;
}
