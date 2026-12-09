# Public results API and live updates

What the live results pages (L5) and anyone else read from a club's address, `<slug>.axti.me`. It serves only the results-sheet fields RM sends ([conversion/sync-protocol.md](../conversion/sync-protocol.md)). No login is needed. Events that RM removed, or that the club hid, don't appear.

## HTTP
- `GET /api/v1/events?limit=50` returns the club's events, newest first: `{ events: [{ pathId, name, date, seasonName, eventNumber, locationName, updatedAt }] }`. `limit` is 1 to 200.
- `GET /api/v1/events/<pathId>` returns one event, whole:
  - `{ event, seq, participants, runs, stats }`.
  - `event` has the event fields RM sends (`name`, `date`, `runGroups`, …) plus `pathId` and `updatedAt`.
  - `participants` and `runs` carry RM's row id as `id`, and runs point to their driver with `participantId`.
  - `stats` is RM's eight categories, or null.
  - `seq` is the event's update number (see below).
- `GET /api/v1/source` (any host) returns `{ url, version }`, which is where the running version's source is published.

## Live updates (socket.io 4, path `/socket.io`)
Connect on the club's own address; any other host is refused with `not_found`. Sockets only push: nothing a viewer sends changes data.

- **Join an event:** `emit('join', pathId, ack)` answers `{ ok: true, seq }` or `{ ok: false, error }`. The errors are:
  - `not_found`
  - `validation`
  - `too_many_events` (3 events at once per connection)
  - `too_many_requests` (30 joins a minute)
- **Leave an event:** `emit('leave', pathId)`.
- **Updates:** `on('update', u)` delivers `{ pathId, seq, full, removed, event, rows }`.
  - `seq` goes up by one for each upload from RM that changed the event.
  - `full: true` means RM sent the event whole: load it again over HTTP.
  - `removed: true` means RM took the event down.
  - `event` holds new event fields when they changed, or null.
  - `rows` is `[{ kind: 'participant' | 'run' | 'stats', id, data }]`, with `data` null when the row was removed. Only the latest change to each row is included.

**How a page stays correct:** load the event over HTTP, which gives `seq`. Then join and apply updates in order. If an update's `seq` isn't the last one plus one, or `full` is true, or the socket reconnected, load the event again. Ignore updates whose `seq` is at or below the one you have.

The car queue is the runs with `status: 'Q'`, in run order.
