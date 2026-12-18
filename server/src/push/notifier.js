// SPDX-License-Identifier: AGPL-3.0-only
import { dayIn } from '../api/live.js';
import { eventRowsRepo } from '../db/repos/events.js';
import { pushRepo } from '../db/repos/push.js';
import { announcementMessage, runMessage, runState } from './message.js';

// After each ingest batch (RM 3 or RM 2.3) commits, tell the followers of each changed event's
// cars about their runs and what it announces (A1, iOS and iPadOS app plan "Push notifications"):
// - A run that finished in the last few minutes, that followers haven't been told about: its
//   time, penalty and class place.
// - A run a device was told about whose time, cones or penalty changed since: a follow-up, to
//   that device only (one that started following later was never told, so gets nothing stale).
// - Never twice: what each device was told is stored per run (push_runs) before anything is sent,
//   so a retry, a duplicate batch or a whole-event resend sends nothing new. A send that fails is
//   not tried again: a late notification is worse than none.
// - Never stale: a run that finished longer ago than the window (an event that comes online late,
//   or RM's clock far off) is never sent.
// - What the event announces (L36) goes the same way, once per device however many cars it
//   follows: a message to everyone to every follower, one for a run group to followers of a car in
//   it.

/** How recent a finish or announcement must be (by RM's clock) to be worth a notification. */
export const FRESH_MS = 5 * 60 * 1000;

/**
 * Most announcements of one event a device is notified of within FRESH_MS, so a slip at the
 * timing computer can't fill people's phones. The rest only show on the event's page.
 */
export const MAX_ANNOUNCEMENTS = 5;

/** Most messages in flight at once. */
const CONCURRENCY = 20;

/**
 * One message to one device.
 * @typedef {object} Outgoing
 * @property {import('../db/repos/push.js').PushFollower} to
 * @property {{ title: string, body: string, url: string, tag: string }} payload
 * @property {string} topic Lets the push service replace an undelivered message for the same run
 *   or announcement.
 */

/** @param {string} car Car numbers match the way people type them: trimmed, any case. */
export function normalizeCar(car) {
  return String(car ?? '')
    .trim()
    .toUpperCase();
}

/**
 * Work out what to send for one event and record it as sent. Call inside a transaction.
 * @param {import('../db/sqlite.js').Db} db
 * @param {number} eventId
 * @param {(slug: string, path: string) => string} clubUrl
 * @returns {Outgoing[]}
 */
export function collectMessages(db, eventId, clubUrl) {
  const push = pushRepo(db);
  const followers = push.followers(eventId);
  if (followers.length === 0) return [];
  const info = push.eventInfo(eventId);
  if (!info?.visible) return [];
  const now = db.clock();

  /** @type {Map<string, import('../db/repos/push.js').PushFollower[]>} */
  const byCar = new Map();
  for (const f of followers) {
    const list = byCar.get(f.carNumber) ?? [];
    list.push(f);
    byCar.set(f.carNumber, list);
  }

  /** @type {Map<number, Record<string, any>>} Followed participants by row id. */
  const participants = new Map();
  /** @type {{ id: number, data: Record<string, any> }[]} */
  const runs = [];
  for (const row of eventRowsRepo(db).list(eventId)) {
    if (!row.data) continue;
    if (row.kind === 'participant' && byCar.has(normalizeCar(String(row.data.carNumber)))) {
      participants.set(row.rowId, row.data);
    } else if (row.kind === 'run' && row.data.status === 'F') {
      runs.push({ id: row.rowId, data: row.data });
    }
  }

  const url = clubUrl(info.clubSlug, `/e/${info.pathId}`);
  const out = collectAnnouncements(push, eventId, info, { byCar, participants, now, url });
  if (participants.size === 0) return out;

  const told = push.runStates(eventId);
  for (const run of runs) {
    const participant = participants.get(Number(run.data.participantId));
    if (!participant) continue;
    const state = runState(run.data);
    const finishedAt = run.data.finishedAt;
    const fresh = typeof finishedAt === 'number' && Math.abs(now - finishedAt) <= FRESH_MS;
    /** @type {{ finish?: ReturnType<typeof runMessage>, update?: ReturnType<typeof runMessage> }} */
    const messages = {};
    for (const to of byCar.get(normalizeCar(String(participant.carNumber))) ?? []) {
      const before = told.get(`${to.deviceId}:${run.id}`);
      if (before === state || (before === undefined && !fresh)) continue;
      push.setRunState(to.deviceId, eventId, run.id, state);
      const kind = before === undefined ? 'finish' : 'update';
      messages[kind] ??= runMessage({
        participant,
        run: run.data,
        tag: `run-${eventId}-${run.id}`,
        update: kind === 'update',
        url,
      });
      out.push({ to, payload: messages[kind], topic: `r${eventId}x${run.id}` });
    }
  }
  return out;
}

/**
 * What the event announced that its followers haven't been told, oldest first; recorded as told.
 * @param {ReturnType<typeof pushRepo>} push
 * @param {number} eventId
 * @param {NonNullable<ReturnType<ReturnType<typeof pushRepo>['eventInfo']>>} info
 * @param {object} about
 * @param {Map<string, import('../db/repos/push.js').PushFollower[]>} about.byCar
 * @param {Map<number, Record<string, any>>} about.participants Followed participants.
 * @param {number} about.now
 * @param {string} about.url
 * @returns {Outgoing[]}
 */
function collectAnnouncements(push, eventId, info, { byCar, participants, now, url }) {
  // Only on the event's day, like the event page a notification opens.
  if (info.date !== dayIn(now, info.timeZone)) return [];
  // RM sends them newest first; they go out in the order they were said.
  const fresh = info.announcements.filter((a) => Math.abs(now - a.at) <= FRESH_MS).reverse();
  if (fresh.length === 0) return [];
  const told = push.toldAnnouncements(eventId);
  const sent = push.sentAnnouncements(eventId, now - FRESH_MS);
  /** @type {Outgoing[]} */
  const out = [];
  for (const a of fresh) {
    /** @type {Map<number, import('../db/repos/push.js').PushFollower>} By device. */
    const audience = new Map();
    if (a.runGroupId === null) {
      for (const list of byCar.values()) for (const f of list) audience.set(f.deviceId, f);
    } else {
      for (const p of participants.values()) {
        if (p.runGroupId !== a.runGroupId) continue;
        for (const f of byCar.get(normalizeCar(String(p.carNumber))) ?? []) {
          audience.set(f.deviceId, f);
        }
      }
    }
    const payload = announcementMessage({
      eventName: info.name,
      text: a.text,
      group: info.runGroups.find((g) => g.id === a.runGroupId)?.name,
      tag: `announcement-${eventId}-${a.id}-${a.at}`,
      url,
    });
    // `at` too: a push service drops an undelivered message for a newer one with its topic. In base
    // 36 it stays within the 32 characters a topic may have.
    const topic = `a${[eventId, a.id, a.at].map((n) => n.toString(36)).join('x')}`;
    for (const to of audience.values()) {
      if (told.has(`${to.deviceId}:${a.id}:${a.at}`)) continue;
      const count = sent.get(to.deviceId) ?? 0;
      // One over the limit counts as told, so it doesn't come late once there's room again.
      push.setAnnouncementTold(to.deviceId, eventId, a, count < MAX_ANNOUNCEMENTS);
      if (count >= MAX_ANNOUNCEMENTS) continue;
      sent.set(to.deviceId, count + 1);
      out.push({ to, payload, topic });
    }
  }
  return out;
}

/**
 * Listens to the hub and notifies followers. Updates for the same event that arrive together are
 * handled once, and each event's batches one after another, so a follow-up never overtakes the
 * message it corrects.
 * @param {object} deps
 * @param {import('../db/sqlite.js').Db} deps.db
 * @param {import('../realtime/hub.js').Hub} deps.hub
 * @param {import('./webPush.js').PushSender} deps.sender
 * @param {(slug: string, path: string) => string} deps.clubUrl
 * @param {import('../log.js').Logger} deps.log
 */
export function createNotifier({ db, hub, sender, clubUrl, log }) {
  /** @type {Set<number>} */
  const pending = new Set();
  /** @type {Map<number, Promise<void>>} The latest work queued for each event. */
  const chains = new Map();
  let scheduled = false;

  const unsubscribe = hub.subscribe((eventId) => {
    pending.add(eventId);
    if (scheduled) return;
    scheduled = true;
    setImmediate(() => {
      scheduled = false;
      const ids = [...pending];
      pending.clear();
      for (const id of ids) queue(id);
    });
  });

  /** @param {number} eventId */
  function queue(eventId) {
    const next = (chains.get(eventId) ?? Promise.resolve()).then(() => notifyEvent(eventId));
    chains.set(eventId, next);
    next.finally(() => {
      if (chains.get(eventId) === next) chains.delete(eventId);
    });
  }

  /** @param {number} eventId */
  async function notifyEvent(eventId) {
    /** @type {Outgoing[]} */
    let messages;
    try {
      messages = db.transaction(() => collectMessages(db, eventId, clubUrl));
    } catch (err) {
      log.error('Working out notifications failed', { eventId, err });
      return;
    }
    if (messages.length === 0) return;
    /** @type {Set<number>} */
    const gone = new Set();
    let sent = 0;
    let next = 0;
    const worker = async () => {
      while (next < messages.length) {
        const m = messages[next++];
        if (gone.has(m.to.deviceId)) continue;
        const result = await sender.send(m.to, m.payload, m.topic).catch((err) => {
          log.warn('Sending a notification failed', { err });
          return /** @type {const} */ ('failed');
        });
        if (result === 'gone') gone.add(m.to.deviceId);
        else if (result === 'sent') sent++;
      }
    };
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, messages.length) }, worker));
    if (gone.size) {
      const push = pushRepo(db);
      db.transaction(() => {
        for (const id of gone) push.removeDevice(id);
      });
    }
    log.debug('Notifications sent', { eventId, sent, of: messages.length, gone: gone.size });
  }

  return {
    /** Resolves once everything started so far has been sent (for tests and shutdown). */
    async idle() {
      while (scheduled || chains.size) {
        if (scheduled) await new Promise((r) => setImmediate(r));
        else await Promise.all(chains.values());
      }
    },
    stop: unsubscribe,
  };
}
