// SPDX-License-Identifier: AGPL-3.0-only
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import express from 'express';
import { tenantClub } from '../auth/clubAccess.js';
import { eventsRepo } from '../db/repos/events.js';
import { pushRepo } from '../db/repos/push.js';
import { HttpError } from './errors.js';
import { PathIdSchema } from './schemas/events.js';
import { CarSchema, DeviceSchema } from './schemas/push.js';
import { parseBody } from './validate.js';

// Notifications for followed drivers (A1), on a club's own address: a browser registers its push
// subscription as a device, then follows car numbers at the club's events. There are no
// accounts: the device's secret (kept by the page) is the permission to change its follows, sent
// in the X-Push-Device header as `<id>.<secret>`. A device belongs to the club address it
// registered on, as its subscription does.

/** Most cars one device follows at one event. */
export const MAX_CARS_PER_EVENT = 10;

/** Most follows one device has at once, every event together. */
export const MAX_FOLLOWS = 100;

export const DEVICE_HEADER = 'x-push-device';

/** @param {string} secret */
const hashSecret = (secret) => createHash('sha256').update(secret).digest('hex');

/**
 * @param {object} deps
 * @param {import('../db/sqlite.js').Db} deps.db
 * @param {import('../push/webPush.js').PushSender | null} deps.sender Null when notifications
 *   are off (no VAPID keys).
 * @param {ReturnType<typeof import('../auth/rateLimit.js').createRateLimiter>} deps.registerLimit
 *   Device registrations per IP.
 * @returns {import('express').Router}
 */
export function pushRouter({ db, sender, registerLimit }) {
  const router = express.Router();
  const push = pushRepo(db);

  /** @param {import('express').Request} req */
  function enabledFor(req) {
    const club = tenantClub(req);
    if (!sender) throw new HttpError('not_found', 'Notifications are not set up on this server');
    return club;
  }

  /**
   * The device named by the request's header, on this club's address; 403 otherwise.
   * @param {import('express').Request} req
   * @param {number} clubId
   */
  function deviceOf(req, clubId) {
    const header = req.headers[DEVICE_HEADER];
    const match =
      typeof header === 'string' ? /^(\d{1,15})\.([A-Za-z0-9_-]{43})$/.exec(header) : null;
    const device = match ? push.device(Number(match[1])) : null;
    if (
      !match ||
      !device ||
      device.clubId !== clubId ||
      !timingSafeEqual(Buffer.from(hashSecret(match[2])), Buffer.from(device.secretHash))
    ) {
      throw new HttpError('forbidden', 'This browser is not registered for notifications here');
    }
    return device;
  }

  /**
   * @param {number} clubId
   * @param {string} rawPath
   */
  function eventOf(clubId, rawPath) {
    const event = eventsRepo(db).getVisible(clubId, parseBody(PathIdSchema, rawPath));
    if (!event) throw new HttpError('not_found', 'No such event');
    return event;
  }

  // Whether notifications are on, and the key browsers subscribe with.
  router.get('/push', (req, res) => {
    tenantClub(req);
    res.set('Cache-Control', 'no-cache');
    res.json({ publicKey: sender?.publicKey ?? null });
  });

  router.post('/push/devices', (req, res) => {
    const club = enabledFor(req);
    const { subscription } = parseBody(DeviceSchema, req.body);
    if (!sender?.allows(subscription.endpoint)) {
      throw new HttpError('validation', 'Please check the highlighted fields', {
        fields: { 'subscription.endpoint': 'is not a browser push service' },
      });
    }
    const gate = registerLimit.hit(`push|${req.ip}`);
    if (!gate.allowed) {
      res.setHeader('Retry-After', String(Math.ceil(gate.retryAfterMs / 1000)));
      throw new HttpError('validation', 'Too many requests: try again later', { status: 429 });
    }
    const secret = randomBytes(32).toString('base64url');
    const keys = {
      p256dh: subscription.keys.p256dh,
      auth: subscription.keys.auth,
      secretHash: hashSecret(secret),
    };
    const id = db.transaction(() => {
      const held = push.deviceByEndpoint(subscription.endpoint);
      if (held === null) {
        return push.addDevice({
          clubId: club.id,
          platform: 'webpush',
          endpoint: subscription.endpoint,
          ...keys,
        });
      }
      // Only the device's own credential may change a registered subscription: anyone else who
      // learned the endpoint would otherwise take over its follows. A browser that lost its
      // credential subscribes afresh, which gives it a new endpoint.
      if (!req.headers[DEVICE_HEADER] || deviceOf(req, club.id).id !== held) {
        throw new HttpError('conflict', 'This subscription is already registered');
      }
      push.renewDevice(held, keys);
      return held;
    });
    res.status(201).json({ device: `${id}.${secret}` });
  });

  // Stop notifications on this browser: the device and its follows are forgotten.
  router.delete('/push/devices/current', (req, res) => {
    const club = enabledFor(req);
    const device = deviceOf(req, club.id);
    push.removeDevice(device.id);
    res.status(204).end();
  });

  router.get('/push/follows/:pathId', (req, res) => {
    const club = enabledFor(req);
    const device = deviceOf(req, club.id);
    const event = eventOf(club.id, req.params.pathId);
    res.set('Cache-Control', 'no-store');
    res.json({ cars: push.follows(device.id, event.id) });
  });

  router.put('/push/follows/:pathId/:car', (req, res) => {
    const club = enabledFor(req);
    const device = deviceOf(req, club.id);
    const event = eventOf(club.id, req.params.pathId);
    const car = parseBody(CarSchema, req.params.car);
    const cars = db.transaction(() => {
      const held = push.follows(device.id, event.id);
      if (!held.includes(car)) {
        if (held.length >= MAX_CARS_PER_EVENT) {
          throw new HttpError(
            'conflict',
            `You can follow at most ${MAX_CARS_PER_EVENT} cars at one event`,
          );
        }
        if (push.countFollows(device.id) >= MAX_FOLLOWS) {
          throw new HttpError('conflict', 'This browser follows too many cars already');
        }
        push.follow(device.id, event.id, car);
        // What the event announced before this device followed anyone there is on the page
        // they're on: not news. One that already follows may still be owed the latest.
        if (held.length === 0) {
          for (const a of push.eventInfo(event.id)?.announcements ?? []) {
            push.setAnnouncementTold(device.id, event.id, a, false);
          }
        }
      }
      push.touch(device.id);
      return push.follows(device.id, event.id);
    });
    res.json({ cars });
  });

  router.delete('/push/follows/:pathId/:car', (req, res) => {
    const club = enabledFor(req);
    const device = deviceOf(req, club.id);
    const event = eventOf(club.id, req.params.pathId);
    const car = parseBody(CarSchema, req.params.car);
    push.unfollow(device.id, event.id, car);
    res.json({ cars: push.follows(device.id, event.id) });
  });

  return router;
}
