// SPDX-License-Identifier: AGPL-3.0-only
import { generateRequestDetails } from 'web-push';

// Sending web push (RFC 8030) with VAPID (RFC 8292) and encrypted payloads (RFC 8291). The
// web-push library builds the request (keys, encryption, signed headers); we send it with fetch,
// so there is no proxy agent and the timeout is ours. No third-party service sits in between:
// each message goes straight to the push service of the browser that subscribed.

/**
 * The browsers' own push services. A subscription is only accepted, and a message only sent,
 * when its endpoint is one of them, so nobody can make this server send requests elsewhere.
 * Chrome, Android, Brave, Opera and Samsung Internet use FCM; Firefox uses Mozilla's; Safari
 * (macOS, and iOS from a Home Screen web app) uses Apple's; Edge uses Windows Push.
 */
const PUSH_HOSTS = [
  /^fcm\.googleapis\.com$/,
  /^android\.googleapis\.com$/,
  /^([a-z0-9-]+\.)*push\.services\.mozilla\.com$/,
  /^([a-z0-9-]+\.)*push\.apple\.com$/,
  /^([a-z0-9-]+\.)*notify\.windows\.com$/,
];

/**
 * Whether a subscription endpoint belongs to a browser push service: https, the default port,
 * no user info, and a known host.
 * @param {string} endpoint
 */
export function isPushServiceEndpoint(endpoint) {
  let url;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  return (
    url.protocol === 'https:' &&
    url.port === '' &&
    url.username === '' &&
    url.password === '' &&
    PUSH_HOSTS.some((re) => re.test(url.hostname))
  );
}

/** Notifications older than this aren't worth showing: the push service drops them. */
const TTL_SECONDS = 15 * 60;

/**
 * Where a message goes.
 * @typedef {object} PushTarget
 * @property {string} endpoint
 * @property {string} p256dh
 * @property {string} auth
 */

/**
 * What the notifier sends with. `gone` means the subscription no longer exists (the person
 * turned notifications off or cleared the site's data): the device is forgotten.
 * @typedef {object} PushSender
 * @property {string} publicKey The VAPID public key browsers subscribe with.
 * @property {(endpoint: string) => boolean} allows Whether a subscription endpoint is accepted.
 * @property {(target: PushTarget, payload: Record<string, unknown>, topic?: string) => Promise<'sent' | 'gone' | 'failed'>} send
 */

/**
 * @param {object} deps
 * @param {{ publicKey: string, privateKey: string }} deps.keys VAPID keys (base64url).
 * @param {string} deps.subject `mailto:` or `https:` contact the push services can reach.
 * @param {import('../log.js').Logger} deps.log
 * @param {typeof fetch} [deps.fetch]
 * @param {number} [deps.timeoutMs]
 * @returns {PushSender}
 */
export function createWebPushSender({
  keys,
  subject,
  log,
  fetch: doFetch = globalThis.fetch,
  timeoutMs = 10_000,
}) {
  const vapidDetails = { subject, publicKey: keys.publicKey, privateKey: keys.privateKey };
  return {
    publicKey: keys.publicKey,
    allows: isPushServiceEndpoint,
    async send(target, payload, topic) {
      if (!isPushServiceEndpoint(target.endpoint)) return 'gone';
      const details = generateRequestDetails(
        { endpoint: target.endpoint, keys: { p256dh: target.p256dh, auth: target.auth } },
        JSON.stringify(payload),
        { vapidDetails, TTL: TTL_SECONDS, urgency: 'high', ...(topic ? { topic } : {}) },
      );
      /** @type {Record<string, string>} */
      const headers = {};
      for (const [name, value] of Object.entries(details.headers)) {
        // fetch works out the length itself.
        if (name.toLowerCase() !== 'content-length') headers[name] = String(value);
      }
      let res;
      try {
        res = await doFetch(details.endpoint, {
          method: details.method,
          headers,
          body: details.body,
          redirect: 'error',
          signal: AbortSignal.timeout(timeoutMs),
        });
        await res.arrayBuffer().catch(() => {});
      } catch (err) {
        log.warn('Push service unreachable', { host: new URL(target.endpoint).hostname, err });
        return 'failed';
      }
      if (res.ok) return 'sent';
      if (res.status === 404 || res.status === 410) return 'gone';
      log.warn('Push service refused a message', {
        host: new URL(target.endpoint).hostname,
        status: res.status,
      });
      return 'failed';
    },
  };
}
