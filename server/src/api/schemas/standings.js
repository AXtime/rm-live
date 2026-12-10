// SPDX-License-Identifier: AGPL-3.0-only
import * as v from 'valibot';

// The season standings RM 3 sends whole (L14, conversion/sync-protocol.md "Season standings").
// Names and points only, as on a printed standings sheet: valibot objects drop unknown keys, so a
// member id or anything else RM might add is never stored. Points are integers × 1000.

/** Most counting events in a season, and most drivers on one board. */
export const MAX_EVENTS = 60;
export const MAX_ENTRIES = 5000;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const int = v.pipe(
  v.number('must be a number'),
  v.integer('must be a whole number'),
  v.safeInteger(),
);
const count = v.pipe(int, v.minValue(0, 'must be 0 or more'));
/** @param {number} max */
const text = (max) =>
  v.pipe(v.string('must be text'), v.maxLength(max, `at most ${max} characters`));

export const YearSchema = v.pipe(int, v.minValue(1990, 'must be 1990 or later'), v.maxValue(2200));

const EntrySchema = v.object({
  name: text(120),
  classKey: v.optional(text(50), ''),
  rank: v.pipe(int, v.minValue(1)),
  priorRank: v.nullable(v.pipe(int, v.minValue(1))),
  totalE3: count,
  totalWithDropsE3: count,
  eventCount: count,
  qualified: v.boolean('must be true or false'),
  // Points at each counting event, in `events` order: 0 where the driver entered but scored
  // nothing, null where they didn't enter.
  points: v.pipe(v.array(v.nullable(count)), v.maxLength(MAX_EVENTS)),
  // Indexes into `events` of the attended events left out of the total with drops.
  dropped: v.optional(v.pipe(v.array(count), v.maxLength(MAX_EVENTS)), []),
});

const board = v.optional(v.pipe(v.array(EntrySchema), v.maxLength(MAX_ENTRIES)), []);

export const StandingsBodySchema = v.object({
  protocol: v.literal(1, 'must be 1'),
  rmVersion: v.optional(text(40), ''),
  epoch: v.pipe(v.string(), v.regex(UUID, 'must be a UUID')),
  seq: count,
  year: YearSchema,
  season: v.object({
    name: v.optional(text(200), ''),
    classMaxEvents: v.optional(count, 0),
    paxMaxEvents: v.optional(count, 0),
    eventsToQualify: v.optional(count, 0),
  }),
  events: v.pipe(
    v.array(
      v.object({
        liveId: v.nullable(v.pipe(v.string(), v.regex(UUID, 'must be a UUID'))),
        date: v.pipe(v.string(), v.regex(/^\d{4}-\d{2}-\d{2}$/, 'must be YYYY-MM-DD')),
        name: v.optional(text(200), ''),
        eventNumber: v.optional(count, 0),
      }),
    ),
    v.maxLength(MAX_EVENTS),
  ),
  boards: v.object({ class: board, pax: board, ladies: board, rookie: board }),
});

export const StandingsRemoveSchema = v.object({
  protocol: v.literal(1, 'must be 1'),
  epoch: v.pipe(v.string(), v.regex(UUID, 'must be a UUID')),
  seq: count,
});

/** @typedef {v.InferOutput<typeof StandingsBodySchema>} StandingsBody */
/** What live keeps of a send: the season, its events and the boards. */
/** @typedef {Pick<StandingsBody, 'season' | 'events' | 'boards'>} StandingsData */
