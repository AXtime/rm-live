// SPDX-License-Identifier: GPL-3.0-only
import { defineStore } from 'pinia';
import { ApiError } from '../api/client.js';
import { getSite } from '../api/site.js';

/**
 * The site this page is on, from the host name: the platform (live.axti.me) or a club
 * (<slug>.axti.me). Loaded once before the router starts, so routes can depend on it.
 */
export const useSiteStore = defineStore('site', {
  state: () => ({
    /** @type {'loading' | 'platform' | 'club' | 'no-club' | 'error'} */
    kind: /** @type {'loading' | 'platform' | 'club' | 'no-club' | 'error'} */ ('loading'),
    /** @type {{ name: string, slug: string } | null} */
    club: null,
  }),
  actions: {
    async load() {
      try {
        const site = await getSite();
        if (site.kind === 'club') {
          this.club = site.club;
          this.kind = 'club';
        } else {
          this.kind = 'platform';
        }
      } catch (err) {
        this.kind = err instanceof ApiError && err.status === 404 ? 'no-club' : 'error';
      }
    },
  },
});
