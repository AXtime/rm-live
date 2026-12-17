# Feature inventory and parity checklist (rmlive 0.4.2 → new RM Live)

Every feature, route, socket event, data model and integration of the old live.axti.me server (`rmlive` 0.4.2, last commit July 2015), with an ID for each. The user-facing description of the same features is [docs/features.md](../docs/features.md); keep the two in step.

This is an inventory, not a plan. The **Legacy** column says how the feature behaves in the old code. The build plan is [plan.md](plan.md), and its [feature mapping](plan.md#feature-mapping) says which chunk rebuilds each ID (or that it is dropped).

**Legacy status values**
- **Works**: does what it says.
- **Partial**: works with a known gap or bug (the note says what).
- **Broken**: wired up but fails.
- **Hidden**: built, but switched off or hidden in the UI.
- **Stub**: placeholder that returns "not implemented" or nothing.
- **Dead**: still in the code but nothing uses it any more.

Source paths are relative to the legacy app at `legacy/rmlive/`. Secrets found in the legacy code are named by file only, never copied here, because this repo is public.

- [Stack and deployment](#stack-and-deployment)
- [Roles and auth](#roles-and-auth-au)
- [Public pages](#public-pages-pb)
- [Live results viewer](#live-results-viewer-lv)
- [RM upload API: online live results](#rm-upload-api-online-live-results-sy)
- [RM upload API: posted results](#rm-upload-api-posted-results-pr)
- [RM API: cloud backups](#rm-api-cloud-backups-bk)
- [RM API: version check and upgrades](#rm-api-version-check-and-upgrades-up)
- [Club admin pages](#club-admin-pages-ca)
- [User accounts](#user-accounts-us)
- [Site admin](#site-admin-ad)
- [Email and SMS](#email-and-sms-em)
- [Socket.io events](#socketio-events)
- [Route inventory](#route-inventory)
- [Data model](#data-model)
- [OLR payloads](#olr-payloads)
- [Integrations](#integrations)
- [Security findings](#security-findings-sec)
- [Known bugs](#known-bugs)
- [Dead code and junk files](#dead-code-and-junk-files)
- [Decisions (2026-12-08)](#decisions-2026-12-08)
- [Open questions for Chris](#open-questions-for-chris)

---

## Stack and deployment
| ID | Item | Legacy source | Notes |
|---|---|---|---|
| INF-01 | Node 0.10, Express 4.12, Jade templates, Mongoose 3.8 on MongoDB, socket.io 1.2 | `package.json`, `app.js` | All end-of-life; nothing is reusable as code. |
| INF-02 | Auth with `everyauth` (password, Facebook, Twitter); sessions in Mongo via `connect-mongo` | `app.js` | |
| INF-03 | File uploads with `multer` 0.1 mounted globally, saving to `public/uploads/` | `app.js` | See SEC-06. |
| INF-04 | Hosting: Heroku (`heroku` git remote), with Nodejitsu fields left in `package.json`; DB from `MONGOLAB_URI` in production | `package.json`, `settings.js` | mLab (MongoLab) shut down in 2020. Source lived on Bitbucket. |
| INF-05 | Entry point `node app` on `PORT` or 3000 | `app.js` | `bin/www` starts a second, unused server on 3001 (Dead). |
| INF-06 | Front end: Bootstrap 3.3, jQuery 1.11 and Font Awesome 4.3 from CDNs; vendored Handlebars, Chart.js, moment | `views/layout2.jade`, `public/javascripts/` | Handlebars is never used. |
| INF-07 | Google Analytics (Universal Analytics, `UA-…` property) on every page | `views/layout2.jade`, `views/live/layout.jade` | Universal Analytics no longer collects data. |
| INF-08 | PWA-ish icons and `manifest.json` (name "App") | `public/` | |
| INF-09 | Dates: "today" computed as UTC minus 7 hours in production; admin tables add 17 hours when displaying | `routes/index.js`, many views | Pacific-time hack. |
| INF-10 | Request logging (`morgan`), ESLint config | `app.js`, `.eslintrc` | |

## Roles and auth (AU)
| ID | Feature | Legacy source | Legacy | Notes |
|---|---|---|---|---|
| AU-01 | Roles on the user: `user`, `club admin`, `admin`; a user belongs to at most one club | `models/user.js` | Works | `userClub` model for many clubs exists but is unused. |
| AU-02 | Email + password login, logout | `app.js` (everyauth), `views/login.jade` | Works | Errors shown on the login page. "Remember me" box does nothing. |
| AU-03 | Self-registration (name, email, mobile, password) | `app.js`, `views/register.jade` | Hidden | Button disabled in the page, but `POST /register` still creates a `user`. No validation, no duplicate-email check. |
| AU-04 | Facebook and Twitter login | `app.js` | Hidden | Buttons disabled; `/auth/facebook`, `/auth/twitter` still live. Twitter users get a placeholder email. |
| AU-05 | Forgot password | `views/login.jade` | Stub | Link to `/forgotpassword`, which has no route. |
| AU-06 | `ensureAuthenticated`: logged in, **or** `?cloudKey=<key>` logs the request in as that club's first club admin (`callSource = 'api'`) | `lib/utils.js` | Works | This is how RM downloads builds. Note the capital K. |
| AU-07 | `ensureAdmin`: logged-in `admin`, **or** a fixed `Authorization` header token | `lib/utils.js` | Works | See SEC-02. |
| AU-08 | API `authorize`: logged-in `club admin`/`admin` **with a club**, **or** `?cloudkey=<key>` (lower-case k) as the club, **or** the fixed header token as a club-less admin | `routes/api.js` | Partial | Club-less admins get 401; endpoints that read `req.user.club` crash under cloud-key or token auth. |
| AU-09 | Club cloud key: one static secret per club, set by the admin | `models/club.js`, `views/admin/clubs.jade` | Works | No rotation, expiry or per-device keys. |
| AU-10 | `enabled` flag on users, `active` flag and `expires` date on clubs | models | Partial | Stored and shown, never enforced at login or on the API. |
| AU-11 | Seeded demo club and admin user created at startup if missing | `routes/api.js` | Works | Credentials hard-coded; see SEC-01. |

## Public pages (PB)
| ID | Feature | Route / view | Legacy | Notes |
|---|---|---|---|---|
| PB-01 | Home: today's streamed events (tile: event #, club, location → live page) | `GET /`, `index2.jade` | Works | Uses `dateInt` = today (Pacific hack). |
| PB-02 | Home: recent posted results, last 7 days, top 5, View All | `GET /` | Works | |
| PB-03 | Home: Features marketing section | `index2.jade` | Works | Older `index.jade` with a club list is Dead. |
| PB-04 | Top nav: Today's Events, Recent Results, role menus, profile, login/logout/register; footer with version | `layout2.jade` | Works | |
| PB-05 | Today's Events page | `GET /today`, `today.jade` | Stub | Static "coming soon"; queries events but doesn't render them. |
| PB-06 | Club events: all streamed events for a club, newest first, View results + Delete (confirm modal) | `GET /club/:id`, `club.jade`, `club.js` | Partial | `:id` is the club's Mongo `_id`. Delete button shown to everyone; API refuses anonymous. |
| PB-07 | Recent Results list (last 20 posted reports) | `GET /results`, `postedresults.jade` | Works | |
| PB-08 | View a posted results report (raw HTML from RM) | `GET /results/:id` | Works | `:id` is a shortid. Served as-is: SEC-07. RM 2.3 sheets are also read back into rows and shown like live results (L34), with the original a click away. |
| PB-09 | `/home` alias of the home page | `GET /home` | Broken | Renders without data; template throws. |
| PB-10 | Older results page (Raw/Class/PAX, driver run chart, "Just finished" toast), fed by the pre-OLR protocol | `GET /result/:id`, `results.jade`, `results.js` | Dead | Listens for `action` socket events; its data calls hit routes that don't exist as GET. |
| PB-11 | Driver page, All runs page | `GET /driver/:id`, `GET /runs/:id` | Stub | |
| PB-12 | Static results mockup | `public/results.html` | Dead | |
| PB-13 | Error page | `error.jade` | Works | Shows stack traces unless `NODE_ENV=production`. |

## Live results viewer (LV)
Page `GET /live/:clubId/:clubEventId` (`views/live/results.jade`, `views/live/layout.jade`, `public/javascripts/live-results.js`). `:clubId` is the club's Mongo `_id`, `:clubEventId` is RM's event id. The page loads everything from `GET /api/event/:clubId/:clubEventId`, then applies socket `update` messages.

| ID | Feature | Legacy | Notes |
|---|---|---|---|
| LV-01 | Full load: participants, queue, last 10 runs, event | Works | Re-runs on every `update {type:'full'}`, including the one sent on join. |
| LV-02 | Title (season #event @ location) and "Updated: x ago" from `lastSynched`, refreshed every 10 s | Works | |
| LV-03 | Connection status: spinner while disconnected or reconnecting; rejoins the room on reconnect | Works | |
| LV-04 | Overall / Class / PAX view toggle | Works | |
| LV-05 | Class chooser built from the participants (PAX class name if set, else class), plus ALL with per-class dividers | Works | |
| LV-06 | Standings card: primary rank for the view, "o-c-p" ranks, car #, class, name, best time (PAX time for PAX view and PAX classes), gap to leader / to previous, DNS when no time | Works | Leader shows no gap. Rank 0 sorts last. |
| LV-07 | Live re-rank animation on `newrun`/`delrun`: moved card fades to its new place; changed cards update ranks and gaps | Partial | Delete doesn't re-sort ("TODO resort on delete"). |
| LV-08 | Tap a card → menu: Add to Watch List, Driver Info | Works | |
| LV-09 | Ticker bar: last 16 runs, time with cones / DNF / RERUN / OFF, improved runs highlighted, new run flashes; edited runs replace in place | Works | |
| LV-10 | Ticker "Next up" tile: next queued car # and class | Works | |
| LV-11 | Ticker "Next up" stopwatch counting from the start signal | Dead | `starts` is never filled; RM never sends starts. |
| LV-12 | Tap a ticker run → drop-down: name, run #, improved by, overall/class/PAX place changes, Add to Watch List | Works | Uses `timeOffBest`, `rank*Change`, `rank*` that RM computes per run. |
| LV-13 | Watch list stored in cookie `axtimerm-wl` (participant ids); shows name, best, #, class, counted runs, ordinal ranks; highlighted while in queue; Remove / Driver Info / Scroll to | Works | One list for all events (ids are per event, so old ones just don't match). |
| LV-14 | Top Times: TTOD, TTOD PAX, Top Man, Top Woman (`axClass.isLadies`), Cone Killer, Got Practice (reruns), Lost in the woods (DNFs) | Works | Computed in the browser. |
| LV-15 | Driver search: name substring or exact car #, max 10, run group color + label | Works | |
| LV-16 | Driver Info modal: name, #, class, car description, ordinal ranks, run table (run #, raw time, penalty incl. cones by station, improved by, ranks after run) | Works | Loads `GET /api/event/:clubid/:eventid/participant/:id/runs`. Best run flag computed but not shown. |
| LV-17 | New registration (`reg`) appears in standings | Broken | Appends to a selector that doesn't exist; shows after the next full load. |
| LV-18 | Queue updates (`initq`, `addq`, `delq`, and removal on `newrun`) feed the ticker and watch-list highlight | Works | |
| LV-19 | Next Up list (3 cars + "n waiting") | Hidden | |
| LV-20 | Recent Finishes list | Hidden | Code commented out. |
| LV-21 | Trash Talk chat (socket `chat`, broadcast to the event room) | Hidden | No auth, no limits, rendered as HTML: SEC-07, SEC-10. |
| LV-22 | Print button | Stub | No handler. |
| LV-23 | `resync()` via `/api/event/results/:id` | Dead | Route doesn't exist. |
| LV-24 | Fast tap handling for phones (FastButton), home-screen icons | Works | Not needed with modern browsers. |

## RM upload API: online live results (SY)
`POST /api/olr?cloudkey=<key>` with form fields `type`, `eid` (RM event id) and `data` (JSON, zlib-deflated, base64). Handled by `lib/olr.js`. Each call is also logged to the `perf` collection, and the event's `lastSynched` is set. Payload shapes are under [OLR payloads](#olr-payloads).

| ID | Feature | Legacy | Notes |
|---|---|---|---|
| SY-01 | Cloud-key auth per club, compressed payloads | Works | Key in the query string: SEC-04. |
| SY-02 | `full`: delete the club's event, participants, runs and queue for that RM event id, then insert the snapshot; broadcast `update {type:'full'}` | Partial | Not atomic (viewers see an empty event mid-sync); `finalPaxTime` misspelled so never stored; runs inserted raw (any field RM sends is kept). |
| SY-03 | `newrun`: upsert the run by `clubRunId`, remove it from the queue, apply the driver's new stats and every changed participant; broadcast `update {type:'newrun', payload}` before saving | Works | Copies every field from the payload onto the documents (SEC-05). Errors are ignored. |
| SY-04 | `delrun`: delete the run, apply stat changes, broadcast `delrun` | Works | |
| SY-05 | `initq`: add every queue entry, broadcast `initq` | Partial | Doesn't clear the old queue first. |
| SY-06 | `addq` / `delq`: add one queue entry / delete by run id; broadcast | Works | |
| SY-07 | `reg`: upsert a participant by RM id, broadcast `reg` | Works | |
| SY-08 | Upload metrics (`perf`: club, event, action, ms, size, status) | Works | No page shows them. |
| SY-09 | Server tells RM to send a full sync when it doesn't know the event | Stub | Commented out. |
| SY-10 | Pre-OLR protocol: `POST /api/event` (full), `PUT /api/event/:eventId` (run + changes), `PUT /api/participant/:id` (run only); broadcast `action` events | Dead | Writes fields the current schemas don't have, so the data is dropped. Only PB-10 listened. |
| SY-11 | Event deletion: `DELETE /api/event/:clubId/:eventId` (admin: any club; club admin: own) removes queue, runs, participants and event and returns counts; `DELETE /api/event/:id` by Mongo id | Partial | Both crash under cloud-key auth (`req.user` undefined). |
| SY-12 | Public read API: `GET /api/event/:clubid/:id` (participants, queue, last 10 runs, event) and `.../participant/:id/runs` | Works | No auth, no caching; returns every stored field. |
| SY-13 | `POST /api/run`, `POST /api/run/:clubkey` | Stub | |

## RM upload API: posted results (PR)
| ID | Feature | Legacy | Notes |
|---|---|---|---|
| PR-01 | `POST /api/results` (cloud key or club admin): `eventName`, `eventDateInt`, `htmlData`, `eventId`, `eventNumber`, `season`; HTML deflated and stored in Mongo; one report per club + RM event (re-posting replaces it, keeps the id); returns `{url: 'http://live.axti.me/results/<id>'}` | Works | `awsPath` set but nothing goes to S3. |
| PR-02 | `DELETE /api/result/:id` | Partial | Any authorized club can delete any club's report (SEC-05). Used by AD-08. |

## RM API: cloud backups (BK)
S3 bucket `axtime-backups`, key `<club Mongo _id>/<file name>`. RM names files `axtime-backup_<label>_YYYY-MM-DD-HH-MM-SS.zip`; label and date are parsed back out of the name.

| ID | Feature | Legacy | Notes |
|---|---|---|---|
| BK-01 | Upload: `POST /api/backup` multipart `file` | Works | Temp copy left in `public/uploads/` (SEC-06). |
| BK-02 | List: `GET /api/backup` → `[{filename, size}]` | Partial | First 1000 objects only; callback can fire twice. |
| BK-03 | Download: `GET /api/backup/:filename` streams from S3 | Works | |
| BK-04 | Delete: `DELETE /api/backup/:filename` | Works | |
| BK-05 | `models/backup.js` | Dead | Backups are listed straight from S3. |
| BK-06 | Test upload page `GET /test/upload` | Broken | Posts to a route that doesn't exist; prints the demo cloud key. |

## RM API: version check and upgrades (UP)
Builds live in S3 bucket `axtime-builds` (us-west-2), key `rm-v<version>-<type>-<os>-<bits>_<build id>.zip`.

| ID | Feature | Legacy | Notes |
|---|---|---|---|
| UP-01 | `POST /api/version/latest` (no auth): body `cloudKey, os, cn` (computer name), `n` (club names on the laptop, `||`-joined), `c` (OS/CPU details), `v` (version); logs a `versionCheck` with IP; updates the club's last check-in; returns the latest active public build as `{major, minor, build, current}` | Partial | "Latest" sorts version strings as text (2.10 < 2.9) and ignores OS and type. |
| UP-02 | `GET /api/upgrade?os=win32|darwin&bits=x64|ia32&cv=<version>` (cloud key): active public `Full_Web_Site` builds newer than `cv` for that OS/bits | Works | |
| UP-03 | Download for upgrade: RM calls `GET /build/:id?cloudKey=<key>` (see CA-02); logged with source `api` | Works | |
| UP-04 | `GET /api/upgrade/:id`, `GET /api/build/:id` | Stub | |
| UP-05 | Scripted build upload `POST /api/build` (admin token) | Partial | Same as AD-05; crashes when asked to email club admins (function not defined in that file). |
| UP-06 | `POST /api/buildtest` | Dead | Debug endpoint. |

## Club admin pages (CA)
| ID | Feature | Route / view | Legacy | Notes |
|---|---|---|---|---|
| CA-01 | Downloads: public builds (version, type, OS icon, bits, size, date, Download or "Deprecated") | `GET /downloads`, `downloads.jade` | Partial | Visible to any logged-in user. OS/bits/type filter and "Latest Release" not wired; `downloads.js` has a syntax error. |
| CA-02 | Build download: admin or club admin; increments the build's count, logs a `download`, copies from S3 to `/tmp`, sends as attachment | `GET /build/:id` | Works | Temp files never deleted. |
| CA-03 | Your Cloud Backups: list parsed from file names (name, label, date, size), newest first, click to download via BK-03 | `GET /backups`, `backups.jade` | Partial | 500 error if any file name doesn't match the pattern. |
| CA-04 | Synced Events for own club, with delete | `GET /club/:id` (PB-06) | Partial | Uses `DELETE /api/event/:id`. |
| CA-05 | `GET /backup/:filename` | Stub | |

## User accounts (US)
| ID | Feature | Route / view | Legacy | Notes |
|---|---|---|---|---|
| US-01 | Profile: name, mobile, email, club (read only), new password + confirm (local accounts only, > 6 chars), alert email / SMS opt-ins | `GET /user`, `GET/POST /user/:id`, `user.jade` | Partial | POST always edits the logged-in user. Opt-in boxes don't show the saved value. Admin can view anyone's profile. |
| US-02 | Mobile change → 4-digit code by SMS → verify page | `GET/POST /user/verifyMobile` | Works | Code never expires. |
| US-03 | Email change → verification link, 3-day expiry | `GET /user/verify/:verifyId` | Broken | Sender called with wrong arguments; link path and base URL don't exist. |
| US-04 | Alerts (results posted, new releases, rank changes) | `models/user.js` `alerts`, `readme.md` | Stub | Never sent. |
| US-05 | Profile "Clubs" and "Events" sections | `user.jade` | Stub | "soon..". |
| US-06 | `user-edit.jade` (older profile form) | | Dead | |

## Site admin (AD)
All under `/admin`, guarded by `ensureAdmin`, except the user list at `/user/list`.

| ID | Feature | Route / view | Legacy | Notes |
|---|---|---|---|---|
| AD-01 | Admin Home: buttons to each page; clubs sorted by expiry with relative expiry | `GET /admin` | Partial | Per-club "Backups" and "Checkins" links go nowhere. |
| AD-02 | Clubs list: id, name, short name, **cloud key**, last check-in version and date, purchased, expires, count | `GET /admin/clubs` | Works | |
| AD-03 | Create club: name, short name, cloud key, purchase/expiry (YYYYMMDD), website, national; optional primary contact (name, email, generated password) created as club admin; optional welcome email | `POST /admin/club` | Works | No validation; no uniqueness check on the cloud key. |
| AD-04 | Edit club, incl. Active | `GET/POST /admin/club/:id` | Works | `:id` is the shortid. |
| AD-05 | Builds: upload zip to S3 with version (x.y.z), type (Complete / Full_Web_Site / Web_Site), OS (Windows / OSX / All), bits (x64 / x86 / All), Node version, release notes URL, notes, public, beta; optional email to all club admins | `GET /admin/builds`, `POST /admin/build` | Works | `isBeta` is stored but never used. |
| AD-06 | Builds list: enabled, public, version, type, OS, bits, date, downloads, size, download / release notes / notes / delete | `admin/builds.jade`, `admin-builds.js` | Works | Delete removes the S3 file and the record, no confirm. |
| AD-07 | Edit build, enable/disable | `GET /admin/build/:id`, `POST /admin/build` | Works | |
| AD-08 | Posted Results: all reports with View / Delete | `GET /admin/results` | Works | |
| AD-09 | All Backups: per-club count and last date, every file with club, label, size, date, download link (cloud key in the URL) | `GET /admin/backups` | Partial | Delete icon not wired; files with no matching club break the download link. |
| AD-10 | Download History: last 50 (source, user, build, version, type, OS, bits, size, date) | `GET /admin/downloads` | Works | |
| AD-11 | Checkins: last 500 version checks (club, IP, date, version, club names, computer name, computer) | `GET /admin/checkins` | Works | |
| AD-12 | Synced Events: all clubs (club, date, season, #, location) with Results / Delete | `GET /admin/events`, `admin-events.js` | Partial | Page crashes if the admin has no club. |
| AD-13 | Users list: provider icon, id, name, club, email, mobile, role, last login, Edit | `GET /user/list` | Partial | Non-admins get a request that never answers. |
| AD-14 | New / edit user: name, email, mobile, password (generated for new), club, role, enabled, email/SMS flags | `GET /admin/user`, `GET /admin/user/:id`, `POST /admin/user` | Partial | "Enabled" is ignored when editing. Password only changes if > 6 chars. |
| AD-15 | Tools: resend club welcome email to a club's admins | `GET /admin/tools`, `GET /api/club/:id/sendwelcomeemail` | Partial | Sends "#####" in place of the password. |
| AD-16 | Send Email: to club admins, users (role `user` only) or everyone (enabled users), `#name` / `#email` substitution | `GET/POST /admin/sendemail` | Partial | Sent one by one inside the request; no opt-out check (TODO in code). |
| AD-17 | Delete club | `DELETE /api/club/:id` | Works | No UI calls it; leaves the club's users, events and results behind. |

## Email and SMS (EM)
| ID | Feature | Legacy source | Legacy | Notes |
|---|---|---|---|---|
| EM-01 | SMTP via Amazon SES, from "AXti.me Support" | `lib/utils.js`, `settings.js` | Works | Credentials hard-coded (SEC-01). |
| EM-02 | Club welcome email (HTML template): forum link, RM Live features, login password, cloud key, install steps, Chris's contact details | `templates/club-welcome.html`, `lib/axtime.js` | Works | Emails a plaintext password and the key (SEC-03, SEC-04). |
| EM-03 | New build email (text) to all enabled club admins | `routes/admin.js` | Works | |
| EM-04 | Bulk email | AD-16 | Partial | |
| EM-05 | Email verification | US-03 | Broken | Signed "Candooli Team" (copied from another project). |
| EM-06 | SMS via Clickatell HTTP API (mobile verification) | `lib/utils.js` | Works | Credentials in the URL (SEC-01). |
| EM-07 | Email with attachments helper | `lib/utils.js` | Dead | |

## Socket.io events
One socket.io server on the web server (`app.js`). No auth. Rooms are named by RM's event id only, not club + event.

| ID | Direction | Event | Payload | Legacy | Notes |
|---|---|---|---|---|---|
| SO-01 | client → server | `join` | RM event id | Works | Joins the room, replies `update {type:'full'}` to that client. The old page sends `{eventId}` instead (Dead). |
| SO-02 | server → room | `update` | `{type:'full'}` | Works | After SY-02. |
| SO-03 | server → room | `update` | `{type:'newrun'|'delrun', payload:{r, p, c}}` | Works | Sent before the data is saved. |
| SO-04 | server → room | `update` | `{type:'initq'|'addq', payload:{q}}`, `{type:'delq', payload:<run id>}` | Works | |
| SO-05 | server → room | `update` | `{type:'reg', payload:<participant>}` | Works | |
| SO-06 | client → server → room | `chat` | text | Hidden | Broadcast to the sender's room. |
| SO-07 | server → room | `action` | `{type:'full'|'changes'|'update', …}` | Dead | Pre-OLR protocol. |
| SO-08 | server | connection count | | Dead | Counted, never used. |

## Route inventory
Auth key: **Public**; **Login** (any logged-in user, or `?cloudKey`); **ClubAdmin**; **Admin** (`ensureAdmin`); **API** (`authorize`: club admin, `?cloudkey`, or admin token).

| Method | Path | Auth | Feature | Legacy |
|---|---|---|---|---|
| GET | `/` | Public | PB-01..03 | Works |
| GET | `/home` | Public | PB-09 | Broken |
| GET | `/today` | Public | PB-05 | Stub |
| GET | `/features` | Login | — | Dead (never responds) |
| GET | `/downloads` | Login | CA-01 | Partial |
| GET | `/build/:id` | Login + admin/club admin | CA-02, UP-03 | Works |
| GET | `/backups` | Login + club admin | CA-03 | Partial |
| GET | `/backup/:filename` | Login + club admin | CA-05 | Stub |
| GET | `/club/:id` | Public | PB-06 | Partial |
| GET | `/live/:clubId/:clubEventId` | Public | LV-* | Works |
| GET | `/results` | Public | PB-07 | Works |
| GET | `/results/:id` | Public | PB-08 | Works |
| GET | `/result/:id` | Public | PB-10 | Dead |
| GET | `/runs/:id`, `/driver/:id` | Public | PB-11 | Stub |
| GET | `/test/upload` | Public | BK-06 | Broken |
| GET/POST | `/login` | Public | AU-02 | Works |
| GET | `/logout` | Public | AU-02 | Works |
| GET/POST | `/register` | Public | AU-03 | Hidden |
| GET | `/auth/facebook`, `/auth/facebook/callback`, `/auth/twitter`, `/auth/twitter/callback` | Public | AU-04 | Hidden |
| GET | `/user` | Login | US-01 | Works |
| GET | `/user/list` | Login (admin) | AD-13 | Partial |
| GET/POST | `/user/verifyMobile` | Login | US-02 | Works |
| GET | `/user/verify/:verifyId` | Public | US-03 | Broken |
| GET/POST | `/user/:id` | Login | US-01 | Partial |
| GET | `/admin` | Admin | AD-01 | Partial |
| GET | `/admin/checkins` | Admin | AD-11 | Works |
| GET | `/admin/tools` | Admin | AD-15 | Works |
| GET/POST | `/admin/sendemail` | Admin | AD-16 | Partial |
| GET | `/admin/results` | Admin | AD-08 | Works |
| GET | `/admin/backups` | Admin | AD-09 | Partial |
| GET | `/admin/downloads` | Admin | AD-10 | Works |
| GET | `/admin/builds` | Admin | AD-06 | Works |
| GET | `/admin/build/:id` | Admin | AD-07 | Works |
| POST | `/admin/build` | Admin | AD-05, AD-07 | Works |
| DELETE | `/admin/build/:id` | Admin | AD-06 | Works |
| GET | `/admin/user`, `/admin/user/:id` | Admin | AD-14 | Works |
| POST | `/admin/user` | Admin | AD-14 | Partial |
| GET | `/admin/clubs` | Admin | AD-02 | Works |
| GET/POST | `/admin/club/:id` | Admin | AD-04 | Works |
| POST | `/admin/club` | Admin | AD-03 | Works |
| GET | `/admin/events` | Admin | AD-12 | Partial |
| GET | `/api` | Public | — | Stub |
| POST | `/api/version/latest` | Public | UP-01 | Partial |
| GET | `/api/upgrade` | API | UP-02 | Works |
| GET | `/api/upgrade/:id` | API | UP-04 | Stub |
| POST | `/api/buildtest` | API (admin) | UP-06 | Dead |
| POST | `/api/build` | API (admin) | UP-05 | Partial |
| GET | `/api/build/:id` | API | UP-04 | Stub |
| DELETE | `/api/club/:id` | API (admin) | AD-17 | Works |
| GET | `/api/club/:id/sendwelcomeemail` | API (admin) | AD-15 | Partial |
| POST | `/api/results` | API | PR-01 | Works |
| DELETE | `/api/result/:id` | API | PR-02 | Partial |
| POST | `/api/olr` | API | SY-01..08 | Works |
| GET | `/api/event/:clubid/:id` | Public | SY-12, LV-01 | Works |
| GET | `/api/event/:clubid/:eventid/participant/:id/runs` | Public | SY-12, LV-16 | Works |
| POST | `/api/event` | API | SY-10 | Dead |
| PUT | `/api/event/:eventId` | API | SY-10 | Dead |
| PUT | `/api/participant/:id` | API | SY-10 | Dead |
| DELETE | `/api/event/:id` | API | SY-11 | Partial |
| DELETE | `/api/event/:clubId/:eventId` | API | SY-11 | Partial |
| POST | `/api/run`, `/api/run/:clubkey` | API / Public | SY-13 | Stub |
| GET | `/api/backup` | API | BK-02 | Partial |
| GET | `/api/backup/:filename` | API | BK-03 | Works |
| DELETE | `/api/backup/:filename` | API | BK-04 | Works |
| POST | `/api/backup` | API | BK-01 | Works |
| any | `/uploads/*` (static) | Public | SEC-06 | Works (should not) |

## Data model
MongoDB collections (Mongoose models in `models/`). Every model also has Mongo's `_id`. Several use a second `id` (a `shortid`) for URLs; public live URLs use `_id` instead.

| ID | Collection | Fields | Notes |
|---|---|---|---|
| DM-01 | `clubs` | `id`, `name`, `shortName`, `cloudKey` (indexed), `purchaseDate`, `expires` (YYYYMMDD numbers), `national`, `website`, `active`, `lastCheckinVersion`, `lastCheckinDate` | |
| DM-02 | `events` | `club`, `clubEventId` (RM's id), `season`, `location`, `dateInt` (YYYYMMDD), `date` (MM/DD/YYYY string), `eventNumber`, `lastSynched` (epoch ms), `name` (never set) | Index `club + clubEventId`. |
| DM-03 | `participants` | `club`, `event`, `clubEventId`, `clubParticipantId`, `runGroup {name, color, label}`, `memberId`, `driver {name, firstName, lastName, car {description, make, model, year, color}, carNumber}`, `axClass {name, paxClass, index, isLadies, isStock, category, include, description}`, `workerRole`, `finalTime`, `finalPaxTime`, `bestTime`, `bestPaxTime`, `rankOverall/Class/Pax`, `diffOverall/Pax/Class`, `diffPrevOverall/Pax/Class`, `totalCones/Dnfs/Reruns/Runs/CountedRuns`, `paxPoints`, `classPoints` | All standings are computed by RM and copied here. `memberId` and `workerRole` are stored and served publicly. |
| DM-04 | `runs` | `club`, `participant`, `event`, `clubEventId`, `clubParticipantId`, `clubRunId`, `runNumber`, `driverRunNumber`, `driver {…}`, `memberId`, `runGroup`, `session`, `axClass {…}`, `rawTime`, `totalTime`, `paxTime`, `cones`, `isDnf`, `getsRerun`, `isOff`, `finishTimestamp`, `coneHits [{station, cones}]`, `splitTimes []`, `timeOffBest`, `timeOffPax`, `rankOverall/Class/Pax`, `rankOverall/Class/PaxChange` | Rank fields are the driver's place after that run. Splits stored, never shown. |
| DM-05 | `runqueues` | `club`, `participant`, `event`, `clubEventId`, `clubParticipantId`, `clubRunId`, `runNumber`, `driverRunNumber`, `session`, `driver {name, axClass, car, carNumber}`, `axClass {name, paxClass, index}` | |
| DM-06 | `resultfiles` | `id`, `club`, `eventId` (RM's), `awsPath` (unused), `eventDateInt`, `dateUploaded`, `season`, `name`, `eventNumber`, `data` (deflated base64 HTML) | |
| DM-07 | `users` | `id`, `name`, `email`, `mobile`, `club`, `password` (HMAC-SHA1), `role`, `accessToken`, `providerId`, `profileImgPath`, `provider` (local/facebook/twitter), `providerPayload` (raw JSON), `providerScreenname`, email and mobile verification codes / flags / send dates, `dateCreated`, `dateUpdated`, `enabled`, `alerts []`, `sendEmailAlerts`, `sendSmsAlerts`, `lastLogin` | No unique index on email. |
| DM-08 | `builds` | `id`, `title`, `version`, `major`, `minor`, `release`, `os`, `bits`, `buildType`, `awsPath`, `dateUploaded`, `downloads`, `size`, `active`, `notes`, `releaseNotesUrl`, `isPublic`, `nodeVersion`, `isBeta` | |
| DM-09 | `downloads` | `build`, `user`, `dateDownloaded`, `source` (site / api) | |
| DM-10 | `versionchecks` | `ip`, `cloudKey`, `club`, `version`, `date`, `clubName`, `computerName`, `computer` | Stores the cloud key in plain text on every check-in. |
| DM-11 | `perfs` | `club`, `clubEventId`, `action`, `params`, `durationMs`, `sizeKbs`, `status`, `date` | |
| DM-12 | `backups`, `userclubs` | | Dead models. |
| DM-13 | `sessions` | express-session store | |
| DM-14 | S3 objects | `axtime-backups/<club _id>/<file>`, `axtime-builds/rm-v…zip` | |

## OLR payloads
What RM sends in `data` for each `type`, as the server reads it (`lib/olr.js`). Field lists for participants and runs follow DM-03 and DM-04, using RM's own ids.

| type | `data` |
|---|---|
| `full` | `{id, location, eventNumber, season, dateInt, participants: [participant with id], runs: [run with id, participantId], queue: [{id, participantId, driver, runNumber, driverRunNumber, axClass}]}` |
| `newrun` | `{r: run (with _id/id), p: the driver's participant stats (with id), c: [changed participants' stats (with id)]}` |
| `delrun` | same as `newrun` |
| `initq` | `{q: [queue entries]}` |
| `addq` | `{q: queue entry}` |
| `delq` | `{q: run id}` |
| `reg` | participant (with `_id`) |

## Integrations
| ID | Service | Used for | Notes |
|---|---|---|---|
| IN-01 | MongoDB (mLab in production) | All data and sessions | Provider is gone. |
| IN-02 | Amazon S3 | Builds, backups | Two buckets. |
| IN-03 | Amazon SES SMTP | All email | |
| IN-04 | Clickatell | SMS codes | |
| IN-05 | Facebook, Twitter OAuth | Social login | Disabled in UI. |
| IN-06 | Google Analytics (UA) | Page views | Retired by Google. |
| IN-07 | AXti.me RM 2.x | The only client of the API: `lib/olr.js`, post results, cloud backup/restore, version check, upgrade | See the RM side in `SeeTrai/axtimerm` `conversion/feature-inventory.md` and `phase-10-live-server.md`. |
| IN-08 | Public CDNs (maxcdn, googleapis) | CSS/JS | |
| IN-09 | forum.axti.me, axti.me install guides | Linked from the welcome email | |

## Security findings (SEC)
Measured against "keep snoopers and cheaters out". None of the legacy code or credentials should carry over.

| ID | Finding | Where |
|---|---|---|
| SEC-01 | **Hard-coded secrets** that look live: AWS access keys, SES SMTP user/password, Facebook and Twitter app secrets, session secret, a master admin token, Clickatell credentials, the password salt, a commented-out production Mongo URI with password, the demo club's cloud key and a seeded admin password. The repo was pushed to Bitbucket and Heroku. Treat all of them as leaked and revoke or rotate. | `settings.js`, `aws-config.json`, `app.js`, `lib/utils.js`, `routes/api.js`, `models/user.js`, `test/data.js` |
| SEC-02 | Anyone with the fixed `Authorization` header value is a full admin on every admin page and the API. | `lib/utils.js`, `routes/api.js` |
| SEC-03 | Passwords hashed with one HMAC-SHA1 and a global salt; no login rate limit; welcome email sends the password in plain text; admin forms show generated passwords in plain text. | `models/user.js`, `templates/club-welcome.html` |
| SEC-04 | Cloud key is a single long-lived secret per club, sent in URL query strings (lands in logs), stored in every check-in, shown on the admin clubs page and in admin backup links, emailed in the welcome email. A cloud key also logs into the website as the club's admin. | `lib/utils.js`, `routes/api.js`, views |
| SEC-05 | Weak ownership checks: any club can delete any club's posted results; OLR copies arbitrary payload fields into the database; no input validation on any upload. | `routes/api.js`, `lib/olr.js` |
| SEC-06 | `multer` runs on every route, so any multipart POST to any URL writes files into `public/uploads/`, which is served publicly at `/uploads/`. Uploaded builds and club backups stay there (51 files in the legacy folder today). | `app.js` |
| SEC-07 | Cross-site scripting: posted results HTML is served from the site's own origin; chat messages, driver names and class names are inserted as HTML in the live page. | `routes/index.js`, `live-results.js` |
| SEC-08 | No CSRF protection on any form; a state-changing GET sends emails. | admin forms, `/api/club/:id/sendwelcomeemail` |
| SEC-09 | Plain HTTP links throughout; session cookie not marked secure; sessions created for every visitor. | `app.js`, views |
| SEC-10 | No auth or rate limit on socket rooms and chat (spam / impersonation by "cheaters"), or on the version check (anyone can fill the check-in log). | `app.js`, `routes/api.js` |
| SEC-11 | Hidden features still live on the server: open registration, social logins. Disabled users and expired or inactive clubs are not blocked. | `app.js`, `lib/utils.js` |
| SEC-12 | Stack traces shown when `NODE_ENV` is not `production`. | `app.js` |
| SEC-13 | Privacy: everything RM sends about a participant (including `memberId`) is public through the read API; check-ins store computer names and the list of club names on each laptop, with IP. | `routes/api.js`, `lib/olr.js` |

## Known bugs
Beyond those already noted in the tables:
- "Latest version" picks by text sort of the version string (UP-01).
- `finalPaxTime` is misspelled in the full sync, so final PAX times from a full sync are never stored (SY-02).
- S3 listings only read the first 1000 objects and can answer twice (BK-02).
- Event deletes crash under cloud-key or admin-token auth (SY-11).
- `/user/list` and `/features` never respond for some users; `/home` and `/admin/events` can throw (PB-09, AD-12, AD-13).
- New registrations don't show in live standings until a full sync (LV-17).
- Downloads page script has a syntax error (CA-01).
- Temp files in `/tmp` and `public/uploads/` are never cleaned up.

## Dead code and junk files
- `lib/calc.js`: start of server-side standings maths, unfinished and unused (RM computes everything).
- `models/backup.js`, `models/userClub.js`.
- Pre-OLR protocol (SY-10, SO-07) and its page (PB-10, `results.js`, `results.jade`, `public/results.html`).
- `views/index.jade`, `views/user-edit.jade`, `views/runs.jade`, `views/driver.jade`, `views/admin/upload-build.jade` (empty), `views/test/upload.jade`.
- `bin/www` (second server).
- Scratch files `_temp.js`, `_test.js`, `_test-s3.js`, `_nochanges.json`, `_withchanges.json` (sample OLR-era payloads, useful as reference), `test/data.js` (wipes and seeds the DB), `test/versioncheck.js`.
- `notes.txt` (v1.0 goals: builds, backups, upload builds, track clubs, track installs) and `readme.md` (alert ideas: class ranking changes, your ranking changes, late cone calls).

## Decisions (2026-12-08)
Chris's answers to the first round of open questions. The rebuild plan maps IDs from these.

| ID | Decision | Affects |
|---|---|---|
| D-01 | **Old data: RM 2.3 cloud backups survive** on AWS as zip files (bucket `axtime-backups`, keys `<old club Mongo _id>/axtime-backup_<label>_<date-time>.zip`, per BK-*). The live-results and posted-results database is gone, so no old live pages or `/results/<id>` links can be restored. Keep RM's ids (`clubEventId`, `clubParticipantId`, `clubRunId`) so any later import lines up. See NR-12, NR-13. | DM-*, BK-*, PB-08 |
| D-02 | **Accept uploads from both RM 3 and RM 2.3.** RM 3 uses the new sync protocol (RM `phase-10-live-server.md`). RM 2.3 keeps working unchanged against a compatibility layer: `POST /api/olr` (all seven types), `POST /api/results`, the four `/api/backup` calls, `POST /api/version/latest` and `GET /api/upgrade`, with `?cloudkey=` auth. | SY-01..08, PR-01, BK-01..04, UP-01, UP-02 |
| D-03 | **Drop licenses** (purchase and expiry dates, AD-01 expiry list). Replace them with email verification of club admins plus protection against a club being taken over, by accident or on purpose, and against duplicate clubs. See NR-01..04. | AU-09, AU-10, AD-01..04, DM-01 |
| D-04 | **Drop software downloads**: builds, the downloads page, download history, build upload and new-build emails. For D-02, the RM 2.3 version check and upgrade calls still need a harmless answer (see Q-16). | CA-01, CA-02, UP-03..06, AD-05..07, AD-10, EM-03, DM-08, DM-09 |
| D-05 | **Keep cloud backups, data only**: the backup holds the club's RM data, not the program. Upload, list, download and delete from RM, plus a club admin page. | BK-01..04, CA-03, AD-09 |
| D-06 | **Restore from the cloud inside RM**: RM lists the club's cloud backups and restores one without leaving RM. RM 2.3 already does this through BK-02/BK-03; RM 3 needs it too. | BK-02, BK-03, NR-05 |

### New requirements (NR)
**When**: **Now** is in scope for the first version. **Future** is not built yet, but the first version's data model and APIs must leave room for it.

| ID | When | Requirement | Notes |
|---|---|---|---|
| NR-01 | Now | **Club registration**: a person signs up with name, email and password, verifies the email by link, then registers a club (name, short name, website, national body, time zone). The club gets its key only after the duplicate check (NR-02) passes. That person becomes the club's first Admin. | Replaces AD-03 as the normal path; the site admin can still create a club by hand. |
| NR-02 | Now | **No duplicate clubs**: on registration, match against existing clubs (name and short name, ignoring case and punctuation, and the website domain). A clear match stops with "this club already exists, ask its admin to invite you". A near match goes to the site admin's approval queue instead of being created. | |
| NR-03 | Now | **No takeovers**: people join a club only by invitation from one of its Admins (or from the site admin). Registering the same club name never grants access. Changing the club's key, its people or its details needs a verified Admin; every such change is logged and emailed to all of the club's Admins. A club always keeps at least one Admin. | |
| NR-04 | Now | **Club key handling**: keys are random, shown once, stored hashed, and can be rotated by an Admin (which emails all Admins). RM 2.3 keeps sending its existing key, so rotation must be paired with updating RM. | Fixes AU-09 and SEC-04. |
| NR-05 | Now | **Cloud backup and restore for RM 3**: an API RM 3 can call to upload a data backup, list backups and download one to restore. RM's own plan currently drops cloud backup (`SeeTrai/axtimerm` `conversion/feature-inventory.md`, `phase-08-packaging-backup.md`), so that plan needs updating to match D-05/D-06. | Cross-repo follow-up. |
| NR-06 | Now | **Invitations with roles**: an Admin invites someone by email with a role; the invite link expires (7 days), works once, and the person must sign in or sign up with that email. Admins can change roles and remove people. Proposed roles below. | Replaces AU-01's single club per user: one account can belong to several clubs with a role in each. |
| NR-07 | Now | **Accounts separate from club roles**: one account (email, password, verified email) with zero or more club memberships, each with a role. Password reset by email. Login rate limiting. | Needed now so NR-08/NR-09 fit later. |
| NR-08 | Future | **Member self-registration**: drivers create their own account and ask to join a club, or join by an open link the club shares. | |
| NR-09 | Future | **Link accounts to drivers by email**: when an account's verified email matches a driver's email in a club's synced data, offer to link them (the driver confirms; a club Admin or Manager can also link or unlink). | RM must then send driver emails, which today stay local (RM Phase 10 says contact details never leave the laptop); they should be sent only as a hash or kept private on the server and never shown publicly. Decide with Q-11. |
| NR-10 | Future | **My history**: a linked driver sees their past events, runs, seasons and standings across every club they've driven with. | Needs events kept over time (Q-11) and season data from RM. |
| NR-11 | Future | **Import results from other timing software** such as Pronto and AXware: a club Admin or Manager uploads that software's results export, and it becomes an event like any other. | Design the storage around a source-neutral event format (event, classes, drivers, runs, standings), with RM 2.3, RM 3 and imports as adapters into it. Formats to be researched when this starts. |
| NR-12 | Now | **Bring over the RM 2.3 cloud backups** (a few hundred zips of 3 to 4 MB, roughly 1 to 2 GB; keep **forever**): copy every zip from the old bucket into the new backup storage and attach each to its club, so clubs can still list and restore them from RM 2.3 and RM 3 (D-05, D-06). **Matching is automatic**: every backup's `settings.json` holds the club's cloud key, so the importer indexes backups by a hash of that key. An RM 2.3 laptop calling with its key sees its own backups straight away; a club registering on the new site claims its history by entering its old cloud key from RM's settings (this also proves ownership, NR-03). Backups whose key no club has claimed stay private to the site admin. | Format below. Backups hold members' contact details and password hashes, so they are encrypted at rest, never public, and only RM (by key) and the club's Admins and Managers can download them. |
| NR-13 | Future | **Past results from old backups**: each backup holds the club's whole RM database, so its events, drivers, runs and standings could be imported as the club's history (feeds NR-10 My history). Imported through the same source-neutral event format as NR-11. | Only with the club's agreement, since it publishes old data. |
| NR-14 | Future | **SMS** (Chris, 2026-12-09): keep every SMS feature for later: mobile verification (US-02), text alerts (US-04), texts to club Admins about key and people changes. | Provider chosen when built; opt-in and a verified number first. |

### RM 2.3 backup format (from a real 2020 sample)
A backup zip unpacks to one folder, `axtime-backup_<label>_YYYY-MM-DD-HH-MM-SS/`, holding a mongoexport of RM's whole database for one club. Some files are JSON arrays, others one JSON document per line, so an importer must accept both. The sample (RM 2.3.7, database version 1.0.2) covered 2014 to 2019:

| File | Format | Sample rows | Holds |
|---|---|---|---|
| `versions.json` | object | 1 | RM version and database version |
| `settings.json` | object | 1 | RM settings, including the club's **cloud key**, live event id, hardware settings |
| `clubs.json` | array | 1 | Club name, short name, unique-number rule, MotorsportReg ids, guest password, AXR ids |
| `seasons.json` | array | 7 | Each season's classes, PAX classes and indexes, points tables and rules |
| `events.json` | one per line | 19 | Event details, sessions, run groups, stations, worker roles, location, leaderboards |
| `members.json` | array | 1,605 | Member names, **emails, phones, addresses**, cars, numbers, classes, totals, MSR ids |
| `participants.json` | array | 1,581 | Per-event entries with driver, class, run group, standings and points |
| `runs.json` | one per line | 9,024 | Every run with times, cones by station, splits, penalties, rank changes |
| `times.json` | array | 45,718 | Raw timer readings per run |
| `ttods.json` | array | 140 | Top times per event |
| `users.json` | array | 452 | Event worker logins with **password hashes** |

This is everything NR-13 needs to rebuild a club's past events, seasons and standings, and NR-09 could link accounts to `members.json` emails.

### Proposed roles (NR-06)
| Role | Scope | Can |
|---|---|---|
| **Site admin** | Whole site (Chris) | Everything: approve near-duplicate clubs, create, suspend or merge clubs, act as any club's Admin, email all Admins, see audit logs. |
| **Admin** | One club | Everything for the club: club details, key rotation, invite and remove people, change roles, delete the club, plus everything a Manager can do. |
| **Manager** | One club | Run the club's online presence: hide, delete and resync events, post and delete results reports, upload, download and delete cloud backups, import results (NR-11), link drivers (NR-09). Can't touch people, roles or the key. |
| **Member** | One club (future, NR-08) | See the club's member-only pages and their own linked history; nothing administrative. |

Public visitors need no account to see live and posted results. Whether a separate read-only "Viewer" role is needed (for example to see backups without changing them) is Q-17.

## Open questions for Chris
Answered: Q-01 (old data, D-01, corrected: the cloud backups survive), Q-02 (old RM clients, D-02), Q-03 (downloads, D-04), Q-04 (backups, D-05), Q-05 (licenses, D-03). Still open, each with the reading the rebuild will use unless Chris says otherwise:

1. **Q-16 RM 2.3 version check.** With downloads gone, RM 2.3 still calls `POST /api/version/latest` and `GET /api/upgrade` on start. *Default reading:* answer the version check with 2.3's own latest version (so it never nags) and the upgrade call with an empty list, and log nothing beyond a count.
2. **Q-06 Accounts.** Partly answered by NR-06..10: invited Admins and Managers now, member accounts later. *Default reading* for the rest: no social login and no SMS; alerts (US-04) wait for member accounts.
3. **Q-07 Check-in telemetry.** *Default reading:* stop storing IP, computer name and club names; keep only the club's last RM version and check-in time.
4. **Q-08 Trash Talk chat.** *Default reading:* drop.
5. **Q-09 Posted HTML reports.** *Default reading:* keep accepting RM 2.3's HTML report (D-02 needs it), serve it from a separate, cookie-less origin or sandboxed frame; RM 3 events show final results rendered from synced data.
6. **Q-10 URLs.** *Default reading:* readable addresses like `/<club>/<season>/<event>`. No redirects needed for now since there's no old data (D-01).
7. **Q-11 Retention and privacy.** *Default reading:* keep results until a club admin hides or deletes them; publish only what's on a results sheet (name, car, number, class, times); never store member ids or contact details.
8. **Q-12 Customer email.** *Default reading:* keep a simple "email all club admins" tool for Chris, with an unsubscribe link.
9. **Q-13 Time zones.** *Default reading:* each club has a time zone, used for "today" and displayed times.
10. **Q-14 Credentials.** Please confirm the AWS, SES, Facebook, Twitter and Clickatell credentials in the old code are revoked.
11. **Q-15 Repo name.** RM's Phase 10 plan names the live server repo `SeeTrai/axtime-live`; this work is in `AXtime/rm-live`. *Default reading:* `AXtime/rm-live` is canonical and RM's docs should point here.
12. **Q-17 Roles.** Are Admin, Manager and (later) Member the right set, or do you also want a read-only Viewer, or an event-day role such as a "Timing" role limited to the club key and live results?
13. **Q-18 Old backups.** Answered: sample received (see the backup format), a few hundred files of 3 to 4 MB, keep forever. Original question: To plan NR-12, please share (a) one sample backup zip (drop it into this folder, not into git), (b) a listing of the bucket (`aws s3 ls s3://axtime-backups --recursive --summarize`, or the console's object count and total size), and (c) whether you want old backups kept forever, for a set time, or deleted once the club has restored them.
