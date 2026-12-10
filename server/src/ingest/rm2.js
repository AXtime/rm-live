// SPDX-License-Identifier: AGPL-3.0-only
import * as v from 'valibot';
import { ParticipantDataSchema, RunDataSchema, StatsDataSchema } from '../api/schemas/ingest.js';
import { eventRowsRepo, eventsRepo, legacyIdsRepo } from '../db/repos/events.js';
import { uniquePathId } from './apply.js';

// RM 2.3's live results (`POST /api/olr`, feature-parity SY-01..07), turned into the same events
// and rows RM 3 sends, so the public API and pages don't care which RM sent an event.
//
// RM 2.3 sends one change at a time, in order, and waits for each answer, so the order requests
// arrive in is the order of its changes: each request gets the next mark. Times arrive in
// seconds and are kept in whole milliseconds. Only results-sheet fields are kept: RM 2.3 also
// sends member ids, emails and payment state, which are dropped here (AGENTS.md §2.4).
//
// RM 2.3 asks nothing of the event's state. When a change names an event the server doesn't have,
// the answer `{ success: false, action: 'full' }` makes RM 2.3 send the whole event.

/** The seven kinds of request RM 2.3 sends. */
export const RM2_TYPES = /** @type {const} */ ([
  'full',
  'newrun',
  'delrun',
  'initq',
  'addq',
  'delq',
  'reg',
]);

/** @typedef {(typeof RM2_TYPES)[number]} Rm2Type */

/** MongoDB ids as RM 2.3 sends them; anything id-like and short is accepted. */
const LEGACY_ID = /^[A-Za-z0-9_-]{1,40}$/;
export const LegacyIdSchema = v.pipe(v.string(), v.regex(LEGACY_ID, 'must be an id'));

/** A number RM 2.3 may send as a number, a numeric string or nothing. */
const num = v.optional(
  v.nullable(
    v.union([
      v.pipe(v.number(), v.finite()),
      v.pipe(
        v.string(),
        v.transform(Number),
        v.check((n) => Number.isFinite(n)),
      ),
    ]),
  ),
  0,
);
const str = (/** @type {number} */ max) =>
  v.optional(
    v.nullable(v.pipe(v.union([v.string(), v.number()]), v.transform(String), v.maxLength(max))),
    '',
  );
const bool = v.pipe(
  v.optional(v.nullable(v.boolean()), false),
  v.transform((b) => b === true),
);
const id = v.pipe(v.union([v.string(), v.number()]), v.transform(String), v.regex(LEGACY_ID));

const RunGroup = v.optional(
  v.nullable(v.object({ name: str(50), color: str(30), label: str(20) })),
  null,
);
const AxClass = v.optional(
  v.nullable(
    v.object({
      name: str(50),
      paxClass: str(50),
      index: num,
      isLadies: bool,
      category: str(50),
    }),
  ),
  null,
);

/** The result fields of a participant, RM 2.3's name → RM 3's, and how to convert. */
const RESULT_FIELDS = /** @type {const} */ ([
  ['bestTime', 'bestMs', 'ms'],
  ['bestPaxTime', 'bestPaxMs', 'ms'],
  ['totalRuns', 'totalRuns', 'int'],
  ['totalCountedRuns', 'countedRuns', 'int'],
  ['totalCones', 'totalCones', 'int'],
  ['totalDnfs', 'totalDnfs', 'int'],
  ['totalReruns', 'totalReruns', 'int'],
  ['rankOverall', 'rankOverall', 'int'],
  ['diffOverall', 'diffOverallMs', 'ms'],
  ['diffPrevOverall', 'diffPrevOverallMs', 'ms'],
  ['rankPax', 'rankPax', 'int'],
  ['diffPax', 'diffPaxMs', 'ms'],
  ['diffPrevPax', 'diffPrevPaxMs', 'ms'],
  ['paxPoints', 'paxPointsE3', 'e3'],
  ['rankClass', 'rankClass', 'int'],
  ['diffClass', 'diffClassMs', 'ms'],
  ['diffPrevClass', 'diffPrevClassMs', 'ms'],
  ['classPoints', 'classPointsE3', 'e3'],
]);

/** A participant's stats as `newrun` and `delrun` carry them: only what changed. */
const StatsSchema = v.object({
  id,
  ...Object.fromEntries(RESULT_FIELDS.map(([from]) => [from, v.optional(num)])),
});

const ParticipantSchema = v.object({
  id: v.optional(id),
  _id: v.optional(id),
  driver: v.optional(
    v.nullable(
      v.object({
        name: str(200),
        firstName: str(100),
        lastName: str(100),
        carNumber: str(20),
        car: v.optional(
          v.nullable(
            v.object({
              description: str(100),
              make: str(100),
              model: str(100),
              year: num,
              color: str(100),
            }),
          ),
          null,
        ),
      }),
    ),
    null,
  ),
  axClass: AxClass,
  runGroup: RunGroup,
  isRookie: bool,
  ...Object.fromEntries(RESULT_FIELDS.map(([from]) => [from, num])),
});

const RunSchema = v.object({
  id: v.optional(id),
  _id: v.optional(id),
  participantId: id,
  runNumber: num,
  driverRunNumber: num,
  session: num,
  runGroup: RunGroup,
  rawTime: num,
  totalTime: num,
  paxTime: num,
  cones: num,
  isDnf: bool,
  getsRerun: bool,
  isOff: bool,
  finishTimestamp: v.optional(v.nullable(v.union([v.string(), v.number()])), null),
  coneHits: v.optional(
    v.nullable(v.pipe(v.array(v.object({ station: num, cones: num })), v.maxLength(50))),
    [],
  ),
  splitTimes: v.optional(v.nullable(v.pipe(v.array(num), v.maxLength(20))), []),
  timeOffBest: num,
  timeOffPax: num,
  rankOverallChange: num,
  rankClassChange: num,
  rankPaxChange: num,
  rankOverall: num,
  rankClass: num,
  rankPax: num,
});

const QueueSchema = v.object({
  id,
  participantId: id,
  runNumber: num,
  driverRunNumber: num,
  session: num,
});

const MAX_ROWS = 20_000;

/** What each request type carries in `data` (feature-parity "OLR payloads"). */
export const PAYLOADS = {
  full: v.object({
    id: v.optional(id),
    location: str(200),
    eventNumber: num,
    season: str(200),
    dateInt: v.pipe(
      v.union([v.number(), v.string()]),
      v.transform(String),
      v.regex(/^\d{8}$/, 'must be YYYYMMDD'),
    ),
    participants: v.pipe(v.array(ParticipantSchema), v.maxLength(MAX_ROWS)),
    runs: v.pipe(v.array(RunSchema), v.maxLength(MAX_ROWS)),
    queue: v.optional(v.pipe(v.array(QueueSchema), v.maxLength(MAX_ROWS)), []),
  }),
  newrun: v.object({
    r: RunSchema,
    p: StatsSchema,
    c: v.optional(v.pipe(v.array(StatsSchema), v.maxLength(MAX_ROWS)), []),
  }),
  delrun: v.object({
    r: v.object({ id }),
    p: StatsSchema,
    c: v.optional(v.pipe(v.array(StatsSchema), v.maxLength(MAX_ROWS)), []),
  }),
  initq: v.object({ q: v.pipe(v.array(QueueSchema), v.maxLength(MAX_ROWS)) }),
  addq: v.object({ q: QueueSchema }),
  delq: v.object({ q: id }),
  reg: ParticipantSchema,
};

/**
 * What a request did.
 * @typedef {object} Rm2Outcome
 * @property {boolean} needFull The event isn't known: RM 2.3 should send it whole.
 * @property {number} eventId
 * @property {string} pathId
 * @property {import('./apply.js').Update | null} update
 */

/** @param {number} seconds */
const ms = (seconds) => (seconds > 0 ? Math.round(seconds * 1000) : 0);
/** @param {number} n */
const int = (n) => (Number.isFinite(n) ? Math.trunc(n) : 0);

/**
 * @param {number} value
 * @param {'ms' | 'int' | 'e3'} how
 */
function convert(value, how) {
  if (how === 'ms') return value > 0 ? Math.round(value * 1000) : 0;
  if (how === 'e3') return Math.round(value * 1000);
  return int(value);
}

/**
 * Apply one checked RM 2.3 request for a club. Call inside a transaction.
 * @param {import('../db/sqlite.js').Db} db
 * @param {number} clubId
 * @param {Rm2Type} type
 * @param {string} liveId RM 2.3's event id (`eid`).
 * @param {any} data The request's `data`, checked against PAYLOADS[type].
 * @returns {Rm2Outcome}
 */
export function applyRm2(db, clubId, type, liveId, data) {
  const events = eventsRepo(db);
  const rows = eventRowsRepo(db);
  const ids = legacyIdsRepo(db);

  let event = events.get(clubId, liveId);
  if (event && event.source !== 'rm2') {
    // An RM 3 event can't take RM 2.3 changes; RM 3 ids never look like RM 2.3's anyway.
    return { needFull: false, eventId: 0, pathId: '', update: null };
  }
  if (type !== 'full' && (!event || event.removedAt !== null || event.resyncRequested)) {
    return { needFull: true, eventId: 0, pathId: '', update: null };
  }

  if (type === 'full') {
    const date = `${data.dateInt.slice(0, 4)}-${data.dateInt.slice(4, 6)}-${data.dateInt.slice(6, 8)}`;
    if (!event) {
      const pathId = uniquePathId(events, clubId, date, '');
      event = events.insert({ clubId, liveId, pathId, epoch: 'rm2', source: 'rm2' });
    } else {
      events.restart(event.id, 'rm2');
    }
  }
  const current = /** @type {import('../db/repos/events.js').EventRecord} */ (event);
  const eventId = current.id;
  const mark = (type === 'full' ? 0 : current.maxMark) + 1;
  events.raiseMaxMark(eventId, mark);
  /** @type {Map<string, { kind: 'participant' | 'run' | 'stats', id: number, data: Record<string, unknown> | null }>} */
  const changed = new Map();
  // A whole send brings the whole list of run groups.
  let groups = type === 'full' ? [] : events.runGroups(eventId);
  let groupsChanged = false;

  /** @param {'participant' | 'run' | 'stats'} kind @param {number} rowId @param {Record<string, unknown> | null} row */
  function put(kind, rowId, row) {
    rows.put(eventId, kind, rowId, mark, row);
    changed.set(`${kind}:${rowId}`, { kind, id: rowId, data: row });
  }

  /** @param {{ name?: string, color?: string, label?: string } | null} group */
  function runGroupId(group) {
    if (!group?.name) return null;
    const found = groups.find((g) => g.name === group.name);
    if (found) return found.id;
    const added = {
      id: groups.reduce((max, g) => Math.max(max, g.id), 0) + 1,
      name: group.name,
      color: group.color ?? '',
      label: group.label ?? '',
    };
    groups = [...groups, added];
    groupsChanged = true;
    return added.id;
  }

  /** @param {v.InferOutput<typeof ParticipantSchema>} p */
  function participant(p) {
    const d = p.driver;
    const [first = '', ...rest] = String(d?.name ?? '')
      .trim()
      .split(/\s+/);
    const car = d?.car;
    const make = car?.make || (car?.model ? '' : car?.description) || '';
    const cls = p.axClass;
    /** @type {Record<string, unknown>} */
    const row = {
      firstName: d?.firstName || first,
      lastName: d?.lastName || (d?.firstName ? '' : rest.join(' ')),
      carNumber: d?.carNumber ?? '',
      carYear: car?.year ? int(car.year) : null,
      carMake: make.slice(0, 100),
      carModel: car?.model ?? '',
      carColor: car?.color ?? '',
      className: cls?.name ?? '',
      paxClass: cls?.paxClass ?? '',
      paxIndexE4: cls?.index ? Math.round(cls.index * 10000) : 10000,
      isLadies: cls?.isLadies ?? false,
      isFun:
        (cls?.category ?? '').toUpperCase() === 'FUN' || (cls?.name ?? '').toUpperCase() === 'FUN',
      isRookie: p.isRookie,
      runGroupId: runGroupId(p.runGroup),
    };
    for (const [from, to, how] of RESULT_FIELDS) row[to] = convert(p[from], how);
    return v.parse(ParticipantDataSchema, row);
  }

  /** @param {v.InferOutput<typeof RunSchema>} r */
  function run(r) {
    const penalty = r.isDnf ? 'dnf' : r.isOff ? 'off' : r.getsRerun ? 'rerun' : '';
    const finished = r.finishTimestamp == null ? Number.NaN : new Date(r.finishTimestamp).getTime();
    return v.parse(RunDataSchema, {
      participantId: ids.rowId(eventId, r.participantId),
      runNumber: int(r.runNumber),
      driverRunNumber: int(r.driverRunNumber),
      session: int(r.session) || 1,
      runGroupId: runGroupId(r.runGroup),
      status: 'F',
      rawMs: ms(r.rawTime),
      cones: int(r.cones),
      penalty,
      totalMs: ms(r.totalTime),
      paxMs: ms(r.paxTime),
      splits: (r.splitTimes ?? []).map(ms),
      coneHits: (r.coneHits ?? []).map((h) => ({ station: int(h.station), cones: int(h.cones) })),
      finishedAt: Number.isFinite(finished) ? finished : null,
      rankOverall: int(r.rankOverall),
      rankClass: int(r.rankClass),
      rankPax: int(r.rankPax),
      rankOverallChange: int(r.rankOverallChange),
      rankClassChange: int(r.rankClassChange),
      rankPaxChange: int(r.rankPaxChange),
      timeOffBestMs: ms(r.timeOffBest),
      timeOffPaxMs: ms(r.timeOffPax),
    });
  }

  /** @param {v.InferOutput<typeof QueueSchema>} q */
  function queued(q) {
    const rowId = ids.rowId(eventId, q.id);
    const existing = rowsById.get(`run:${rowId}`);
    // A run RM 2.3 already finished stays finished.
    if (existing?.status === 'F') return;
    put(
      'run',
      rowId,
      v.parse(RunDataSchema, {
        participantId: ids.rowId(eventId, q.participantId),
        runNumber: int(q.runNumber),
        driverRunNumber: int(q.driverRunNumber),
        session: int(q.session) || 1,
        status: 'Q',
      }),
    );
  }

  /** Apply a participant's changed stats onto what the server has. */
  function stats(/** @type {v.InferOutput<typeof StatsSchema>} */ s) {
    const rowId = ids.find(eventId, s.id);
    const existing = rowId === null ? undefined : rowsById.get(`participant:${rowId}`);
    if (rowId === null || !existing) return;
    const row = { ...existing };
    for (const [from, to, how] of RESULT_FIELDS) {
      const value = /** @type {Record<string, any>} */ (s)[from];
      if (value !== undefined) row[to] = convert(value, how);
    }
    const checked = v.parse(ParticipantDataSchema, row);
    rowsById.set(`participant:${rowId}`, checked);
    put('participant', rowId, checked);
  }

  /** The event's live rows, by `kind:rowId`, kept current as this request changes them. */
  const rowsById = new Map(
    type === 'full' ? [] : rows.list(eventId).map((r) => [`${r.kind}:${r.rowId}`, r.data]),
  );

  switch (type) {
    case 'full': {
      for (const p of data.participants) {
        const legacy = p.id ?? p._id;
        if (!legacy) continue;
        const rowId = ids.rowId(eventId, legacy);
        const row = participant(p);
        rowsById.set(`participant:${rowId}`, row);
        put('participant', rowId, row);
      }
      for (const r of data.runs) {
        const legacy = r.id ?? r._id;
        if (!legacy) continue;
        const rowId = ids.rowId(eventId, legacy);
        const row = run(r);
        rowsById.set(`run:${rowId}`, row);
        put('run', rowId, row);
      }
      for (const q of data.queue) queued(q);
      events.setFields(
        eventId,
        {
          name: '',
          date: `${data.dateInt.slice(0, 4)}-${data.dateInt.slice(4, 6)}-${data.dateInt.slice(6, 8)}`,
          seasonName: data.season,
          eventNumber: int(data.eventNumber),
          locationName: data.location,
          conePenaltyMs: 0,
          maxRunsPerDriver: 0,
          sessions: 1,
          currentSession: 1,
          runGroups: groups,
        },
        mark,
      );
      groupsChanged = false;
      break;
    }
    case 'newrun':
    case 'delrun': {
      const legacy = data.r.id ?? data.r._id;
      if (legacy) {
        const rowId = ids.rowId(eventId, legacy);
        const row = type === 'newrun' ? run(data.r) : null;
        if (row) rowsById.set(`run:${rowId}`, row);
        else rowsById.delete(`run:${rowId}`);
        put('run', rowId, row);
      }
      stats(data.p);
      for (const c of data.c) stats(c);
      break;
    }
    case 'initq': {
      for (const [key, row] of rowsById) {
        if (key.startsWith('run:') && row?.status === 'Q') {
          rowsById.delete(key);
          put('run', Number(key.slice(4)), null);
        }
      }
      for (const q of data.q) queued(q);
      break;
    }
    case 'addq':
      queued(data.q);
      break;
    case 'delq': {
      const rowId = ids.find(eventId, data.q);
      if (rowId !== null && rowsById.get(`run:${rowId}`)?.status === 'Q') {
        rowsById.delete(`run:${rowId}`);
        put('run', rowId, null);
      }
      break;
    }
    case 'reg': {
      const legacy = data.id ?? data._id;
      if (legacy) {
        const rowId = ids.rowId(eventId, legacy);
        const row = participant(data);
        rowsById.set(`participant:${rowId}`, row);
        put('participant', rowId, row);
      }
      break;
    }
  }

  if (groupsChanged) events.setRunGroups(eventId, groups);

  // RM 2.3 sends no stats: work them out from the places and counts it sent.
  if ([...changed.values()].some((c) => c.kind === 'participant') || type === 'full') {
    const people = [...rowsById.entries()]
      .filter(([key, row]) => key.startsWith('participant:') && row)
      .map(([key, row]) => ({ id: Number(key.slice(12)), ...row }));
    put('stats', 0, statsOf(people));
  }

  const seq = changed.size > 0 || type === 'full' ? events.bumpSeq(eventId) : current.seq;
  return {
    needFull: false,
    eventId,
    pathId: current.pathId,
    update:
      type === 'full'
        ? { pathId: current.pathId, seq, full: true, removed: false, event: null, rows: [] }
        : changed.size > 0
          ? {
              pathId: current.pathId,
              seq,
              full: false,
              removed: false,
              event: groupsChanged ? { runGroups: groups } : null,
              rows: [...changed.values()],
            }
          : null,
  };
}

/**
 * Top times and fun awards from participants' places and counts, by RM 3's rules (axtimerm
 * server/src/domain/scoring/stats.js): men's and women's include FUN drivers, PAX is PAX place 1,
 * and a count goes to the first driver in overall order with the highest count.
 * @param {(Record<string, any> & { id: number })[]} people
 * @returns {v.InferOutput<typeof StatsDataSchema>}
 */
export function statsOf(people) {
  // Overall order: placed drivers by place, then the rest, each by row id.
  const ordered = [...people].sort(
    (a, b) =>
      (a.rankOverall || Number.POSITIVE_INFINITY) - (b.rankOverall || Number.POSITIVE_INFINITY) ||
      a.id - b.id,
  );
  const timed = ordered.filter((p) => p.rankOverall > 0);
  const NO_TIME = { participantId: null, ms: 0 };
  /** @param {Record<string, any> | undefined} p */
  const time = (p) => (p ? { participantId: p.id, ms: p.bestMs } : NO_TIME);
  /** The first driver in overall order with the highest count. @param {string} field */
  const most = (field) => {
    /** @type {{ participantId: number | null, count: number }} */
    let best = { participantId: null, count: 0 };
    for (const p of ordered)
      if (p[field] > best.count) best = { participantId: p.id, count: p[field] };
    return best;
  };
  const paxWinner = people.find((p) => p.rankPax === 1);
  return v.parse(StatsDataSchema, {
    ttod: time(timed[0]),
    pax: paxWinner ? { participantId: paxWinner.id, ms: paxWinner.bestPaxMs } : NO_TIME,
    mens: time(timed.find((p) => !p.isLadies)),
    womens: time(timed.find((p) => p.isLadies)),
    fun: time(timed.find((p) => p.isFun)),
    coneKiller: most('totalCones'),
    mostDnfs: most('totalDnfs'),
    mostReruns: most('totalReruns'),
  });
}
