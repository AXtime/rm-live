// SPDX-License-Identifier: AGPL-3.0-only
import * as v from 'valibot';

/** An event's address on its club's site, as chosen by ingest (`2027-04-11-season-opener`). */
export const PathIdSchema = v.pipe(
  v.string(),
  v.regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'not an event address'),
  v.maxLength(80),
);

export const EventListQuerySchema = v.object({
  limit: v.optional(
    v.pipe(
      v.string(),
      v.regex(/^\d{1,3}$/, 'must be a number from 1 to 200'),
      v.transform(Number),
      v.minValue(1, 'must be a number from 1 to 200'),
      v.maxValue(200, 'must be a number from 1 to 200'),
    ),
    '50',
  ),
});
