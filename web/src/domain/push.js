// SPDX-License-Identifier: AGPL-3.0-only

// Whether this browser can get notifications for followed drivers (A1), and what to tell the
// person when it can't yet.

/**
 * - `ready`: it can; tapping Follow asks for permission.
 * - `home-screen`: an iPhone or iPad in the browser. Apple only allows notifications for a site
 *   added to the Home Screen and opened from there (iOS 16.4 and later).
 * - `denied`: the person blocked notifications for this site; only the browser's settings undo it.
 * - `unsupported`: this browser has no web push.
 * @typedef {'ready' | 'home-screen' | 'denied' | 'unsupported'} PushSupport
 */

/**
 * @param {object} env What the browser offers (the real `window` and `navigator` in the app).
 * @param {string} env.userAgent
 * @param {number} env.maxTouchPoints
 * @param {boolean} env.hasServiceWorker
 * @param {boolean} env.hasPushManager
 * @param {NotificationPermission | null} env.permission Null without the Notification API.
 * @param {boolean} env.standalone Opened from the Home Screen.
 * @returns {PushSupport}
 */
export function pushSupport({
  userAgent,
  maxTouchPoints,
  hasServiceWorker,
  hasPushManager,
  permission,
  standalone,
}) {
  // iPadOS asks for desktop sites and names itself a Mac, but a Mac has no touch screen.
  const ios =
    /iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1);
  const capable = hasServiceWorker && hasPushManager && permission !== null;
  if (ios && !standalone && !capable) return 'home-screen';
  if (!capable) return 'unsupported';
  if (permission === 'denied') return 'denied';
  return 'ready';
}

/** What this browser offers, for pushSupport. */
export function browserPushEnv() {
  const nav = /** @type {Navigator & { standalone?: boolean }} */ (navigator);
  return {
    userAgent: nav.userAgent,
    maxTouchPoints: nav.maxTouchPoints ?? 0,
    hasServiceWorker: 'serviceWorker' in nav,
    hasPushManager: 'PushManager' in window,
    permission: 'Notification' in window ? Notification.permission : null,
    standalone:
      nav.standalone === true || window.matchMedia?.('(display-mode: standalone)').matches === true,
  };
}
