// SPDX-License-Identifier: AGPL-3.0-only
import { get } from './client.js';

/**
 * Which site this page is on: the platform, or one club's subdomain.
 * @typedef {{ url: string, version: string }} Source
 * @returns {Promise<({ kind: 'platform', name: string } | { kind: 'club', club: { name: string, slug: string }, platformHome?: string | null }) & { source?: Source, contact?: string | null, humanCheck?: { siteKey: string } | null }>}
 */
export const getSite = () => get('/site');

/** Where the running version's source is published. @returns {Promise<Source>} */
export const getSource = () => get('/source');
