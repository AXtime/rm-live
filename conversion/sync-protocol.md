# RM 3 ↔ RM Live sync protocol, v1

The API that RM 3 calls on RM Live to publish live results and keep cloud backups. RM 3's side is planned in `SeeTrai/axtimerm` `conversion/phase-10-live-server.md` (sender P10.3, backups P10.6), with its own copy at `conversion/sync-protocol.md` there. **The two files must agree**: change both in the same week, and bump `protocol` for any change that isn't backward compatible.

RM 2.3 does not use this API. It keeps its old calls (`/api/olr`, `/api/results`, `/api/backup`, `/api/version/latest`, `/api/upgrade`) through the compatibility layer (plan chunk L4).

Status: agreed shape from the Phase 10 thread (2026-12-09), with the additions marked **(proposed)** sent back to it for confirmation.

## Basics
- **Base URL**: `https://live.axti.me`. RM never needs the club's subdomain; the key says which club it is.
- **Auth**: `Authorization: Bearer <club key>`. The key is a random secret that a club Admin creates on RM Live and pastes into RM's club settings. RM Live stores only a hash. A rotated or revoked key gets 401 straight away. Keys never go in URLs.
- **Bodies**: JSON, `Content-Type: application/json`, and `Content-Encoding: gzip` for ingest.
- **Errors**: `{ "error": { "code", "message" } }`, the same as RM 3, with codes `validation` (400), `unauthorized` (401), `forbidden` (403), `not_found` (404), `too_large` (413), `rate_limited` (429, with `Retry-After` in seconds) and `internal` (500).
- **Times** are integer milliseconds, and PAX indexes integers in ten-thousandths, as in RM 3. Timestamps are epoch ms. Dates are `YYYY-MM-DD`.

## `GET /api/v1/hello` (proposed)
Checks a key and tells RM where the club's site is.

```json
200 { "protocol": 1, "club": { "name": "Northwest Region", "slug": "nwr", "url": "https://nwr.axti.me" } }
```

## `POST /api/v1/ingest`
Publishes changes to one or more events.

```json
{
  "protocol": 1,
  "events": [
    {
      "liveId": "7b0c2f9e-5d0b-4a52-9a43-1f2d0f6b8c11",
      "full": false,
      "changes": [
        { "id": 1042, "kind": "event", "rowId": 17, "deleted": false, "data": { } },
        { "id": 1043, "kind": "participant", "rowId": 220, "deleted": false, "data": { } },
        { "id": 1044, "kind": "run", "rowId": 3301, "deleted": true },
        { "id": 1045, "kind": "stats", "rowId": 17, "deleted": false, "data": { } }
      ]
    }
  ]
}
```

- **`liveId`** (proposed: a UUID): RM generates it once per event and stores it on the event, so it stays the same after a restore onto another laptop. RM Live keys events by club and `liveId`.
- **`id`** is the change id, from RM's outbox. It must increase over time for each install (proposed). RM Live applies a change to a row only if its `id` is higher than the last change it applied to that row. A retried or late batch is therefore harmless: ingest is idempotent.
- **`kind`** is one of `event`, `participant`, `run`, `stats`, and (proposed) `queue`. **`rowId`** is RM's id for that row (the event id for `event` and `stats`, and `0` for `queue`).
- **`deleted: true`** removes the row, and `data` is left out.
- **`full: true`** means the changes are the whole event: RM Live replaces everything it holds for that event in one transaction, so viewers never see it half empty, and resets the per-row marks. RM sends `full` the first time it publishes an event, when RM Live asks for it, and for every event after a restore.
- The whole request is validated first. If anything is invalid, nothing is applied and RM Live answers 400.
- Size limit: 5 MB gzipped per request. Rate limit: generous for one laptop at a busy event (a run every few seconds), with 429 beyond it.

**Response**

```json
200 { "ok": true, "events": [ { "liveId": "7b0c…", "url": "https://nwr.axti.me/e/2027-04-12-season-opener", "resync": false } ] }
```

`resync: true` asks RM to send that event again with `full: true`. RM Live asks when it gets changes for an event it doesn't have, or when its copy is damaged.

### What `data` holds
Only what a public results sheet shows. RM Live drops any other field rather than storing it. RM must never send member ids, external (MSR) ids, notes, tech, payment or check-in state, or any contact details.

| kind | fields |
|---|---|
| `event` | `name`, `date`, `seasonName`, `eventNumber`, `locationName`, `timeZone`, `conePenaltyMs`, `maxRunsPerDriver`, `sessions`, `currentSession`, `currentRunGroupId`, `isLive`, `runGroups: [{ id, name, color, label }]` |
| `participant` | `firstName`, `lastName`, `carNumber`, `carYear`, `carMake`, `carModel`, `carColor`, `className`, `paxClass`, `paxIndexE4`, `isLadies`, `isFun`, `isRookie`, `runGroupId`, and the result columns `bestMs`, `bestPaxMs`, `totalRuns`, `countedRuns`, `totalCones`, `totalDnfs`, `totalReruns`, `rankOverall`, `rankClass`, `rankPax`, `diffOverallMs`, `diffPrevOverallMs`, `diffClassMs`, `diffPrevClassMs`, `diffPaxMs`, `diffPrevPaxMs`, `classPointsE3`, `paxPointsE3` |
| `run` | `participantId`, `runNumber`, `driverRunNumber`, `session`, `runGroupId`, `status` (`Q` / `F`), `rawMs`, `cones`, `penalty` (`''`, `dnf`, `off`, `rerun`), `totalMs`, `paxMs`, `splits: [ms]`, `coneHits: [{ station, cones }]`, `finishedAt`, `rankOverall`, `rankClass`, `rankPax`, `rankOverallChange`, `rankClassChange`, `rankPaxChange`, `timeOffBestMs`, `timeOffPaxMs` |
| `stats` | RM's `event_stats` object (TTOD, PAX TTOD, ladies, cone killer and so on), stored as given after a size check |
| `queue` (proposed) | `{ entries: [{ runId, participantId, runNumber, driverRunNumber }] }`, replacing the whole queue, for the "next up" strip |

## Cloud backups
Data-only backups of the club's RM data (D-05), which RM can list and restore (D-06).

| Call | Does |
|---|---|
| `POST /api/v1/backups` | Body is the raw zip (`Content-Type: application/zip`), with headers `X-Backup-Label` (up to 100 characters) and `X-Backup-Format: axtbak`. Limit 200 MB. Returns `201 { item }`. |
| `GET /api/v1/backups` | `200 { items: [{ id, label, format, createdAt, size, sha256 }] }`, newest first. `format` is `axtbak` for RM 3 backups or `rm2` for the club's old RM 2.3 cloud backups (NR-12), which RM 3 can restore through its RM 2.x importer. |
| `GET /api/v1/backups/:id` | Streams the zip, with `Content-Length` and an `X-Backup-Sha256` header so RM can check it before restoring. |
| `DELETE /api/v1/backups/:id` | `204`. |

Backups are encrypted at rest and only reachable by the club's key or by the club's Admins and Managers on the website.

**Open point for RM's P10.6**: an `.axtbak` holds every club on the install, but a club key covers one club. RM should upload a single-club backup, or at least refuse to upload when the install has more than one club.
