// SPDX-License-Identifier: AGPL-3.0-only
import { del, get, post, put } from './client.js';

// Notifications for followed drivers (A1), on the club's address. `device` is the
// `<id>.<secret>` the server gave this browser; it is its only permission.

const headers = (/** @type {string} */ device) => ({ 'x-push-device': device });
const followPath = (/** @type {string} */ pathId, /** @type {string} */ car) =>
  `/push/follows/${encodeURIComponent(pathId)}/${encodeURIComponent(car)}`;

/** @returns {Promise<{ publicKey: string | null }>} */
export const getPushKey = () => get('/push');

/**
 * @param {PushSubscriptionJSON} subscription
 * @returns {Promise<{ device: string }>}
 */
export const registerDevice = (subscription) => post('/push/devices', { subscription });

/** @param {string} device */
export const forgetDevice = (device) =>
  del('/push/devices/current', undefined, { headers: headers(device) });

/**
 * @param {string} device
 * @param {string} pathId
 * @returns {Promise<{ cars: string[] }>}
 */
export const listFollows = (device, pathId) =>
  get(`/push/follows/${encodeURIComponent(pathId)}`, { headers: headers(device) });

/** @param {string} device @param {string} pathId @param {string} car @returns {Promise<{ cars: string[] }>} */
export const follow = (device, pathId, car) =>
  put(followPath(pathId, car), undefined, { headers: headers(device) });

/** @param {string} device @param {string} pathId @param {string} car @returns {Promise<{ cars: string[] }>} */
export const unfollow = (device, pathId, car) =>
  del(followPath(pathId, car), undefined, { headers: headers(device) });
