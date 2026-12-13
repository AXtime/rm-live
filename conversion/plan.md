# Build plan: the new RM Live (live.axti.me)

How the new RM Live gets built, in chunks of one pull request each. Features and their IDs are in [feature-parity.md](feature-parity.md), and the API that RM 3 uses is in [sync-protocol.md](sync-protocol.md). Chris's decisions are in feature-parity.md under [Decisions](feature-parity.md#decisions-2026-12-08).

The legacy app (`legacy/rmlive`) is **reference only**: read it to learn what a feature did, then write new code. Never copy its code, and never copy the credentials found in it (SEC-01).

## Stack
The stack is the same as RM 3 ([AXtime/axtime-rm](https://github.com/AXtime/axtime-rm)), so the same people and agents can work on both, and code can move between them.

| Part | Choice |
|---|---|
| Runtime | Node 24 LTS (`>=24.11`), ES modules, JSDoc types checked by `tsc` |
| Server | Express 5, JSON API under `/api/v1`, valibot schemas, `{ error: { code, message } }` errors |
| Database | One SQLite file via `node:sqlite` (WAL, `synchronous=FULL`), numbered SQL migrations, SQL only in `server/src/db/repos/` |
| Realtime | socket.io 4, push only (no state changes from sockets), a per-event `seq` with snapshot on gap, the same rules as RM 3 |
| Auth | scrypt password hashes, `rml_sid` HttpOnly session cookie stored in SQLite, **host-only** (never `Domain=.axti.me`), permissions checked per route |
| Web | Vue 3 `<script setup>` in plain JS, Vite, Vue Router with lazy routes, Pinia, plain CSS with design tokens, `@lucide/vue` icons |
| Tests | `node:test` (domain, repos, API against a server on a random port, sockets), Playwright for smoke paths |
| Tooling | Biome 2, TypeScript 7 `tsc` over JSDoc, SPDX headers, license check, GitHub Actions CI |
| License | AGPL-3.0-only, like RM 3 (Chris, 2026-12-09): anyone running a changed copy for others must offer its source, so the site links to its source in the footer. Code shared with the iOS app goes in a separate MPL-2.0 repository |
| Files | Backups and posted reports go through one storage interface (`server/src/storage/storage.js`, L4b): local disk in development, an S3-compatible bucket in production (Cloudflare R2 or AWS S3, decided at L10), set by `storage`, `storageBucket`, `storageRegion`, `storageEndpoint` (`RMLIVE_STORAGE*`); bucket credentials come from `RMLIVE_STORAGE_ACCESS_KEY_ID` / `RMLIVE_STORAGE_SECRET_ACCESS_KEY` (for R2) or the standard AWS variables, from the environment only, never the config |
| Email | One mail interface: the development build writes mail to the console and `data/mail/`; production sends through **Amazon SES** (Chris, 2026-12-09) |

**Differences from RM 3.** RM Live is on the internet, not a club's LAN, so the security bar is higher than RM's "keep snoopers and cheaters out" on the points that matter there: hashed club keys, login and ingest rate limits, CSRF protection on cookie-authenticated writes, strict input validation, a Content Security Policy, and no stack traces in responses. It is **online by design**, so RM's offline rule (no outside requests) does not apply, but the web app still bundles its own fonts and icons and uses no CDNs or analytics.

**Club subdomains.** Each club is served at `<slug>.axti.me`, and the platform at `live.axti.me`. One wildcard DNS record and certificate cover every club, and middleware maps the host to a club. See the [subdomain plan](https://claude.ai/artifact/LvyEj4nUaEo5QF4ksUKhUW). Development uses `*.localhost` (for example `nwr.localhost:3000`), which browsers resolve to the local machine.

## Data model in brief
- **Accounts**: `users` (email, name, scrypt hash, verified-at), `sessions`, `email_tokens` (verify, reset, invite; single use, hashed, with expiry), `login_attempts`.
- **Clubs**: `clubs` (name, short name, slug, website, national body, time zone, status `pending` / `active` / `suspended`), `club_slug_history`, `club_keys` (hash, prefix for display, created and revoked times, `kind` `rm3` / `rm2-legacy`), `memberships` (user, club, role `admin` / `manager`, with room for `member`), `invitations`, `club_approvals` (near-duplicate queue), `audit_log`.
- **Results, source-neutral (NR-11)**: `events` (with the sender's `epoch` and a `removed_at` mark), `event_run_groups`, `participants`, `runs`, `event_stats`, and per-row change marks that outlive removals. The "next up" queue is the runs with status `Q`. Each row keeps its source (`rm3`, `rm2`, later `import:<format>`) and the source's own ids (`live_id` and row ids for RM 3, RM 2.3's `clubEventId` / `clubParticipantId` / `clubRunId`), so later imports line up (D-01). Only results-sheet fields are stored (Q-11): no member ids, contact details, notes or payment state.
- **Posted reports**: `reports` (RM 2.3 HTML reports, stored in file storage, served from a separate origin, Q-09).
- **Backups**: `backups` (club, label, format `axtbak` / `rm2`, size, sha256, storage key, created at, source), plus `legacy_backup_index` (hash of the old cloud key → backup) for NR-12.

All times are integer milliseconds and PAX indexes are integers in ten-thousandths, as in RM 3.

## Chunks
Each chunk is one PR, built on the one before. **IDs** are the feature-parity IDs it covers.

| Chunk | What it builds | IDs | Depends on |
|---|---|---|---|
| **L0 Foundations** | Repo setup mirroring RM 3: workspaces `server` and `web`, Biome, `tsc`, `node:test`, SPDX and license checks, CI, `AGENTS.md`. Server boot (config, log, SQLite with migrations, Express 5 app, health route, error handler, security headers). `tenantFromHost` middleware with the reserved-name list. Vue shell with Public and Admin layouts, tokens and theme. `npm run dev` on `live.localhost`. | INF-*, SEC-09, SEC-12 | — |
| **L1 Accounts** | Sign up, email verification by link, log in and out, password reset, login rate limit, CSRF, profile (name, password). Mail interface with the development outbox. | NR-07, AU-02, AU-05, US-01, US-03, SEC-03, SEC-08 | L0 |
| **L2 Clubs and people** | Register a club (slug picker, duplicate check, approval queue), memberships and roles, invitations (7-day, single use, email must match), change role, remove, always one Admin, audit log, emails to all Admins on changes. Club key: generated, shown once, stored hashed, rotated. | NR-01..04, NR-06, AU-01, AU-09, AU-10, SEC-04, SEC-11 | L1 |
| **L3 Ingest from RM 3** | `GET /api/v1/hello`, `POST /api/v1/ingest` per [sync-protocol.md](sync-protocol.md): key auth, gzip, validation, idempotent apply with per-row and removal marks, epochs (a restored RM starts a new one), full sends and resync, rate limit, the results tables. Realtime streams for public pages. | SY-01..04, SY-06, SY-07, SY-09, SO-*, SEC-05, SEC-10 | L2 |
| **L4 RM 2.3 compatibility** | `POST /api/olr` (all seven types, deflated payloads) mapped into the same tables; `POST /api/results` and `DELETE /api/result/:id` (reports); `POST /api/version/latest` and `GET /api/upgrade` (harmless answers, Q-16); `?cloudkey=` auth against a hashed legacy key. The **file storage interface** (disk for development, S3-compatible for production), built here because reports are its first use; L5 serves reports through it and L6 and L7 reuse it. Tests replay recorded RM 2.3 payloads. | D-02, SY-01..08, PR-01, PR-02, UP-01, UP-02 | L3 |
| **L5 Public results** | Club home on its subdomain (recent and today's events), live event page (Overall / Class / PAX, ticker, next up, watch list, top times, driver search and runs), posted reports in a sandboxed frame from a separate origin, `/api/v1/site`, embed widget, platform home on `live.axti.me` (today's events, club directory). | PB-01..08, LV-01..18, Q-09, Q-10 | L3 (L4 for reports) |
| **L6 Cloud backups** | Backups stored through L4's storage interface, encryption at rest, `/api/v1/backups` for RM 3 and `/api/backup` for RM 2.3, club backups page (list, download, delete) for Admins and Managers. Size and count limits. | D-05, D-06, NR-05, BK-01..04, CA-03 | L4 (storage and the RM 2.3 calls) |
| **L7 Old backups (NR-12)** | Import CLI: copy every zip from the old bucket (or a local folder), read `settings.json`, index by a hash of the cloud key, store encrypted. Clubs claim their history by entering the old cloud key, which also registers it as their RM 2.3 key. Unclaimed backups stay visible to the site admin only. | NR-12, D-01 | L6 |
| **L8 Club admin** | Club admin pages: club details, events (hide, delete, resync), posted reports, people and invitations, key rotation and the RM setup instructions, audit log. | CA-04, SY-11, NR-03 | L2, L5 |
| **L9 Site admin** | Clubs (approve, suspend, merge), users, approval queue, unclaimed backups, audit log, email all club Admins with an unsubscribe link, last RM version per club. | AD-*, Q-07, Q-12 | L8 |
| **L10 Launch** | Deploy scripts (systemd, Caddy with the wildcard certificate), nightly database backup to the bucket, health and certificate-expiry checks, privacy page, load test with several clubs live at once, security review, DNS cutover runbook. **Done:** `deploy/` (systemd unit, Caddyfile, env example), `docs/deploy.md` (install, updates, restore, cutover, SEC-01 list), nightly copy and certificate check (`server/src/ops/`), `npm run db`, privacy page, `docs/load-test.md`, `docs/security-review.md`. Choosing R2 or S3 and the DNS host is left to Chris at setup; the Caddyfile assumes Cloudflare DNS. | P10.5 in RM's plan | all |
| **L11 The old site's data** | Chris found a 2020 copy of the old site's database (a `mongodump`). Bring it all in (Chris, 2026-12-09): clubs, each club's cloud key (as a hash, as its RM 2.3 key), events with results-sheet data only, posted results, and accounts, which their owners take back through a password-reset email. **Nothing is shown until the club is claimed and an Admin opts in** (Chris). **Done:** migration 012; `npm run import:old-site -- <dump folder> [--dry-run]` (`server/src/oldSite/`: a small BSON reader and the import, which reuses RM 2.3's `full` ingest and can run again); `POST /api/v1/clubs/claim` (an old Admin after the reset email, or anyone with the old key; the club goes live with a new RM 3 key); `GET`/`PATCH /api/v1/club/old-results` (the opt-in); old links `/results/<id>`, `/live/<club>/<event>` and `/club/<club>` on live.axti.me redirect (temporary, not cached) only for clubs that show their old results; registering a club that matches an unclaimed one points to claiming. **Later (Chris, 2026-12-11, the flow was confusing):** one page, `/claim`, for both ways in (an old account's email gets a reset link that returns there: `POST /api/v1/auth/claim-account`; or the cloud key), then guided steps with progress: pick the club (`POST /api/v1/clubs/claim/check`), choose its address, choose whether old results are public, explore; the claim takes `address` and `showOldResults`. Dropped: passwords, phone numbers, member ids, contact details, sessions, page views, version checks, downloads. | D-01, NR-13, PB-06, PB-08 | L7, L9 |
| **L12 Connecting RM (server)** | The pairing plan (Chris, 2026-12-09): RM gets its club key without anyone copying it. **Done:** migrations 013 (`rm_links`, `link_codes`, `rm_installs`, `club_keys.key_sealed`) and 014 (the old cloud key's hash on a pairing); "Linking an install" in `conversion/sync-protocol.md`: `POST /api/v1/link/start` and `/link/poll` (RM's server holds a poll secret; the person sees an 8-character code that lasts 30 minutes), `GET /api/v1/link/<code>` and `POST …/approve` or `…/cancel` (only a club's Admins approve), `POST /api/v1/club/link-codes` and `/link/redeem` (a 7-day, one-use connect code for an RM that can't reach live), `DELETE /api/v1/link/install`, and `GET`/`DELETE /api/v1/club/installs`. `link/start` takes an optional `rm2CloudKey` from an RM 2.3 import (plan chunk 6): approving then claims the old club it belongs to, or brings its old backups to the chosen club. One key per club, kept sealed (derived from `RMLIVE_BACKUP_KEY`) so every computer gets the same one; a club whose key was only hashed gets a new one on its first connection. Every connection is emailed to all Admins. `hello` names the computer. | new (pairing plan) | L11 |
| **L13 Connecting RM (pages)** | **Done:** `/link/<code>` on live.axti.me (log in, check the computer and the code, pick one of your clubs, or the old-site club RM's old cloud key belongs to with a time zone, then Connect or Not my computer; with no club, register one prefilled from what RM sent and come back); the club admin page's "Computers running RM" card (the list, Remove, and connect codes); "Connecting RM" steps use the Connect button, and the club key card says it is only for pasting into RM by hand. | new (pairing plan) | L12 |
| **L14 Season standings (server)** | Chris, 2026-12-10: "plan and build season standings (likely RM pushing and live displaying)". RM 3 works the standings out (its Phase 7) and sends each season whole; live stores and shows them, and never computes points. **Done:** "Season standings" in `conversion/sync-protocol.md`; migration 015 (`season_standings`, one per club and year, the validated JSON, a removal kept as a mark); `POST /api/v1/standings` (gzip allowed, the club key, epoch and seq so an older send never wins) and `DELETE /api/v1/standings/<year>`; `GET /api/v1/standings` and `/standings/<year>` on the club's address, each event linked to its page when it is on live. Names and points only. | new | L5 |
| **L15 Season standings (pages)** | **Done:** `/standings` and `/standings/<year>` on a club's address: Class, PAX, Ladies and Rookies boards, place and how it moved, total with drops, events, each event's points with dropped ones struck through, drivers short of qualifying marked; linked from the club home and the platform home's feature list. | new | L14 |
| **RM side** | RM 3 sends standings (AXtime/axtime-rm, its own thread): build the body from its points service per season with a published event, send when its hash changes, remove when no event is published. | new | L14 |
| **L16 Notifications for followed drivers (web push)** | Chunk A1 of the [iOS and iPadOS app plan](https://claude.ai/artifact/MzFkmyp9vF1Aq6srNmt1TY); Chris chose web push first, APNs later (2026-12-10). **Done:** migration 016 (`push_devices`, `push_follows` by car number per event, `push_runs` with what followers were last told); routes on a club's address (`GET /api/v1/push`, `POST /push/devices`, `DELETE /push/devices/current`, `GET`/`PUT`/`DELETE /push/follows/<event>[/<car>]`), a device's `<id>.<secret>` in `X-Push-Device` as its only permission; a notifier on the hub after each committed batch (RM 3 and RM 2.3): a run that finished within 5 minutes and wasn't told yet, or a told run whose time, cones or penalty changed; the state is stored before sending, so nothing goes twice. Web Push with VAPID through the web-push library (MPL-2.0), sent with fetch straight to the browser push services (FCM, Mozilla, Apple, Windows; no other endpoint accepted); gone subscriptions forgotten; follows purged a week after the event. `/sw.js`, a web app manifest, and "Notify me of their runs" in the driver dialog, with Home Screen steps on iPhone and iPad. Keys: `RMLIVE_VAPID_PUBLIC_KEY`/`_PRIVATE_KEY` (`npm run push:keys`). **Later:** APNs for the native app (A5), club follows and announcements (need RM change kinds), per-club rate limits, re-subscribing on `pushsubscriptionchange`. | new (iOS plan A1) | L5 |
| **L17 The first site admin** | Chris, 2026-12-11: plan how the first site admin is made on a fresh server. **Today (L10):** `npm run db -- site-admin <email>` flags an account that has signed up and verified its email; after that, site admins make others on the site admin page. That works, but it needs SES sending to your address before anyone can be site admin, and until there is one, nobody hears about clubs waiting for approval or a failed nightly copy. **Plan:** (1) the same command, run on the server with the service's settings, also takes an address with **no account yet**: it makes the account with no password, flags it, and prints a **one-time set-password link** (the reset link, 1 hour, single use) to the terminal only, never the log, the audit or an email; following it sets the password and proves the address, as a reset does. No password on the command line, nothing in shell history but the address. An account that exists but isn't verified gets the same link. (2) **Never from the old site's data:** the import (L11) always writes `is_site_admin = 0`, whatever role the old site gave; the command refuses an account that came from the old site and hasn't been taken back ("use Forgot password first, then run this again"), so a site admin always has a password set on the new site. A test in L17 proves an old-site `admin` imports as its club's Admin at most, never a site admin. (3) `npm run db -- site-admins` lists them, and `site-admin <email> --remove` takes the flag off (to recover from a mistake when nobody can log in); each change is in the history as "command line". (4) On start, the server logs a warning while there's no verified, enabled site admin, and the nightly job logs one when it has nobody to email. **Order at deploy:** make the site admin right after the first start at the temporary name, before the old site's import and before cutover (`docs/deploy.md`). No first-run setup page or token in the log: whoever can run commands on the server is already trusted, and a setup page would be open to anyone who finds a fresh server first. | SEC-02, AD-* | L9, L10, L11 |
| **L18 Photo files and records (RM photos, server)** | RM 3 phase 13 ([photos plan](https://claude.ai/artifact/8e84BCRrtX52sHbfgBfgiV), AXtime/axtime-rm `conversion/phase-13-photos.md`); Chris, 2026-12-12: approved photos go to live during the event, R2, keep originals. **Done:** migration `017_photos.sql` (`photo_blobs` per club by fingerprint, `event_photos` with marks like `event_rows`, `photo_hides` by display fingerprint so a club's hide survives anything RM sends); `POST /api/v1/photos/missing` and `PUT /api/v1/photos/<sha256>` (club key, raw JPEG up to 2 MB, hash and JPEG checked, stored once under a random `p/<hex>.jpg` key, `507` past the club's quota, `RMLIVE_PHOTO_QUOTA_GB`, default 50); the `photo` ingest kind (a whole send removes photos it doesn't hold; a new epoch clears them); `hello` `capabilities: ['photos']`. Files go to their own public bucket (`RMLIVE_PHOTOS_BUCKET`, served from `RMLIVE_PHOTOS_URL`, photos.axti.me on R2); with `disk` they sit in `data/photos` and this server serves `/photo-files/`; with `s3` and no photo bucket, photos are off. Club merges keep both clubs' files (the kept club's copy wins); deleting a club queues its photo files for removal from the photo bucket. Viewers aren't told about photos yet, and unused files aren't cleared yet (L20). | new | L3, L10 |
| **L19 Public galleries (planned)** | An event's Photos tab (grid, large view with swipe, filter by car, credit and caption, Report), the car photo and "Photos of this car" in the driver dialog, a strip of recent photos on the club home; `GET /api/v1/events/<id>/photos` on a club's address; the page's Content Security Policy allows the photo host; viewers hear about new photos. | new | L18 |
| **L20 Club admin Photos page (planned)** | Hide, unhide, delete, reports waiting, usage against the quota, delete an event's photos, emails to admins when a photo is reported, clearing files no photo uses. | new | L19 |
| **L21 Photo backups (planned)** | The private channel: `PUT/GET/DELETE /api/v1/photo-backups/<sha256>` (originals and private photos, up to 30 MB, encrypted like backups, never served publicly), one-club rule as for cloud backups. | new | L18 |
| **L22 Multi-day events (planned)** | RM 3 phase 14 (AXtime/axtime-rm `conversion/phase-14-multi-day-events.md`): a club runs one competition over two or more days, and each driver's best of every day is added up. RM already sends what live needs (sync-protocol "Multi-day events": `event.multiDay`, the combined columns and `dayBestMs` on day 2 and later). To build: store `multiDay` and the new participant fields (additive migration); a **Combined** tab (Overall, PAX, Class), the default on day 2 and later, with one column per day and the earlier days' drivers who didn't come back added from their own rows; "Day N of …" links between the days on event pages; the days grouped on the club home; web push for followed drivers mentions the combined place on day 2 and later. L18–L21 are photos, so this is L22. | new | L3, L4, L16 |

L1 and L2 are the biggest. L2 is split: **L2a** the server, **L2b** the web pages. L3 is split too: **L3a** ingest (hello, ingest, the results tables), **L3b** the realtime streams and the public read API. If a PR grows past what reviews well, it splits into a server PR and a web PR with the same chunk ID (for example `L2a`, `L2b`).

### Future: SMS (NR-14)
Every SMS feature is kept for later (Chris, 2026-12-09), not dropped: mobile number verification by text (US-02), text alerts such as "results posted" or "your class rank changed" (US-04), and texts to club Admins about key or people changes. The first version stores no phone numbers. When SMS is built it goes behind the same kind of interface as email, with a provider chosen then (Amazon SNS, from the same AWS account as SES, is the obvious first look), opt-in per person, and a verified number before any text is sent.

### Order and what can wait
L0 to L3 are the critical path: after L3, RM 3's Phase 10 sender (P10.3) has a real server to talk to. L4 can then go in parallel with L5 (whose posted reports wait for L4's storage). L6 and L7 come after L4. NR-08 to NR-11 and NR-13 are **Future**: nothing is built for them beyond keeping room in the data model.

### Working rules
- One branch and one PR per chunk, titled with the chunk ID (`L0: foundations`). Agents don't merge.
- Each PR asks Copilot for a review: **lite** for docs and layout-only changes, **balanced** for logic.
- Each PR updates the chunk's rows in the [mapping](#feature-mapping) below, `docs/features.md` if user-visible behaviour changed, and `CHANGELOG.md`.
- `npm run check` (lint, types, tests, licenses, SPDX) passes before review.
- The sample RM 2.3 backups in the repo root are real club data, excluded from git. Tests use anonymized fixtures only.

## Feature mapping
Where each feature-parity ID goes. **Dropped** means not rebuilt.

| IDs | Goes to |
|---|---|
| INF-01..10 | L0, done (rebuilt on the new stack; INF-04 hosting, INF-07 analytics dropped, INF-09 replaced by club time zones in L2) |
| AU-01, AU-09, AU-10, AU-11 | L2a, server done: roles per club, hashed rotatable keys, disabled users and pending clubs refused (AU-11 seed replaced by a development seed script, still to come) |
| AU-02, AU-05 | L1, done (scrypt passwords, sessions bound to one host, login throttle) |
| AU-03 | L1, done (open sign-up, now with email verification) |
| AU-04 | Dropped (no social login, Q-06) |
| AU-06, AU-07, AU-08 | Replaced: L3 Bearer keys, L4 legacy `?cloudkey=`, L1 sessions; no master token (SEC-02) |
| PB-01..08 | L5a: club home with its events and today's (PB-04, PB-05). L5b done: platform home with today's events in every club (each club's own day, in its time zone), the last week's posted results and the club directory; `/results` lists posted reports (all clubs on the platform, the club's own on its address); `/results/<id>` shows a report in a sandboxed frame. L5c: the embed widget, `/embed` (the club's current event) and `/embed/e/<event>` on a club's address, the only pages any site may frame |
| PB-09..13 | Dropped (broken, dead or stub); PB-13 error page in L0 |
| LV-01..18 | L5a done except LV-11 (start stopwatch, only if RM sends starts); LV-17 fixed. Watch list kept in localStorage per event |
| LV-19, LV-20 | L5a done (Next up and recent finishes) |
| LV-21 | Dropped (chat, Q-08) |
| LV-22..24 | Dropped |
| SY-01..09 | L3 (RM 3), L4 (RM 2.3). L3a done for RM 3: Bearer key, gzip, validation that keeps only results-sheet fields, per-row and removal marks, epochs, full sends, resync (SY-09), per-key rate limit. The car queue is the runs with status `Q` (no queue kind). Events get a readable address (`/e/<date>-<name>`) kept across renames. SY-08 upload metrics are not kept (RM's version and last-seen time only, Q-07). L4a done for RM 2.3: `POST /api/olr` (all seven types) into the same tables with source `rm2` (RM 2.3's Mongo ids mapped to row ids per event; times in seconds kept as ms; stats worked out from places and counts; member ids, emails and paid state dropped); a change for an unknown event, or one that can't be read, answers `action: 'full'` so RM 2.3 sends the event whole |
| SY-10, SY-13 | Dropped |
| SY-11 | L8 done: an Admin deletes an event and its results (`DELETE /api/v1/club/events/<event>`, own club only, fixing the old crash); a Manager can hide it from the pages or ask RM to send it whole (`resync`, answered to RM 3 as `resync: true` and to RM 2.3 as `action: 'full'`) |
| SY-12 | L3b done: `GET /api/v1/events` and `/events/<pathId>` on the club's address, results-sheet fields only ([docs/public-api.md](../docs/public-api.md)) |
| PR-01, PR-02 | L4b done: `POST /api/results` (multipart, as RM 2.3 sends it) keeps one report per club and RM event, gzipped in file storage, and answers with its permanent address `<club>/results/<id>`; `DELETE /api/result/<id>` deletes only the club's own reports (fixes SEC-05). Viewing in L5b, managing in L8 |
| BK-01..04 | L6 done: RM 2.3's `POST/GET /api/backup`, `GET/DELETE /api/backup/<file name>` with `?cloudkey=`, its RM 2.3 zips only, by file name (uploading a name again replaces it). RM 3's `POST/GET /api/v1/backups`, `GET/DELETE /api/v1/backups/<id>` with the club key, both formats. Files are encrypted (AES-256-GCM, `RMLIVE_BACKUP_KEY`) in the storage interface. Limits: 200 MB per RM 3 backup, 50 MB per RM 2.3 zip, 500 backups or 10 GB per club |
| BK-05, BK-06 | Dropped |
| UP-01, UP-02 | L4a done: the version check answers with the version RM 2.3 says it runs (2.3.7 when it doesn't say), so it never offers an upgrade, and notes the club's RM version when the key is valid; the upgrade list is empty |
| UP-03..06 | Dropped (D-04) |
| CA-01, CA-02, CA-05 | Dropped (D-04) |
| CA-03 | L6 done: a Cloud backups section on the club admin page for Admins and Managers (list, download, delete, with the club's usage); deleting is in the club history |
| CA-04 | L8 done: the club admin page lists every event (hidden ones too) with Hide/Show, Resync and Delete, the posted results with Delete, the club's details (Admins change them; name, short name and website are checked against other clubs; changes emailed to Admins) and how to connect RM 3 and RM 2.3 |
| US-01, US-03 | L1, done (sign-up, profile name, password change and reset) |
| US-02 | Future (SMS, NR-14) |
| US-04 | Future (alerts by email or SMS wait for member accounts, NR-14) |
| US-05, US-06 | Dropped |
| AD-01..04, AD-08, AD-09, AD-11..17 | L9 done (AD-03 through L2 registration). The site admin page on the platform has the approval queue, every club with its status, last RM version and time (Q-07), counts and backup space (`/api/v1/admin/clubs`), suspend and reactivate (Admins emailed), merge a club registered twice into another (the club kept wins duplicates; the merged address stays reserved), and delete a suspended club with its files (typing its address to confirm); every account with its clubs, disable (logs out everywhere) and site admin on or off, never one's own (`/api/v1/admin/users`); the whole history with IPs (`/api/v1/admin/audit`); unclaimed old backups (L7); and news to every active club's Admins with a per-person unsubscribe link (`/api/v1/admin/announcements`, `/unsubscribe`, migration 011). AD-08, AD-09 and AD-12 (posted results, backups and events of a club) are on the club's own admin page, which site admins can open for any club |
| AD-05..07, AD-10 | Dropped (D-04) |
| EM-01, EM-02, EM-04, EM-05 | L1 mail interface (done: Amazon SES, a development outbox in `data/mail`), L2 club emails, L9 bulk email (done: one email per Admin, each with its own unsubscribe link; only the link's hash is kept) |
| EM-06 | Future (SMS, NR-14) |
| EM-03, EM-07 | Dropped |
| SO-01..05 | L3b done: socket.io `join`/`leave` and `update` with a per-event `seq`, a whole send says reload; limits per connection (SEC-10). L4 maps RM 2.3 updates onto them |
| SO-06..08 | Dropped |
| NR-01..07, NR-12 | L1, L2, L6, L7 as above. L2a (server) and L2b (pages) done for NR-01..04 and NR-06: registration, duplicate check, approval queue, invitations, roles, key, audit, Admin emails. L7 done for NR-12: `npm run import:old-backups -- <folder>` files each old zip under a hash of the cloud key inside it (on the club in `clubs.json`, else `settings.json`); an Admin claims with the old key (`POST /api/v1/club/backups/claim`), which also makes it the club's RM 2.3 key; the site admin lists unclaimed backups by old club and can give them to a club (`/api/v1/admin/old-backups`) |
| NR-08..11, NR-14 | Future |
| NR-13, D-01 | L11 done: the 2020 copy of the old site's database is imported (clubs, hashed cloud keys, events, posted results, accounts), hidden until a club is claimed and opts in; old links redirect once shown |
| Pairing plan (new) | L12 and L13 done: RM links to a club by a pairing code (online) or a connect code (offline); one sealed key per club shared by its computers; the club's list of computers and its pages |
| DM-01 | L2 `clubs` (no purchase or expiry dates, D-04; last RM version and time per Q-07, L3) |
| DM-02..05 | L3 results tables (`events`, rows for participants, runs and stats; the car queue is the runs not yet finished), results-sheet fields only (Q-11) |
| DM-06 | L4 `reports`, files in the storage interface |
| DM-07 | L1 `users` (scrypt hashes; no mobile until NR-14; no social login, Q-06) |
| DM-08, DM-09 | Dropped (builds and downloads, D-04) |
| DM-10 | Replaced: the last RM version and time per club (Q-07); no IP, computer names or keys stored |
| DM-11 | Dropped (upload metrics) |
| DM-12 | Dropped (dead models) |
| DM-13 | L1 `sessions` (hashed ids) |
| DM-14 | L4 storage interface; backups in L6 (done), old backups imported in L7 (done, `old_backups`); builds dropped |
| IN-01 | Replaced: SQLite (L0) |
| IN-02 | L4 storage interface (S3-compatible) |
| IN-03 | L1 Amazon SES through the AWS SDK (no SMTP password) |
| IN-04 | Future (SMS, NR-14) |
| IN-05, IN-06 | Dropped (Q-06; no analytics) |
| IN-07 | L4 (RM 2.3 compatibility); RM 3 uses L3 |
| IN-08 | Replaced: the web app bundles its own assets (L0, strict CSP) |
| IN-09 | L1 welcome and verification emails link to the current guides |
| SEC-01 | Never copied (AGENTS.md). L10 done: the list is in `docs/deploy.md`. **Revoking** the leaked credentials is a launch task for Chris: rotate or delete every AWS key, the SES SMTP user, the Facebook and Twitter app secrets and the Clickatell account before cutover, and check the old repository's history is private |
| SEC-02 | Replaced: no master token; site admins are users with a flag (L1, L9) |
| SEC-03 | L1 (scrypt, login throttle, no passwords in email) |
| SEC-04 | L2 keys hashed and rotatable, L3 Bearer header; L4a keeps `?cloudkey=` for RM 2.3 only, kept out of logs, with a **separate RM 2.3 key** (32 characters, as RM 2.3 requires; made on the club admin page) so the RM 3 key never travels in a URL or over plain HTTP. RM 2.3 sends to `http://live.axti.me`: L10 must serve `/api/olr`, `/api/results`, `/api/backup*`, `/api/version/latest` and `/api/upgrade` over plain HTTP without a redirect |
| SEC-05 | L2 club from the host or the key only; L3 and L4 validate every upload and keep only listed fields |
| SEC-06 | L0 (no upload middleware on general routes; uploads only on the routes that take them, into the storage interface) |
| SEC-07 | L0 strict CSP and Vue's escaping; L5b reports served under a CSP `sandbox` policy (opaque origin: no scripts, forms or cookies) and shown in an `<iframe sandbox>` (Q-09); no chat (Q-08) |
| SEC-08 | L1 (Origin check on writes, no state-changing GETs) |
| SEC-09 | L0 (https links, Secure cookies, sessions only after login) |
| SEC-10 | L3 (read-only streams, rate limits); no chat (Q-08); L4 version check doesn't store what it's sent |
| SEC-11 | L2 (disabled users and inactive clubs refused); L0 (no hidden routes) |
| SEC-12 | L0 (errors never leak details) |
| SEC-13 | L3 (results-sheet fields only, no member ids); DM-10 replaced as above |
| iOS plan A1 (new) | L16 done: web push for followed drivers; push tokens and car numbers only, deleted after the event |
| First site admin (new) | L17 planned: the deploy step is in `docs/deploy.md`; the set-password link, the old-site refusal, the list and the warnings are to build |

## Defaults used where Chris hasn't decided
From the [open questions](feature-parity.md#open-questions-for-chris). The build follows these unless Chris says otherwise.

- **Q-06**: no social login. SMS is kept for later (NR-14).
- **Q-07**: store only the club's last RM version and check-in time.
- **Q-08**: no chat.
- **Q-09**: RM 2.3 HTML reports are kept, served from a separate cookie-less origin in a sandboxed frame.
- **Q-10**: `<slug>.axti.me/e/<event>`, per the subdomain plan.
- **Q-11**: keep results until a club hides or deletes them; publish results-sheet fields only.
- **Q-13**: each club has a time zone.
- **Q-16**: the version check answers with 2.3's own version, and the upgrade list is empty.
- **Q-17**: roles are Admin and Manager now, with Member later.
