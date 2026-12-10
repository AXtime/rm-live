// SPDX-License-Identifier: AGPL-3.0-only
// Load test (L10): several clubs live at once, each RM sending a change every second and many
// viewers watching each event. Starts its own server on a spare port with a throwaway data
// folder, so it never touches real data.
//
//   node scripts/load-test.js [--clubs 10] [--viewers 50] [--drivers 80] [--seconds 60]
//
// Reports how long RM's requests took, how long a change took to reach viewers, and how many
// changes each viewer missed. Senders and viewers run in this same process, so the CPU figure
// is an upper bound for the server alone.
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { io as connect } from 'socket.io-client';
import { newClubKey } from '../server/src/clubs/keys.js';
import { clubKeysRepo } from '../server/src/db/repos/clubKeys.js';
import { clubsRepo } from '../server/src/db/repos/clubs.js';
import { eventsRepo } from '../server/src/db/repos/events.js';
import { startServer } from '../server/src/index.js';
import { createMailer } from '../server/src/mail/mailer.js';

const { values } = parseArgs({
  options: {
    clubs: { type: 'string', default: '10' },
    viewers: { type: 'string', default: '50' },
    drivers: { type: 'string', default: '80' },
    seconds: { type: 'string', default: '60' },
  },
});
const CLUBS = Number(values.clubs);
const VIEWERS = Number(values.viewers);
const DRIVERS = Number(values.drivers);
const SECONDS = Number(values.seconds);
const DOMAIN = 'axti.test';

const EVENT = {
  name: 'Load Test',
  date: '2027-04-11',
  seasonName: '2027',
  eventNumber: 1,
  locationName: 'Lot',
  conePenaltyMs: 2000,
  maxRunsPerDriver: 4,
  sessions: 1,
  currentSession: 1,
  runGroups: [],
};

/** @param {number} i @param {number} bestMs */
const driver = (i, bestMs) => ({
  firstName: `Driver${i}`,
  lastName: 'Test',
  carNumber: String(i),
  className: ['SS', 'AS', 'BS', 'CS'][i % 4],
  paxClass: 'SS',
  paxIndexE4: 8330,
  bestMs,
});

/**
 * POST JSON with a chosen Host header (fetch can't set it).
 * @param {number} port @param {string} host @param {string} p @param {unknown} body
 * @param {Record<string, string>} headers
 * @returns {Promise<{ status: number, body: any }>}
 */
function post(port, host, p, body, headers) {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify(body);
    const req = http.request(
      {
        port,
        path: p,
        method: 'POST',
        headers: { host, 'content-type': 'application/json', ...headers },
      },
      (res) => {
        let text = '';
        res.on('data', (c) => {
          text += c;
        });
        res.on('end', () => resolve({ status: res.statusCode ?? 0, body: JSON.parse(text) }));
      },
    );
    req.on('error', reject);
    req.end(data);
  });
}

/** @param {number[]} xs @param {number} q */
function quantile(xs, q) {
  if (!xs.length) return 0;
  const sorted = [...xs].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
}

/** @param {string} label @param {number[]} xs */
const line = (label, xs) =>
  `${label}: p50 ${quantile(xs, 0.5).toFixed(1)} ms, p95 ${quantile(xs, 0.95).toFixed(1)} ms, p99 ${quantile(xs, 0.99).toFixed(1)} ms, max ${xs.reduce((m, x) => Math.max(m, x), 0).toFixed(1)} ms (${xs.length})`;

const dataDir = mkdtempSync(path.join(tmpdir(), 'rmlive-load-'));
const running = await startServer({
  env: {
    RMLIVE_DATA_DIR: dataDir,
    RMLIVE_PORT: '0',
    RMLIVE_BASE_DOMAIN: DOMAIN,
    RMLIVE_LOG_LEVEL: 'warn',
  },
  cwd: dataDir,
  stdout: null,
  mailer: createMailer({
    transport: 'memory',
    from: 'x <x@example.com>',
    dataDir,
    log: /** @type {any} */ ({ info() {}, warn() {}, error() {}, debug() {} }),
  }),
});
const { port, db } = running;

/** @type {{ slug: string, host: string, key: string, liveId: string, epoch: string, next: number, baseSeq: number, sentAt: Map<number, number> }[]} */
const clubs = [];
for (let c = 0; c < CLUBS; c++) {
  const slug = `load${c}`;
  const club = clubsRepo(db).insert({
    slug,
    name: `Load Club ${c}`,
    shortName: `LC${c}`,
    website: '',
    nationalBody: '',
    timeZone: 'America/Los_Angeles',
    status: 'active',
    nameKey: slug,
    shortNameKey: slug,
    websiteHost: '',
    createdBy: null,
  });
  const { key, hash, prefix } = newClubKey();
  clubKeysRepo(db).replace({
    clubId: club.id,
    kind: 'rm3',
    keyHash: hash,
    prefix,
    createdBy: null,
  });
  clubs.push({
    slug,
    host: `${slug}.${DOMAIN}`,
    key,
    liveId: randomUUID(),
    epoch: randomUUID(),
    next: 2,
    baseSeq: 0,
    sentAt: new Map(),
  });
}
running.app.locals.directory.refresh();
/** @param {string} slug */
const club = (slug) =>
  /** @type {import('../server/src/db/repos/clubs.js').Club} */ (clubsRepo(db).getBySlug(slug));

/** @type {number[]} */
const ingestMs = [];
/** @type {number[]} */
const deliveryMs = [];
let received = 0;
let sent = 0;

/** @param {(typeof clubs)[number]} c @param {any[]} events */
async function send(c, events) {
  const t0 = performance.now();
  const res = await post(
    port,
    `live.${DOMAIN}`,
    '/api/v1/ingest',
    { protocol: 1, rmVersion: '3.0.0', epoch: c.epoch, events },
    { authorization: `Bearer ${c.key}` },
  );
  ingestMs.push(performance.now() - t0);
  if (res.status !== 200) throw new Error(`${c.slug}: ingest answered ${res.status}`);
  return res.body;
}

// Each club sends its event whole, then its viewers join.
/** @type {import('socket.io-client').Socket[]} */
const sockets = [];
for (const c of clubs) {
  const rows = Array.from({ length: DRIVERS }, (_, i) => ({
    id: 1,
    kind: 'participant',
    rowId: i + 1,
    deleted: false,
    data: driver(i + 1, 50000 + i * 10),
  }));
  const body = await send(c, [
    {
      liveId: c.liveId,
      full: true,
      changes: [{ id: 1, kind: 'event', rowId: 0, deleted: false, data: EVENT }, ...rows],
    },
  ]);
  const pathId = /** @type {string} */ (new URL(body.events[0].url).pathname.split('/').pop());
  // Each change after this one is the next update number, so an update is timed against the
  // send that made it, even when a viewer falls behind.
  c.baseSeq = /** @type {any} */ (eventsRepo(db).getVisible(club(c.slug).id, pathId)).seq;
  for (let v = 0; v < VIEWERS; v++) {
    const socket = connect(`http://127.0.0.1:${port}`, {
      transports: ['websocket'],
      extraHeaders: { host: c.host },
      reconnection: false,
      forceNew: true,
    });
    socket.on('update', (/** @type {{ seq: number }} */ update) => {
      received += 1;
      const at = c.sentAt.get(update.seq);
      if (at !== undefined) deliveryMs.push(performance.now() - at);
    });
    await new Promise((resolve) => socket.on('connect', () => resolve(undefined)));
    const ack = await socket.timeout(5000).emitWithAck('join', pathId);
    if (!ack.ok) throw new Error(`${c.slug}: join failed (${ack.error})`);
    sockets.push(socket);
  }
}
console.log(
  `${CLUBS} clubs, ${VIEWERS} viewers each (${sockets.length} sockets), ${DRIVERS} drivers, ${SECONDS} s`,
);

// Every club sends one change a second, spread across the second.
const cpu0 = process.cpuUsage();
const started = performance.now();
await Promise.all(
  clubs.map(async (c, i) => {
    await new Promise((r) => setTimeout(r, (1000 / CLUBS) * i));
    for (let s = 0; s < SECONDS; s++) {
      const tick = performance.now();
      const rowId = 1 + (s % DRIVERS);
      c.sentAt.set(c.baseSeq + 1 + s, performance.now());
      await send(c, [
        {
          liveId: c.liveId,
          full: false,
          changes: [
            {
              id: c.next++,
              kind: 'participant',
              rowId,
              deleted: false,
              data: driver(rowId, 49000 - s),
            },
          ],
        },
      ]);
      sent += 1;
      await new Promise((r) => setTimeout(r, Math.max(0, 1000 - (performance.now() - tick))));
    }
  }),
);
await new Promise((r) => setTimeout(r, 1000));
const elapsed = (performance.now() - started) / 1000;
const cpu = process.cpuUsage(cpu0);

console.log(line('RM request', ingestMs));
console.log(line('Change to viewer', deliveryMs));
console.log(
  `Changes: ${sent} sent, ${received} of ${sent * VIEWERS} viewer updates arrived (${((received / Math.max(1, sent * VIEWERS)) * 100).toFixed(1)}%)`,
);
console.log(
  `CPU ${(((cpu.user + cpu.system) / 1e6 / elapsed) * 100).toFixed(0)}% of one core, memory ${(process.memoryUsage().rss / 1024 / 1024).toFixed(0)} MB`,
);

for (const s of sockets) s.close();
await running.stop();
rmSync(dataDir, { recursive: true, force: true });
