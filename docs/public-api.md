# Public results API and live updates

What the live results pages (L5) and anyone else read from a club's address, `<slug>.axti.me`. It serves only the results-sheet fields RM sends ([conversion/sync-protocol.md](../conversion/sync-protocol.md)). No login is needed. Events that RM removed, or that the club hid, don't appear.

## HTTP
- `GET /api/v1/events?limit=50` returns the club's events, newest first: `{ events: [{ pathId, name, date, seasonName, eventNumber, locationName, updatedAt, entries, topTime }] }`. `entries` is how many drivers; `topTime` is the top time of the day as `{ firstName, lastName, carNumber, className, ms }`, or null until RM sends one. `multiDay` is null, or for a day of a multi-day event (L22) `{ name, dayNumber, dayCount, pointsFrom, missingDay, days: [{ dayNumber, date, name, pathId }] }`, where `pathId` is null for a day not on live; `combinedTop` is, on day 2 or later, who leads the combined results (same shape as `topTime`, `ms` the combined time), else null. `limit` is 1 to 200.
- `GET /api/v1/events/seasons` lists every season of the club's events, the one with the latest event first: `{ seasons: [{ season, events, firstDate, lastDate }] }`. `season` is RM's season name, else the event's year, else `Other`.
- `GET /api/v1/events?season=<season>` lists that season's events, newest first, in the same shape as above (`limit` 1 to 200, default 200).
- `GET /api/v1/events/<pathId>` returns one event, whole:
  - `{ event, seq, participants, runs, stats, notBack }`.
  - `event` has the event fields RM sends (`name`, `date`, `runGroups`, …) plus `pathId` and `updatedAt`.
  - `event.currentRunGroupId` is the run group on course (an id in `runGroups`, or null), and `event.announcements` is what the event announced, newest first: `[{ id, text, runGroupId, at, showUntil }]` (A6). `runGroupId` is null for everyone, and `at` and `showUntil` are epoch milliseconds by RM's clock: show one as news until `showUntil`. Tell messages apart by `id` and `at` together. Both come with live updates, and only the day of the event makes them news.
  - `participants` and `runs` carry RM's row id as `id`, and runs point to their driver with `participantId`.
  - `stats` is RM's eight categories, or null.
  - `event.multiDay` is as in the list above (L22). On day 2 or later, each participant also has RM's combined fields (`combinedMs`, `rankCombinedOverall`, `dayBestMs`, …, see sync-protocol "Multi-day events"), and `notBack` lists the earlier days' drivers who didn't come back: their last day's entry with `dayNumber`, that day's `pathId` and `dayBestMs`/`dayBestPaxMs` up to this day (0 after they stopped). It is empty otherwise, and for days whose next day isn't on live.
  - A live update never carries `multiDay`: when the days change, viewers get `full: true` and load the event again.
  - `seq` is the event's update number (see below).
- `GET /api/v1/events/<pathId>/photos` returns the event's public photos (L19), newest first: `{ items: [{ id, kind, url, thumbUrl, width, height, caption, credit, takenAt, participantIds }] }`. `kind` is `event` or `vehicle` (a car's photo from check-in or tech). `url` (display copy, up to 2048 px) and `thumbUrl` (480 px) are absolute. `participantIds` are the tagged drivers' row ids. The list is empty when the club sends no photos, or when this server takes none.
- `GET /api/v1/photos/recent?limit=12` returns the club's newest photos across the events its pages show (L20): `{ items: [{ id, pathId, eventName, thumbUrl, width, height, caption }] }`. `limit` is 1 to 24.
- `POST /api/v1/events/<pathId>/photos/<id>/report` with `{ reason, note }` reports a photo to the club's Admins (L20). `reason` is `me`, `inappropriate` or `other`; `note` is optional, up to 500 characters. Answers `201`, `404` for an unknown photo, and `429` with `Retry-After` past 10 reports an hour from one address. Nothing about the person reporting is kept.
- `GET /api/v1/source` (any host) returns `{ url, version }`, which is where the running version's source is published.

## Live updates (socket.io 4, path `/socket.io`)
Connect on the club's own address; any other host is refused with `not_found`. Sockets only push: nothing a viewer sends changes data.

- **Join an event:** `emit('join', pathId, ack)` answers `{ ok: true, seq }` or `{ ok: false, error }`. The errors are:
  - `not_found`
  - `validation`
  - `too_many_events` (3 events at once per connection)
  - `too_many_requests` (30 joins a minute)
- **Leave an event:** `emit('leave', pathId)`.
- **Updates:** `on('update', u)` delivers `{ pathId, seq, full, removed, event, rows, photos }`.
  - `seq` goes up by one for each upload from RM that changed the event.
  - `full: true` means RM sent the event whole: load it again over HTTP.
  - `removed: true` means RM took the event down.
  - `event` holds new event fields when they changed, or null.
  - `rows` is `[{ kind: 'participant' | 'run' | 'stats', id, data }]`, with `data` null when the row was removed. Only the latest change to each row is included.
  - `photos: true` means the event's photos changed (added, removed, retagged, or a file arrived): load them again over HTTP. It is false or missing otherwise; after an update with `full: true`, load the photos again too.

**How a page stays correct:**
1. Load the event over HTTP, which gives `seq`, and join. The join's answer also has `seq`: the event's update number when you joined. If it is higher than the snapshot's, an update was sent before you joined and won't be sent again, so load the event again.
2. Apply updates in order. Ignore updates whose `seq` is at or below the one you have. If an update's `seq` isn't the last one plus one, or `full` is true, load the event again.
3. After a reconnect, join again and compare its `seq` the same way.
4. A snapshot whose `seq` is below the highest `seq` you've seen (from an update or a join) is already out of date: load again. A join answered `not_found` means the event was removed.

The car queue is the runs with `status: 'Q'`, in run order.

## Posted results reports (club address)
- `GET /api/v1/reports?limit=` lists the club's posted results reports, newest first: `{ reports: [{ id, name, season, eventNumber, eventDate, postedAt }] }`.
- `GET /api/v1/reports?season=<season>` lists one season's reports, latest event first (`limit` 1 to 200, default 200).
- `GET /api/v1/reports/seasons` counts every season's reports, the one with the latest event first, and the total: `{ seasons: [{ season, reports }], total }`. `season` is the report's season, else its event's year, else `Other`.
- `GET /api/v1/reports/<id>` returns one: `{ report }`.
- `GET /api/v1/reports/<id>/html` returns the HTML exactly as RM made it, under `Content-Security-Policy: sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:; frame-ancestors 'self'`. Show it in an `<iframe sandbox>`.

## Platform lists (live.axti.me)
- `GET /api/v1/live/today` lists events live today in every active club, today being each club's own day in its time zone: `{ events: [{ club: { slug, name }, name, seasonName, eventNumber, locationName, date, url }] }`.
- `GET /api/v1/live/results` lists the latest 20 posted reports from every active club. With `?days=7&limit=5` it lists the last week's 5. Each has `club` and `url`.
- `GET /api/v1/live/clubs` lists the active clubs: `{ clubs: [{ slug, name, shortName, url }] }`.

