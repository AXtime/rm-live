// SPDX-License-Identifier: AGPL-3.0-only
import { createRouter, createWebHistory } from 'vue-router';
import { useAuthStore } from './stores/auth.js';
import { useSiteStore } from './stores/site.js';

/**
 * One build serves the platform (live.axti.me) and every club (<slug>.axti.me). The home route
 * shows the page for whichever site this is; club and platform routes are added by later chunks.
 * `meta.auth`: 'required' sends a logged-out visitor to the login page; 'guest' sends a logged-in
 * one to their account.
 * @type {import('vue-router').RouteRecordRaw[]}
 */
export const routes = [
  {
    path: '/',
    name: 'home',
    component: () => import('./views/HomeView.vue'),
    meta: { layout: 'public' },
  },
  {
    path: '/login',
    name: 'login',
    component: () => import('./views/auth/LoginView.vue'),
    meta: { layout: 'public', auth: 'guest', title: 'Log in' },
  },
  {
    path: '/signup',
    name: 'signup',
    component: () => import('./views/auth/SignupView.vue'),
    meta: { layout: 'public', auth: 'guest', title: 'Create an account' },
  },
  {
    path: '/verify',
    name: 'verify-email',
    component: () => import('./views/auth/VerifyView.vue'),
    meta: { layout: 'public', title: 'Confirm your email' },
  },
  {
    path: '/forgot-password',
    name: 'forgot-password',
    component: () => import('./views/auth/ForgotPasswordView.vue'),
    // Open to logged-in people too: an unconfirmed account may need it (from the confirm page).
    meta: { layout: 'public', title: 'Reset your password' },
  },
  {
    path: '/reset-password',
    name: 'reset-password',
    component: () => import('./views/auth/ResetPasswordView.vue'),
    meta: { layout: 'public', title: 'Choose a new password' },
  },
  {
    path: '/account',
    name: 'account',
    component: () => import('./views/auth/AccountView.vue'),
    meta: { layout: 'public', auth: 'required', title: 'Your account' },
  },
  {
    // Claim your old account and club (L11): the two ways in when logged out, then the steps.
    path: '/claim',
    name: 'claim',
    component: () => import('./views/claim/ClaimView.vue'),
    meta: { layout: 'public', auth: 'optional', site: 'platform', title: 'Claim your old club' },
  },
  // Where claiming used to be: older links and emails.
  { path: '/clubs/claim', redirect: (to) => ({ path: '/claim', query: to.query }) },
  {
    path: '/clubs/new',
    name: 'register-club',
    component: () => import('./views/clubs/RegisterClubView.vue'),
    meta: { layout: 'public', auth: 'required', site: 'platform', title: 'Register a club' },
  },
  {
    // RM opens this with its pairing code (L13).
    path: '/link/:code',
    name: 'link-rm',
    component: () => import('./views/link/LinkView.vue'),
    // Logged-out visitors see what they are connecting and the ways to log in or sign up.
    meta: { layout: 'public', auth: 'optional', site: 'platform', title: 'Connect RM' },
  },
  {
    path: '/admin',
    name: 'admin',
    component: () => import('./views/admin/AdminView.vue'),
    meta: { layout: 'admin', auth: 'required', title: 'Admin' },
  },
  // The site admin area's other tabs (L23), on live.axti.me only. /admin itself is its Overview.
  ...['clubs', 'accounts', 'storage', 'mail', 'history'].map((section) => ({
    path: `/admin/${section}`,
    name: `site-admin-${section}`,
    component: () => import('./views/admin/SiteAdminArea.vue'),
    props: { section },
    meta: { layout: 'admin', auth: 'required', site: 'platform', title: 'Site admin' },
  })),
  // One club (L25), under the Clubs tab.
  {
    path: '/admin/clubs/:slug([a-z0-9-]{3,30})',
    name: 'site-admin-club',
    component: () => import('./views/admin/SiteAdminArea.vue'),
    props: (/** @type {import('vue-router').RouteLocationNormalized} */ route) => ({
      section: 'clubs',
      clubSlug: String(route.params.slug),
    }),
    meta: { layout: 'admin', auth: 'required', site: 'platform', title: 'Site admin' },
  },
  // One account (L24), under the Accounts tab.
  {
    path: '/admin/accounts/:id(\\d+)',
    name: 'site-admin-account',
    component: () => import('./views/admin/SiteAdminArea.vue'),
    props: (/** @type {import('vue-router').RouteLocationNormalized} */ route) => ({
      section: 'accounts',
      accountId: Number(route.params.id),
    }),
    meta: { layout: 'admin', auth: 'required', site: 'platform', title: 'Site admin' },
  },
  // Links in club emails (/admin/people) open the club's admin page; approval emails
  // (/admin/approvals) open the site admin's Clubs tab, where the queue is.
  { path: '/admin/people', redirect: '/admin' },
  { path: '/admin/approvals', redirect: '/admin/clubs' },
  {
    path: '/embed/e/:pathId',
    name: 'embed-event',
    component: () => import('./views/embed/EmbedRoute.vue'),
    meta: { layout: 'embed', site: 'club', title: 'Live results' },
  },
  {
    path: '/embed',
    name: 'embed',
    component: () => import('./views/embed/EmbedRoute.vue'),
    meta: { layout: 'embed', site: 'club', title: 'Live results' },
  },
  {
    path: '/results',
    name: 'results',
    component: () => import('./views/results/ResultsListView.vue'),
    meta: { layout: 'public', title: 'Posted results' },
  },
  {
    path: '/results/:id',
    name: 'report',
    component: () => import('./views/results/ReportView.vue'),
    meta: { layout: 'public', site: 'club', title: 'Results' },
  },
  {
    path: '/standings/:year(\\d{4})?',
    name: 'standings',
    component: () => import('./views/standings/StandingsView.vue'),
    meta: { layout: 'public', site: 'club', title: 'Season standings' },
  },
  {
    path: '/e/:pathId',
    name: 'event',
    component: () => import('./views/event/EventRoute.vue'),
    meta: { layout: 'public', site: 'club', title: 'Live results' },
  },
  {
    path: '/handoff',
    name: 'handoff',
    component: () => import('./views/club/HandoffView.vue'),
    meta: { layout: 'public', site: 'club', title: 'Logging in' },
  },
  {
    path: '/invite',
    name: 'invite',
    component: () => import('./views/club/InviteView.vue'),
    meta: { layout: 'public', site: 'club', title: 'Invitation' },
  },
  {
    path: '/privacy',
    name: 'privacy',
    component: () => import('./views/PrivacyView.vue'),
    meta: { layout: 'public', title: 'Privacy' },
  },
  {
    path: '/unsubscribe',
    name: 'unsubscribe',
    component: () => import('./views/UnsubscribeView.vue'),
    meta: { layout: 'public', site: 'platform', title: 'Unsubscribe' },
  },
  {
    path: '/:pathMatch(.*)*',
    name: 'not-found',
    component: () => import('./views/NotFoundView.vue'),
    meta: { layout: 'public' },
  },
];

/**
 * Where to go after logging in: only a path on this site, never another origin.
 * @param {unknown} next The `next` query value.
 * @param {string} [fallback] Where to go when `next` is missing or not safe.
 * @returns {string}
 */
export function safeNext(next, fallback = '/account') {
  if (typeof next !== 'string' || !next.startsWith('/') || next.startsWith('//')) return fallback;
  if (next.includes('\\')) return fallback;
  return next;
}

export const router = createRouter({ history: createWebHistory(), routes });

router.beforeEach(async (to) => {
  // Only embed pages may sit in another site's frame: anything else opens in a new tab.
  if (window.self !== window.top && to.meta.layout !== 'embed') {
    window.open(to.fullPath, '_blank', 'noopener');
    return false;
  }
  // Pages for one kind of site show as not found on the other.
  if (to.meta.site && to.meta.site !== useSiteStore().kind) {
    return { name: 'not-found', params: { pathMatch: to.path.slice(1).split('/') }, replace: true };
  }
  if (!to.meta.auth) return true;
  const auth = useAuthStore();
  await auth.ensureLoaded();
  if (to.meta.auth === 'required' && !auth.loggedIn) {
    return { name: 'login', query: { next: to.fullPath } };
  }
  // Already logged in (an email link opened where the account is): go where it leads.
  if (to.meta.auth === 'guest' && auth.loggedIn) return safeNext(to.query.next);
  return true;
});

router.afterEach((to) => {
  const title = typeof to.meta.title === 'string' ? to.meta.title : '';
  document.title = title ? `${title} · RM Live` : 'RM Live';
});
