// SPDX-License-Identifier: AGPL-3.0-only

// The site admin's Accounts tab (L24): which accounts each filter shows.

/** @typedef {import('../api/siteAdmin.js').SiteUser} SiteUser */

/** The filters, in the order the page shows them. */
export const ACCOUNT_FILTERS = /** @type {const} */ ([
  { id: 'all', label: 'All' },
  { id: 'siteAdmins', label: 'Site admins' },
  { id: 'unconfirmed', label: 'Email not confirmed' },
  { id: 'disabled', label: 'Disabled' },
  { id: 'oldSite', label: 'Old site, not back yet' },
]);

/** @typedef {(typeof ACCOUNT_FILTERS)[number]['id']} AccountFilter */

/** @type {Record<AccountFilter, (u: SiteUser) => boolean>} */
const MATCHES = {
  all: () => true,
  siteAdmins: (u) => u.isSiteAdmin,
  // Old-site accounts that haven't come back are their own filter, so they don't bury the
  // people who signed up here and lost the email.
  unconfirmed: (u) => u.emailVerifiedAt == null && !u.oldSite,
  disabled: (u) => u.disabled,
  oldSite: (u) => u.oldSite && u.emailVerifiedAt == null,
};

/**
 * The accounts a filter and a search show.
 * @param {SiteUser[]} users
 * @param {AccountFilter} filter
 * @param {string} [search] Part of a name or address.
 * @returns {SiteUser[]}
 */
export function filterAccounts(users, filter, search = '') {
  const match = MATCHES[filter] ?? MATCHES.all;
  const s = search.trim().toLowerCase();
  return users.filter((u) => match(u) && (!s || `${u.name} ${u.email}`.toLowerCase().includes(s)));
}

/**
 * How many accounts each filter shows, for the counts beside them.
 * @param {SiteUser[]} users
 * @returns {Record<AccountFilter, number>}
 */
export function countAccounts(users) {
  return /** @type {Record<AccountFilter, number>} */ (
    Object.fromEntries(ACCOUNT_FILTERS.map((f) => [f.id, users.filter(MATCHES[f.id]).length]))
  );
}

/**
 * Words for one history entry on an account's page.
 * @param {string} action
 */
export function actionLabel(action) {
  return ACTION_LABELS[action] ?? action;
}

/** @type {Record<string, string>} */
const ACTION_LABELS = {
  'user.disabled': 'Account disabled',
  'user.enabled': 'Account enabled',
  'user.site_admin': 'Made a site admin',
  'user.not_site_admin': 'No longer a site admin',
  'user.reset_sent': 'Password-reset link sent',
  'user.verification_sent': 'Verification email sent',
  'user.signed_out': 'Signed out everywhere',
  'user.email_change_sent': 'New email address asked for',
  'user.email_changed': 'Email address changed',
  'user.deleted': 'Account deleted',
};
