// SPDX-License-Identifier: AGPL-3.0-only
import { defineStore } from 'pinia';
import { ApiError } from '../api/client.js';
import { getSite, getSource } from '../api/site.js';

/**
 * The site this page is on, from the host name: the platform (live.axti.me) or a club
 * (<slug>.axti.me). Loaded once before the router starts, so routes can depend on it.
 */
export const useSiteStore = defineStore('site', {
  state: () => ({
    /** @type {'loading' | 'platform' | 'club' | 'no-club' | 'error'} */
    kind: /** @type {'loading' | 'platform' | 'club' | 'no-club' | 'error'} */ ('loading'),
    /** @type {{ name: string, slug: string, timeZone?: string, shortName?: string, website?: string | null, nationalBody?: string | null } | null} */
    club: null,
    /** Where the running version's source is published (AGPL section 13). */
    /** @type {{ url: string, version: string } | null} */
    source: null,
    /** Where to write about one's data, if the site set one. */
    /** @type {string | null} */
    contact: null,
    /** On a club's site, the platform's home page (live.axti.me), for the header's way back. */
    /** @type {string | null} */
    platformHome: null,
    /** The Turnstile site key when sign-up, log in and reset forms use that check, else null. */
    /** @type {string | null} */
    humanCheckSiteKey: null,
  }),
  actions: {
    async load() {
      try {
        const site = await getSite();
        this.source = site.source ?? null;
        this.contact = site.contact ?? null;
        this.humanCheckSiteKey = site.humanCheck?.siteKey ?? null;
        if (site.kind === 'club') {
          this.club = site.club;
          this.platformHome = site.platformHome ?? null;
          this.kind = 'club';
        } else {
          this.kind = 'platform';
        }
      } catch (err) {
        this.kind = err instanceof ApiError && err.status === 404 ? 'no-club' : 'error';
        // The footer's source link must still point at this server's configured source.
        this.source = await getSource().catch(() => null);
      }
    },
  },
});
