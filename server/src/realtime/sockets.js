// SPDX-License-Identifier: AGPL-3.0-only
import { Server } from 'socket.io';
import { eventsRepo } from '../db/repos/events.js';
import { parseHost } from '../tenant/host.js';

// Live updates for public pages (SO-01..05). Sockets only push: every change comes in through
// the HTTP API (AGENTS.md §2.8). A viewer joins an event of the club whose address it connected
// to, and gets each update with its number; on a gap it reloads the event over HTTP.
//
// Client → server:
//   join(pathId, ack)  → ack({ ok: true, seq }) or ack({ ok: false, error })
//   leave(pathId)
// Server → client:
//   update(Update)     see ingest/apply.js

/** Most events one connection may watch at once. */
export const MAX_ROOMS = 3;

/** Most join requests one connection may make per minute. */
export const MAX_JOINS_PER_MINUTE = 30;

/**
 * @param {number} eventId
 */
const room = (eventId) => `event:${eventId}`;

/**
 * Attach socket.io to the HTTP server.
 * @param {import('node:http').Server} httpServer
 * @param {object} deps
 * @param {import('../db/sqlite.js').Db} deps.db
 * @param {import('./hub.js').Hub} deps.hub
 * @param {string} deps.baseDomain
 * @param {(slug: string) => import('../tenant/host.js').TenantClub | null} deps.findClub
 * @param {import('../log.js').Logger} deps.log
 * @returns {{ close: () => Promise<void> }}
 */
export function attachSockets(httpServer, { db, hub, baseDomain, findClub, log }) {
  const io = new Server(httpServer, {
    path: '/socket.io',
    serveClient: false,
    // Viewers send only short commands.
    maxHttpBufferSize: 4 * 1024,
    pingInterval: 25_000,
    pingTimeout: 20_000,
  });
  const events = eventsRepo(db);

  io.use((socket, next) => {
    // The club comes from the address the page was loaded from, as for HTTP requests.
    const target = parseHost(socket.handshake.headers.host, baseDomain);
    const club = target.kind === 'club' ? findClub(target.slug) : null;
    if (!club) {
      next(new Error('not_found'));
      return;
    }
    socket.data.clubId = club.id;
    next();
  });

  io.on('connection', (socket) => {
    /** @type {Map<string, number>} pathId → event id */
    const watching = new Map();
    let windowStart = Date.now();
    let joins = 0;

    socket.on('join', (/** @type {unknown} */ pathId, /** @type {unknown} */ ack) => {
      const reply = typeof ack === 'function' ? ack : () => {};
      const now = Date.now();
      if (now - windowStart > 60_000) {
        windowStart = now;
        joins = 0;
      }
      if (++joins > MAX_JOINS_PER_MINUTE) {
        reply({ ok: false, error: 'too_many_requests' });
        return;
      }
      if (typeof pathId !== 'string' || pathId.length > 80) {
        reply({ ok: false, error: 'validation' });
        return;
      }
      const event = events.getVisible(socket.data.clubId, pathId);
      if (!event) {
        reply({ ok: false, error: 'not_found' });
        return;
      }
      // Rooms of events that were hidden or deleted were left for us; forget them.
      for (const [p, id] of watching) if (!socket.rooms.has(room(id))) watching.delete(p);
      if (!watching.has(pathId) && watching.size >= MAX_ROOMS) {
        reply({ ok: false, error: 'too_many_events' });
        return;
      }
      watching.set(pathId, event.id);
      socket.join(room(event.id));
      reply({ ok: true, seq: event.seq });
    });

    socket.on('leave', (/** @type {unknown} */ pathId) => {
      if (typeof pathId !== 'string') return;
      const eventId = watching.get(pathId);
      if (eventId === undefined) return;
      watching.delete(pathId);
      socket.leave(room(eventId));
    });
  });

  const unsubscribe = hub.subscribe((eventId, update) => {
    io.to(room(eventId)).emit('update', update);
    // A hidden or deleted event: nobody stays subscribed (its id may even be reused).
    if (update.removed) io.in(room(eventId)).socketsLeave(room(eventId));
  });

  // A club that is suspended, merged away or deleted: its viewers are disconnected, so neither
  // their rooms nor the club they connected through outlive it. Reconnecting finds no club.
  const unsubscribeGone = hub.onClubGone((clubId) => {
    for (const socket of io.sockets.sockets.values()) {
      if (socket.data.clubId === clubId) socket.disconnect(true);
    }
  });

  log.debug('Live updates listening on /socket.io');
  return {
    close: () =>
      new Promise((resolve) => {
        unsubscribe();
        unsubscribeGone();
        io.close(() => resolve());
      }),
  };
}
