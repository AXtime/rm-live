// SPDX-License-Identifier: GPL-3.0-only
import { Router } from 'express';
import { HttpError } from './errors.js';

/**
 * `GET /site`: tells the web app which site it is on, so one build serves the platform and every
 * club. Clubs add their name, colours and seasons here as later chunks build them.
 * @returns {import('express').Router}
 */
export function siteRouter() {
  const router = Router();
  router.get('/site', (req, res) => {
    const tenant = req.tenant;
    res.set('Cache-Control', 'no-cache');
    if (tenant?.kind === 'club') {
      res.json({ kind: 'club', club: { name: tenant.club.name, slug: tenant.club.slug } });
      return;
    }
    if (tenant?.kind === 'unknown-club') {
      throw new HttpError('not_found', 'No club uses this address yet');
    }
    res.json({ kind: 'platform', name: 'RM Live' });
  });
  return router;
}
