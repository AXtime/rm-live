// SPDX-License-Identifier: AGPL-3.0-only
import * as v from 'valibot';

// The ingest body RM 3 sends (conversion/sync-protocol.md). Each kind's data keeps only the
// results-sheet fields the protocol lists: valibot objects drop unknown keys, so anything else RM
// might send (or a future RM sends by mistake) is never stored.

export const PROTOCOL = 1;

/** Most changes in one request: a whole event of a big club, with room to spare. */
export const MAX_CHANGES = 20_000;

/** Most days of one multi-day event (RM has no limit; a week is far beyond what clubs run). */
const MAX_DAYS = 14;

/** Most announcements RM sends with an event, and the longest (sync-protocol "Announcements"). */
const MAX_ANNOUNCEMENTS = 20;
const MAX_ANNOUNCEMENT_LENGTH = 280;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const int = v.pipe(
  v.number('must be a number'),
  v.integer('must be a whole number'),
  v.safeInteger(),
);
const nullableInt = v.nullable(int);
/** @param {number} max */
const text = (max) =>
  v.pipe(v.string('must be text'), v.maxLength(max, `at most ${max} characters`));
const bool = v.boolean('must be true or false');

export const EventDataSchema = v.object({
  name: text(200),
  date: v.pipe(v.string(), v.regex(/^\d{4}-\d{2}-\d{2}$/, 'must be YYYY-MM-DD')),
  seasonName: v.optional(text(200), ''),
  eventNumber: v.optional(int, 0),
  locationName: v.optional(text(200), ''),
  conePenaltyMs: v.optional(int, 0),
  maxRunsPerDriver: v.optional(int, 0),
  sessions: v.optional(int, 1),
  currentSession: v.optional(int, 1),
  runGroups: v.optional(
    v.pipe(
      v.array(v.object({ id: int, name: text(50), color: text(30), label: text(20) })),
      v.maxLength(50),
    ),
    [],
  ),
  // A6: the run group on course now, and what the event announced, newest first.
  currentRunGroupId: v.optional(nullableInt, null),
  announcements: v.optional(
    v.pipe(
      v.array(
        v.object({
          id: int,
          text: text(MAX_ANNOUNCEMENT_LENGTH),
          runGroupId: v.optional(nullableInt, null),
          at: int,
          showUntil: int,
        }),
      ),
      v.maxLength(MAX_ANNOUNCEMENTS),
    ),
    [],
  ),
  // L22: the multi-day event this day belongs to (sync-protocol "Multi-day events").
  multiDay: v.optional(
    v.nullable(
      v.pipe(
        v.object({
          name: v.optional(text(200), ''),
          dayNumber: v.pipe(int, v.minValue(1), v.maxValue(MAX_DAYS)),
          pointsFrom: v.optional(v.picklist(['combined', 'each_day']), 'combined'),
          missingDay: v.optional(v.picklist(['unranked', 'after']), 'unranked'),
          days: v.pipe(
            v.array(
              v.object({
                liveId: v.nullable(
                  v.pipe(v.string(), v.regex(UUID, 'must be a UUID'), v.toLowerCase()),
                ),
                date: v.optional(v.pipe(v.string(), v.regex(/^(\d{4}-\d{2}-\d{2})?$/)), ''),
                name: v.optional(text(200), ''),
              }),
            ),
            v.minLength(1),
            v.maxLength(MAX_DAYS),
          ),
        }),
        v.check((m) => m.dayNumber <= m.days.length, 'dayNumber must be one of the listed days'),
      ),
    ),
    null,
  ),
});

const RESULT_FIELDS = /** @type {const} */ ([
  'bestMs',
  'bestPaxMs',
  'totalRuns',
  'countedRuns',
  'totalCones',
  'totalDnfs',
  'totalReruns',
  'rankOverall',
  'diffOverallMs',
  'diffPrevOverallMs',
  'rankPax',
  'diffPaxMs',
  'diffPrevPaxMs',
  'paxPointsE3',
  'rankClass',
  'diffClassMs',
  'diffPrevClassMs',
  'classPointsE3',
]);

/** A day-2-or-later entry's combined results (sync-protocol "Multi-day events"). */
export const COMBINED_FIELDS = /** @type {const} */ ([
  'combinedMs',
  'combinedPaxMs',
  'combinedDays',
  'rankCombinedOverall',
  'diffCombinedOverallMs',
  'diffPrevCombinedOverallMs',
  'rankCombinedPax',
  'diffCombinedPaxMs',
  'diffPrevCombinedPaxMs',
  'rankCombinedClass',
  'diffCombinedClassMs',
  'diffPrevCombinedClassMs',
  'combinedFlags',
]);

export const ParticipantDataSchema = v.object({
  firstName: text(100),
  lastName: text(100),
  carNumber: text(20),
  carYear: v.optional(nullableInt, null),
  carMake: v.optional(text(100), ''),
  carModel: v.optional(text(100), ''),
  carColor: v.optional(text(100), ''),
  className: v.optional(text(50), ''),
  paxClass: v.optional(text(50), ''),
  paxIndexE4: v.optional(int, 10000),
  isLadies: v.optional(bool, false),
  isFun: v.optional(bool, false),
  isRookie: v.optional(bool, false),
  runGroupId: v.optional(nullableInt, null),
  ...Object.fromEntries(RESULT_FIELDS.map((f) => [f, v.optional(int, 0)])),
  // L22: on day 2 and later of a multi-day event only, so they have no default: an entry of
  // any other event stores none of them.
  ...Object.fromEntries(COMBINED_FIELDS.map((f) => [f, v.optional(int)])),
  dayBestMs: v.optional(v.pipe(v.array(int), v.maxLength(MAX_DAYS))),
  dayBestPaxMs: v.optional(v.pipe(v.array(int), v.maxLength(MAX_DAYS))),
  previousDayId: v.optional(nullableInt),
});

export const RunDataSchema = v.object({
  participantId: int,
  runNumber: int,
  driverRunNumber: v.optional(int, 0),
  session: v.optional(int, 1),
  runGroupId: v.optional(nullableInt, null),
  status: v.picklist(['Q', 'F'], 'must be Q or F'),
  rawMs: v.optional(int, 0),
  cones: v.optional(int, 0),
  penalty: v.optional(v.picklist(['', 'dnf', 'off', 'rerun'], "must be '', dnf, off or rerun"), ''),
  totalMs: v.optional(int, 0),
  paxMs: v.optional(int, 0),
  splits: v.optional(v.pipe(v.array(int), v.maxLength(20)), []),
  coneHits: v.optional(
    v.pipe(v.array(v.object({ station: int, cones: int })), v.maxLength(50)),
    [],
  ),
  finishedAt: v.optional(nullableInt, null),
  rankOverall: v.optional(int, 0),
  rankClass: v.optional(int, 0),
  rankPax: v.optional(int, 0),
  rankOverallChange: v.optional(int, 0),
  rankClassChange: v.optional(int, 0),
  rankPaxChange: v.optional(int, 0),
  timeOffBestMs: v.optional(int, 0),
  timeOffPaxMs: v.optional(int, 0),
});

// RM's event stats (axtimerm server/src/domain/scoring/stats.js): each category names a
// participant and a time or a count. Only these categories and fields are kept.
const participantRef = v.optional(v.nullable(v.union([int, text(40)])), null);
const TimeStat = v.optional(v.object({ participantId: participantRef, ms: v.optional(int, 0) }), {
  participantId: null,
  ms: 0,
});
const CountStat = v.optional(
  v.object({ participantId: participantRef, count: v.optional(int, 0) }),
  { participantId: null, count: 0 },
);

// RM's event numbers (RM phase 18 P18.7, "Event numbers" in sync-protocol.md): counts only, sent
// when the club shares them; null when it doesn't, which drops any we had. Only for show, so ones
// out of shape are dropped (null) rather than refusing the whole send with the results in it.
const count = v.pipe(int, v.minValue(0, 'must be 0 or more'));
const NumbersSchema = v.object({
  entries: v.optional(count, 0),
  drivers: v.optional(count, 0),
  firstTimers: v.optional(count, 0),
  runs: v.optional(count, 0),
  cones: v.optional(count, 0),
  dnfs: v.optional(count, 0),
  reruns: v.optional(count, 0),
  runsPerHour: v.optional(count, 0),
  heats: v.optional(
    v.pipe(
      v.array(
        v.object({
          session: int,
          runs: v.optional(count, 0),
          runsPerHour: v.optional(count, 0),
        }),
      ),
      v.maxLength(20, 'at most 20 heats'),
    ),
    [],
  ),
  classes: v.optional(
    v.pipe(v.array(v.object({ name: text(50), count })), v.maxLength(100, 'at most 100 classes')),
    [],
  ),
});

export const StatsDataSchema = v.object({
  ttod: TimeStat,
  pax: TimeStat,
  mens: TimeStat,
  womens: TimeStat,
  fun: TimeStat,
  coneKiller: CountStat,
  mostDnfs: CountStat,
  mostReruns: CountStat,
  numbers: v.fallback(v.optional(v.nullable(NumbersSchema), null), null),
});

const SHA256 = v.pipe(
  v.string('must be text'),
  v.regex(/^[0-9a-f]{64}$/i, 'must be a SHA-256 in hex'),
  v.toLowerCase(),
);

// A public photo (L18, RM 3 phase 13): the files come first by fingerprint; the record names
// them. Only the photo's own words and its cars (RM entry ids) are kept: never who sent it.
export const PhotoDataSchema = v.object({
  photoKind: v.picklist(['event', 'vehicle'], 'must be event or vehicle'),
  sha256: SHA256,
  thumbSha256: SHA256,
  width: v.pipe(int, v.minValue(1), v.maxValue(12000)),
  height: v.pipe(int, v.minValue(1), v.maxValue(12000)),
  caption: v.optional(text(200), ''),
  credit: v.optional(text(80), ''),
  takenAt: v.optional(nullableInt, null),
  participantIds: v.optional(v.pipe(v.array(int), v.maxLength(20)), []),
});

const DATA = {
  photo: PhotoDataSchema,
  event: EventDataSchema,
  participant: ParticipantDataSchema,
  run: RunDataSchema,
  stats: StatsDataSchema,
};

const ChangeSchema = v.pipe(
  v.object({
    id: v.pipe(int, v.minValue(1, 'must be at least 1')),
    kind: v.picklist(
      ['event', 'participant', 'run', 'stats', 'photo'],
      'must be event, participant, run, stats or photo',
    ),
    rowId: v.pipe(int, v.minValue(0, 'must not be negative')),
    deleted: bool,
    data: v.optional(v.unknown(), null),
  }),
  v.rawTransform(({ dataset, addIssue, NEVER }) => {
    const change = dataset.value;
    if (change.deleted) return { ...change, data: null };
    const parsed = v.safeParse(DATA[change.kind], change.data);
    if (!parsed.success) {
      const issue = parsed.issues[0];
      const path = v.getDotPath(issue);
      addIssue({ message: `data${path ? `.${path}` : ''}: ${issue.message}` });
      return NEVER;
    }
    return { ...change, data: /** @type {Record<string, unknown>} */ (parsed.output) };
  }),
);

const EventChangesSchema = v.pipe(
  v.object({
    liveId: v.pipe(v.string(), v.regex(UUID, 'must be a UUID'), v.toLowerCase()),
    full: bool,
    changes: v.array(ChangeSchema),
  }),
  v.check(
    (e) => !e.full || e.changes.every((c) => c.id === e.changes[0]?.id),
    'a whole-event send must give every change the same id',
  ),
  v.check(
    (e) => !e.full || e.changes.some((c) => c.kind === 'event' && !c.deleted),
    'a whole-event send must include the event',
  ),
);

export const IngestSchema = v.pipe(
  v.object({
    protocol: v.literal(PROTOCOL, `must be ${PROTOCOL}`),
    rmVersion: v.optional(text(40), ''),
    epoch: v.pipe(v.string(), v.regex(UUID, 'must be a UUID'), v.toLowerCase()),
    events: v.pipe(v.array(EventChangesSchema), v.maxLength(500)),
  }),
  v.check(
    (b) => new Set(b.events.map((e) => e.liveId)).size === b.events.length,
    'each event may appear once per request',
  ),
);

/** @typedef {v.InferOutput<typeof IngestSchema>} IngestBody */
/** @typedef {IngestBody['events'][number]} IngestEvent */
/** @typedef {IngestEvent['changes'][number]} IngestChange */
