// SPDX-License-Identifier: AGPL-3.0-only
// RM Live's service worker: shows notifications for followed drivers (A1). It caches nothing, so
// the pages always come from the server as they do without it.

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  /** @type {{ title?: string, body?: string, url?: string, tag?: string }} */
  let message = {};
  try {
    message = event.data ? event.data.json() : {};
  } catch {
    message = { body: event.data ? event.data.text() : '' };
  }
  // Every push must show a notification (browsers require it of web push).
  event.waitUntil(
    self.registration.showNotification(message.title || 'RM Live', {
      body: message.body || '',
      tag: message.tag || undefined,
      // A follow-up (more cones, a DNF) replaces the run's first notification, and alerts again.
      renotify: Boolean(message.tag),
      icon: '/icon-192.png',
      badge: '/favicon-96x96.png',
      data: { url: sameOrigin(message.url) },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = sameOrigin(event.notification.data?.url);
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const open = windows.find((w) => new URL(w.url).pathname === new URL(url).pathname);
      if (open) return open.focus();
      return self.clients.openWindow(url);
    })(),
  );
});

/** Only ever open a page of this site; anything else opens its home page. */
function sameOrigin(url) {
  try {
    const target = new URL(url, self.location.origin);
    if (target.origin === self.location.origin) return target.href;
  } catch {
    // Not a URL: fall through.
  }
  return `${self.location.origin}/`;
}
