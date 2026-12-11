// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pushSupport } from '../../src/domain/push.js';

const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
const IPAD_DESKTOP =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15';
const ANDROID =
  'Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36';

const full = {
  maxTouchPoints: 5,
  hasServiceWorker: true,
  hasPushManager: true,
  permission: /** @type {NotificationPermission} */ ('default'),
  standalone: false,
};
const none = { ...full, hasPushManager: false, permission: null };

test('Android and desktop browsers with web push are ready', () => {
  assert.equal(pushSupport({ ...full, userAgent: ANDROID }), 'ready');
  assert.equal(pushSupport({ ...full, userAgent: IPAD_DESKTOP, maxTouchPoints: 0 }), 'ready');
});

test('iPhone and iPad in Safari are asked to add the site to the Home Screen', () => {
  assert.equal(pushSupport({ ...none, userAgent: IPHONE }), 'home-screen');
  assert.equal(pushSupport({ ...none, userAgent: IPAD_DESKTOP }), 'home-screen');
  // Opened from the Home Screen, it works.
  assert.equal(pushSupport({ ...full, userAgent: IPHONE, standalone: true }), 'ready');
  // Too old an iOS to have web push even there.
  assert.equal(pushSupport({ ...none, userAgent: IPHONE, standalone: true }), 'unsupported');
  // A Mac without a touch screen and without web push is simply unsupported.
  assert.equal(pushSupport({ ...none, userAgent: IPAD_DESKTOP, maxTouchPoints: 0 }), 'unsupported');
});

test('blocked notifications are reported as such', () => {
  assert.equal(pushSupport({ ...full, userAgent: ANDROID, permission: 'denied' }), 'denied');
});
