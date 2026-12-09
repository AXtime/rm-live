// SPDX-License-Identifier: GPL-3.0-only
import { get } from './client.js';

/**
 * Which site this page is on: the platform, or one club's subdomain.
 * @returns {Promise<{ kind: 'platform', name: string } | { kind: 'club', club: { name: string, slug: string } }>}
 */
export const getSite = () => get('/site');
