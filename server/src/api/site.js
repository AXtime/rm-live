// SPDX-License-Identifier: AGPL-3.0-only
import { Router } from 'express';
import { HttpError } from './errors.js';

/**
 * `GET /site`: tells the web app which site it is on, so one build serves the platform and every
 * club. Clubs add their name, colours and seasons here as later chunks build them. Every answer
 * says where the running version's source is (AGPL section 13). A club's answer also gives the
 * platform's home page, for the header's way back to RM Live (a relative `/` stays on the club).
 * @param {{ version: string, sourceUrl: string, contactEmail?: string, platformHome?: string }} deps
 * @returns {import('express').Router}
 */
export function siteRouter({ version, sourceUrl, contactEmail = '', platformHome = '' }) {
  const router = Router();
  router.get('/site', (req, res) => {
    const tenant = req.tenant;
    res.set('Cache-Control', 'no-cache');
    const source = { url: sourceUrl, version };
    const contact = contactEmail || null;
    if (tenant?.kind === 'club') {
      const { name, slug, timeZone } = tenant.club;
      res.json({
        kind: 'club',
        club: { name, slug, timeZone },
        platformHome: platformHome || null,
        source,
        contact,
      });
      return;
    }
    if (tenant?.kind === 'unknown-club') {
      throw new HttpError('not_found', 'No club uses this address yet');
    }
    res.json({ kind: 'platform', name: 'RM Live', source, contact });
  });

  // Where the source is, on any host, including a club address nobody uses (whose /site is 404).
  router.get('/source', (_req, res) => {
    res.set('Cache-Control', 'no-cache');
    res.json({ url: sourceUrl, version });
  });
  return router;
}
