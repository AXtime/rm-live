// SPDX-License-Identifier: AGPL-3.0-only

// Names no club can take as its subdomain (see the club subdomain plan). Checked when a club
// picks or changes its slug, and never served as a club.

/** Platform and service names. */
const PLATFORM = [
  'www',
  'live',
  'app',
  'api',
  'admin',
  'auth',
  'login',
  'signup',
  'account',
  'billing',
  'cloud',
  'backup',
  'sync',
  // Public photo files (L18): photos.axti.me is the photo bucket's address.
  'photos',
  'ingest',
  'ws',
  'socket',
  'static',
  'assets',
  'cdn',
  'img',
  'files',
  'status',
  'docs',
  'help',
  'support',
  'blog',
  'news',
  'about',
  'rm',
  'axtime',
  'demo',
  'reports',
  'embed',
  'clubs',
];

/** Environment names. */
const ENVIRONMENTS = ['dev', 'test', 'staging', 'beta', 'preview', 'local'];

/** Mail and DNS names. */
const MAIL_DNS = [
  'mail',
  'smtp',
  'imap',
  'pop',
  'mx',
  'ns1',
  'ns2',
  'autodiscover',
  'autoconfig',
  'webmail',
];

/** Every reserved slug. */
export const RESERVED_SLUGS = Object.freeze(new Set([...PLATFORM, ...ENVIRONMENTS, ...MAIL_DNS]));

/**
 * Hosts on the base domain that serve the platform site (sign-up, club directory, site admin)
 * rather than a club: the bare domain, `live.` and `www.`.
 */
export const PLATFORM_LABELS = Object.freeze(new Set(['live', 'www']));
