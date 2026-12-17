// SPDX-License-Identifier: AGPL-3.0-only
import * as v from 'valibot';

/** An event's address on its club's site, as chosen by ingest (`2027-04-11-season-opener`). */
export const PathIdSchema = v.pipe(
  v.string(),
  v.regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'not an event address'),
  v.maxLength(80),
);

const LimitSchema = v.pipe(
  v.string(),
  v.regex(/^\d{1,3}$/, 'must be a number from 1 to 200'),
  v.transform(Number),
  v.minValue(1, 'must be a number from 1 to 200'),
  v.maxValue(200, 'must be a number from 1 to 200'),
);

/** A season as the lists group them: RM's season name (up to 200 characters, as ingest takes), or a year. */
export const SeasonSchema = v.pipe(v.string(), v.minLength(1), v.maxLength(200));

/**
 * A club's events or sheets: the newest `limit` (50 unless given), or with `season` that
 * season's, up to `limit` (200 unless given: a whole season, which is never near that).
 */
export const SeasonListQuerySchema = v.object({
  season: v.optional(SeasonSchema),
  limit: v.optional(LimitSchema),
});
