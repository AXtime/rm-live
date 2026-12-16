# RM Live

[![codecov](https://codecov.io/gh/AXtime/rm-live/graph/badge.svg)](https://codecov.io/gh/AXtime/rm-live) [![CodeQL](https://github.com/AXtime/rm-live/actions/workflows/codeql.yml/badge.svg)](https://github.com/AXtime/rm-live/actions/workflows/codeql.yml) [![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/AXtime/rm-live/badge)](https://scorecard.dev/viewer/?uri=github.com/AXtime/rm-live) <sub>Unit test coverage of the server and the web modules with unit tests; the Vue screens aren't counted.</sub>

The online companion to [AXti.me RM](https://github.com/AXtime/axtime-rm): live and posted results for autocross clubs, club accounts and cloud backups, at live.axti.me.

The site is being rebuilt from the 2015 version. Start with:

- [docs/features.md](docs/features.md): what the old site did, and what's decided for the new one
- [conversion/plan.md](conversion/plan.md): the build plan, in chunks
- [conversion/sync-protocol.md](conversion/sync-protocol.md): the API that RM 3 uses
- [conversion/feature-parity.md](conversion/feature-parity.md): every legacy feature, with IDs

## Running it on your machine

You need Node 24.

```bash
npm ci
npm run dev
```

Run `npm run dev` from the repo root. It starts both halves together, and Ctrl+C stops both:

- the API server on port 3000, restarting when server code changes;
- the pages (Vite) on port 5180, which forward `/api` and live updates to the API server.

Open `http://live.localhost:5180` for the platform. A club is at `http://<slug>.localhost:5180`, after you register it on the platform. Browsers send `*.localhost` to your own machine, so no hosts file is needed.

If a port is taken, choose others:

```bash
RMLIVE_WEB_PORT=5190 RMLIVE_PORT=3010 npm run dev
```

### Settings profiles
Instead of typing `RMLIVE_*` variables each time, put them in a file:

| Command | Settings from |
|---|---|
| `npm run dev` | `.env` in the checkout, if there is one (not committed) |
| `npm run dev -- --env second-site` | `env/second-site.env`, with your own `env/second-site.local.env` (not committed) over it |
| `npm run dev -- --env path/to/my.env` | that file |

Committed profiles, each with its own data folder (`data-<name>/`, not committed) and ports, so they run beside your usual `npm run dev`:

| Profile | What it is | Open |
|---|---|---|
| `second-site` | A fresh RM Live: no clubs, no site admin | `http://live.localhost:5182` |
| `r2` | Files in an R2 (or S3) test bucket, as in production; put the bucket and keys in `env/r2.local.env` | `http://live.localhost:5184` |

[`env/example.env`](env/example.env) lists every setting; copy it to `.env` or `env/<name>.local.env` for your own. Variables set in your shell win over the files, and the files win over `rmlive.config.json` in the data folder. Keys and passwords go only in `.env` or `*.local.env`. Other commands take a profile with Node's own flag, for example the first site admin of the second site: `node --env-file=env/second-site.env server/src/cli/db.js site-admin you@example.com`. RM 3's `live-local` profile (`npm run dev -- --env live-local` in axtime-rm) sends to the usual one here, on port 3000.

Vite allows one dev server per checkout, so stop any other plain `npm run dev` here first (a profile is let through, since it has its own port). Running `npm run dev` inside `web/` on its own starts only the pages, so every API call fails until the API server is running too. Emails in development are written to `data/mail/` instead of being sent.

`npm test` runs the tests and `npm run check` runs everything CI runs. [AGENTS.md](AGENTS.md) has the rest of the commands and settings.

License: [AGPL-3.0-only](LICENSE). If you run a changed copy of RM Live for others, the license asks you to offer them its source. Contributions need a DCO sign-off: see [CONTRIBUTING.md](CONTRIBUTING.md).
