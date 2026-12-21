// SPDX-License-Identifier: AGPL-3.0-only
import { Router } from 'express';
import { HttpError } from './errors.js';

/**
 * `GET /site`: tells the web app which site it is on, so one build serves the platform and every
 * club. A club's answer has its name, short name, website and national body, for the club home. Every answer
 * says where the running version's source is (AGPL section 13). A club's answer also gives the
 * platform's home page, for the header's way back to RM Live (a relative `/` stays on the club).
 * Every answer also gives the Turnstile site key when that check is on, so forms can draw it.
 * @param {{ version: string, sourceUrl: string, contactEmail?: string, platformHome?: string, humanCheckSiteKey?: string }} deps
 * @returns {import('express').Router}
 */
export function siteRouter({
  version,
  sourceUrl,
  contactEmail = '',
  platformHome = '',
  humanCheckSiteKey = '',
}) {
  const router = Router();
  router.get('/site', (req, res) => {
    const tenant = req.tenant;
    res.set('Cache-Control', 'no-cache');
    const source = { url: sourceUrl, version };
    const contact = contactEmail || null;
    const humanCheck = humanCheckSiteKey ? { siteKey: humanCheckSiteKey } : null;
    if (tenant?.kind === 'club') {
      const { name, slug, timeZone, shortName, website, nationalBody } = tenant.club;
      res.json({
        kind: 'club',
        // What the club home's masthead shows: all of it is on the club's public sign-up record.
        club: {
          name,
          slug,
          timeZone,
          shortName: shortName ?? '',
          website: website ?? null,
          nationalBody: nationalBody ?? null,
        },
        platformHome: platformHome || null,
        source,
        contact,
        humanCheck,
      });
      return;
    }
    if (tenant?.kind === 'unknown-club') {
      throw new HttpError('not_found', 'No club uses this address yet');
    }
    res.json({ kind: 'platform', name: 'RM Live', source, contact, humanCheck });
  });

  // Where the source is, on any host, including a club address nobody uses (whose /site is 404).
  router.get('/source', (_req, res) => {
    res.set('Cache-Control', 'no-cache');
    res.json({ url: sourceUrl, version });
  });
  return router;
}
