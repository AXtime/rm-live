# AGENTS.md

Instructions for AI coding agents (Claude Code, Codex, Copilot and others) working in this repository. Human contributors may find it useful too. If something here conflicts with a direct instruction from the human you're working with, follow the human and mention the conflict.

## 1. What this project is
**RM Live** (live.axti.me) is the online companion to [AXti.me RM](https://github.com/AXtime/axtime-rm), the autocross registration and timing software. RM runs an event on a laptop with no internet needed. When the laptop is online, it pushes results to RM Live, so anyone can follow along. RM Live also hosts club accounts and cloud backups of RM's data.

Each club is served on its own subdomain (`<slug>.axti.me`); the platform (sign-up, club directory, site admin, and the API RM calls) is `live.axti.me`.

**Current state:** being rebuilt from the 2015 version. All work follows [conversion/plan.md](conversion/plan.md), in chunks `L0` to `L10`. The old app (`legacy/rmlive`, not in this repo) is **reference only**.

## 2. The non-negotiables
1. **Never copy code from the legacy app**, and **never copy the credentials** found in it (feature-parity SEC-01). Read it to learn behaviour, then write new code.
2. **No secrets or real personal data** in code, tests, fixtures, logs or screenshots. The `axtime-backup_*` folders in the repo root are real club backups: they're git-ignored; never commit, quote or use them as fixtures.
3. **Club isolation.** Club pages and APIs take the club from `req.tenant` (set from the host name), never from an id in the URL or body. Club keys authorize exactly one club. Tests prove one club can't read or change another's data.
4. **Publish only results-sheet data**: names, car, number, class, times, ranks, and what RM announces to everyone at the event. Never store or serve member ids, contact details, notes or payment state.
5. **Times are integer milliseconds** and PAX indexes integers in ten-thousandths, as in RM 3.
6. **SQL lives only in `server/src/db/repos/`**, and **migrations are append-only** (`server/src/db/migrations/NNN_name.sql`; never edit one that's on `main`).
7. **Every API write route has validation (valibot) and a permission check, with tests for both** (valid request, invalid body → 400, no permission → 401/403).
8. **State changes go through the HTTP API**, never through socket messages. Sockets only push.
9. **Secrets are hashed or encrypted at rest**: passwords with scrypt, club keys and email tokens as hashes, backups encrypted. Keys never go in URLs we design (RM 2.3's `?cloudkey=` is the one legacy exception, and `logPath` keeps it out of logs).
10. **Dependencies:** prefer Node built-ins, then well-maintained libraries. Licenses must be compatible with AGPL-3.0-only (`npm run check:licenses`). Justify each new runtime dependency in the PR.
11. **The RM 3 API is a contract.** Changes to `conversion/sync-protocol.md` must match `AXtime/axtime-rm` `conversion/sync-protocol.md`.

12. **License is AGPL-3.0-only.** Commits need a DCO `Signed-off-by` from a person ([CONTRIBUTING.md](CONTRIBUTING.md)); agents never sign off on someone's behalf.

## 3. Where to find things
| You need | Look in |
|---|---|
| The plan, chunks and defaults | [conversion/plan.md](conversion/plan.md) |
| What the old site did, feature IDs, decisions, open questions | [conversion/feature-parity.md](conversion/feature-parity.md), [docs/features.md](docs/features.md) |
| The API RM 3 calls | [conversion/sync-protocol.md](conversion/sync-protocol.md) |
| RM 3's conventions (this repo follows them) | `AXtime/axtime-rm` `conversion/conventions.md` |

```
server/src/
  index.js  config.js  log.js  app.js  version.js
  tenant/      host.js (host → platform or club), reserved.js (reserved slugs)
  db/          sqlite.js, migrate.js, migrations/*.sql, repos/*.js   ← only place with SQL
  api/         routers per resource, errors.js, validate.js
server/test/   mirrors src/; helpers/
web/src/       api/ stores/ layouts/ views/ components/ styles/
```

## 4. Commands
| Task | Command |
|---|---|
| Install | `npm ci` |
| Dev (server + Vite) | `npm run dev` from the repo root, then open `http://live.localhost:5180` (a club: `http://<slug>.localhost:5180`). Ports: `RMLIVE_WEB_PORT` (pages, default 5180), `RMLIVE_PORT` (API server, default 3000). Settings from `.env`; a profile: `npm run dev -- --env second-site` reads `env/second-site.env` and `env/second-site.local.env` (README, Settings profiles) |
| Tests | `npm test`; one file: `node --test server/test/app.test.js`; with coverage into `coverage/lcov.info` (CI sends it to Codecov): `npm run test:coverage` |
| Lint / format | `npm run lint` / `npm run format` |
| Type check | `npm run typecheck` |
| Everything CI runs | `npm run check` |
| Build and run | `npm run build && npm start` (`http://live.localhost:3000`) |
| Import the old site's database (a `mongodump` folder) | `npm run import:old-site -- <folder> [--dry-run]` (holds real accounts and keys: never commit or quote it) |
| Import the old site's RM 2.3 backups | `npm run import:old-backups -- <folder> [--dry-run]` (a copy of the old bucket; same settings as the server) |
| Database copy, restore, first site admin | `npm run db -- backup`, `npm run db -- fetch <YYYY-MM-DD> <file>`, `npm run db -- site-admin <email>` (production: [docs/deploy.md](docs/deploy.md)) |
| Changelog: waiting entries / move them into CHANGELOG.md in a release PR | `npm run changelog` / `npm run changelog:release -- 0.2.0` (gathers `changelog.d/*.md` under `## [0.2.0] - today` and deletes them; run again after merging `main` into the release PR) |
| Load test | `node scripts/load-test.js [--clubs 10] [--viewers 50] [--seconds 60]` |

Settings come from `data/rmlive.config.json` (created on first run) and `RMLIVE_*` environment variables: `RMLIVE_PORT`, `RMLIVE_HOST`, `RMLIVE_BASE_DOMAIN` (`localhost` in dev, `axti.me` in production), `RMLIVE_TRUST_PROXY`, `RMLIVE_LOG_LEVEL`, `RMLIVE_DATA_DIR`, `RMLIVE_CONTACT_EMAIL` (shown on the privacy page), and for files `RMLIVE_STORAGE` (`disk` or `s3`) with `RMLIVE_STORAGE_BUCKET`, `RMLIVE_STORAGE_REGION`, `RMLIVE_STORAGE_ENDPOINT`, and for a bucket with its own credentials (R2) `RMLIVE_STORAGE_ACCESS_KEY_ID` and `RMLIVE_STORAGE_SECRET_ACCESS_KEY` (environment only). Backups are encrypted with `RMLIVE_BACKUP_KEY` (32 bytes in base64, environment only; required with `s3`). With `disk` and no key, one is made in `data/backup.key`: keep it, or the backups can't be read. Public photo files from RM (L18) go to their own bucket, `RMLIVE_PHOTOS_BUCKET`, served from `RMLIVE_PHOTOS_URL` (photos.axti.me); with `s3` and either unset, photos are off; with `disk` they go to `data/photos` and are served under `/photo-files/`. `RMLIVE_PHOTO_QUOTA_GB` (default 50) caps one club's photo files. Photo backups from RM (L21: originals and private photos) go encrypted to the private storage, like cloud backups, capped by `RMLIVE_PHOTO_BACKUP_QUOTA_GB` (default 100); they need the backup key. Web push for followed drivers signs with `RMLIVE_VAPID_PUBLIC_KEY` and `RMLIVE_VAPID_PRIVATE_KEY` (environment only; `npm run push:keys` makes a pair); with `disk` and none set, a pair is made in `data/vapid.json`, and with `s3` and none set, notifications are off. Cloudflare Turnstile on the sign-up, log in, reset, claim and invitation forms uses `RMLIVE_TURNSTILE_SITE_KEY` and `RMLIVE_TURNSTILE_SECRET` (environment only, both or neither; off when unset, as in tests, which pass a fake `humanCheck` to `startTestServer`). A new form that sends email or tries a password goes in `HUMAN_CHECKED_ROUTES` (`app.js`) and draws `HumanCheck.vue`.

CI on a pull request runs `check (Node 26)` (with coverage) and CodeQL; a PR that changes only Markdown, images in `docs/`, `conversion/` or `changelog.d/` skips them. Node 26 (`.node-version`) is the only Node version supported and tested. Checks run only on PRs into `main`: a stacked PR gets them once its parent merges and it targets `main`; then merge `main` into it (a retarget alone starts nothing).

Gotchas: `fetch()` can't set the `Host` header, so tests of host routing use `node:http` (see `hostRequest` in `server/test/app.test.js`). `db.transaction(fn)` callbacks must be synchronous. Biome 2 also formats Markdown, so `biome.json` excludes `*.md`.

## 5. How to do a task
1. Find the chunk in `conversion/plan.md` and the feature IDs it covers.
2. Read neighbouring code and tests; match their patterns.
3. Write tests first or alongside.
4. Keep the change to the chunk; mention other fixes at the end instead of making them.
5. Update the chunk's rows in the plan's feature mapping and `docs/features.md` if users see a change, and add a changelog entry as a new file `changelog.d/<short-name>.<type>.md` (never edit `CHANGELOG.md` itself outside a release PR; see `changelog.d/README.md`).
6. Run `npm run check`.
7. One PR per chunk, titled with the chunk ID. Agents don't merge.

## 6. Style
- ES modules, `async`/`await`, JSDoc on exported functions, no default exports except Vue components.
- Every source file starts with `// SPDX-License-Identifier: AGPL-3.0-only` (`<!-- … -->` in `.vue`/HTML, `--` in SQL).
- Biome formatting (2 spaces, single quotes, semicolons, width 100).
- Web: Vue 3 `<script setup>` in plain JS, styles from design tokens only (`npm run check:tokens`), every request through `web/src/api/client.js`.
- Errors: `{ error: { code, message, fields? } }` with codes `validation`, `unauthorized`, `forbidden`, `not_found`, `conflict`, `internal`.
