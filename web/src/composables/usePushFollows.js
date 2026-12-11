// SPDX-License-Identifier: AGPL-3.0-only
import { onMounted, ref } from 'vue';
import { ApiError } from '../api/client.js';
import {
  follow as apiFollow,
  unfollow as apiUnfollow,
  getPushKey,
  listFollows,
  registerDevice,
} from '../api/push.js';
import { browserPushEnv, pushSupport } from '../domain/push.js';

// Notifications for followed drivers at one event (A1). This browser registers its push
// subscription with the club's address once, and keeps the device id and secret the server
// gives it; following a car is then one request.

const STORAGE_KEY = 'rml_push_device';

/** @returns {{ device: string, endpoint: string } | null} */
function saved() {
  try {
    const value = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
    return typeof value?.device === 'string' && typeof value?.endpoint === 'string' ? value : null;
  } catch {
    return null;
  }
}

/** @param {{ device: string, endpoint: string } | null} value */
function save(value) {
  try {
    if (value) localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Storage blocked: following works for this visit only.
  }
}

/** @param {ArrayBuffer | null | undefined} key */
const keyText = (key) =>
  key
    ? btoa(String.fromCharCode(...new Uint8Array(key)))
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/, '')
    : '';

/** @param {string} text base64url */
function keyBytes(text) {
  const raw = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

/** @param {unknown} err */
const isForbidden = (err) => err instanceof ApiError && err.status === 403;

/**
 * @param {string} pathId The event's address.
 */
export function usePushFollows(pathId) {
  /** @type {import('vue').Ref<import('../domain/push.js').PushSupport>} */
  const support = ref(pushSupport(browserPushEnv()));
  /** The server sends notifications (it has VAPID keys). */
  const available = ref(false);
  /** @type {import('vue').Ref<Set<string>>} Car numbers this browser follows here. */
  const cars = ref(new Set());
  /** @type {import('vue').Ref<string>} The car being changed, or ''. */
  const busy = ref('');
  const error = ref('');
  let publicKey = '';

  onMounted(async () => {
    try {
      publicKey = (await getPushKey()).publicKey ?? '';
    } catch {
      publicKey = '';
    }
    available.value = publicKey !== '';
    const device = saved()?.device;
    if (!available.value || !device || support.value !== 'ready') return;
    try {
      cars.value = new Set((await listFollows(device, pathId)).cars);
    } catch (err) {
      // The server forgot this browser (its subscription ended): start afresh on the next follow.
      if (isForbidden(err)) save(null);
    }
  });

  /** This browser's device on the server, registering its subscription when needed. */
  async function device() {
    const registration = await navigator.serviceWorker.register('/sw.js');
    await navigator.serviceWorker.ready;
    let subscription = await registration.pushManager.getSubscription();
    // A subscription made with an older server key can't receive our messages.
    if (subscription && keyText(subscription.options.applicationServerKey) !== publicKey) {
      await subscription.unsubscribe();
      subscription = null;
    }
    subscription ??= await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: keyBytes(publicKey),
    });
    const held = saved();
    if (held && held.endpoint === subscription.endpoint) return held.device;
    const { device: id } = await registerDevice(subscription.toJSON());
    save({ device: id, endpoint: subscription.endpoint });
    return id;
  }

  /**
   * Follow or stop following a car. Call straight from the tap: Safari only asks for permission
   * from one.
   * @param {string} car
   */
  async function toggle(car) {
    const key = car.trim().toUpperCase();
    if (busy.value) return;
    error.value = '';
    busy.value = key;
    try {
      if (cars.value.has(key)) {
        const held = saved();
        if (held) {
          try {
            cars.value = new Set((await apiUnfollow(held.device, pathId, key)).cars);
          } catch (err) {
            if (!isForbidden(err)) throw err;
            save(null);
            cars.value = new Set();
          }
        } else cars.value = new Set();
        return;
      }
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        if (permission === 'denied') support.value = 'denied';
        error.value = 'Notifications weren’t allowed, so this driver isn’t followed.';
        return;
      }
      let id = await device();
      try {
        cars.value = new Set((await apiFollow(id, pathId, key)).cars);
      } catch (err) {
        if (!isForbidden(err)) throw err;
        // The server forgot this browser: register again, once.
        save(null);
        id = await device();
        cars.value = new Set((await apiFollow(id, pathId, key)).cars);
      }
    } catch (err) {
      error.value =
        err instanceof ApiError ? err.message : 'Notifications could not be turned on here.';
    } finally {
      busy.value = '';
    }
  }

  return { support, available, cars, busy, error, toggle };
}
