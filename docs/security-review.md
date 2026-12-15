# Security review before launch (L10)

This review covers the code at L10, on December 9, 2026. It is a read-through against the rules in AGENTS.md and the usual web risks, not a penetration test. Each item says what I checked and what was found. Fixes made in L10 are marked **fixed**.

## Accounts and sessions
- **Passwords** are hashed with scrypt (N = 2^15, 32 MB per hash) and compared in constant time. Logins are throttled per account and per address, and email sends are rate-limited per address and per email.
  - *Accepted:* each hash takes 32 MB for a moment, so many logins at once from many addresses could use a lot of memory. The throttle and the small number of accounts make this unlikely. If it ever happens, cap the hashes running at once.
- **Session cookie:** `__Host-` prefixed in production, HttpOnly, SameSite=Lax, Secure, host-only. The cookie set for a club's address doesn't reach any other club. Only the token's hash is stored. Sessions last 30 days and are deleted when an account is disabled.
- **Cross-site requests:** every write needs JSON, and a request with an `Origin` from another host is refused. Clubs share the parent domain, so SameSite alone wouldn't separate them; the host-only cookie and the Origin check do.
- **Login across addresses** (live.axti.me → a club): one-use tokens in the URL fragment, which never reaches a server or a log, and only their hash is stored.
- **Site admins** are accounts with a flag (no master token, SEC-02). The first one is made with `npm run db -- site-admin` on the server. Site admins can't change their own account, so there's always someone to undo a mistake.

## Clubs kept apart
- Club pages and APIs take the club from the host name (`req.tenant`). The L8 and L9 tests include another club's Admin trying an event's address and getting 404.
- Live viewers can only join events of the club whose address they're on, at most 3 events per socket and 30 joins a minute.
- A club key authorizes one club. Keys are stored as SHA-256 and can be replaced. A suspended club's keys are refused.

## What's published
- Ingest keeps only results-sheet fields (`domain/sync/wire.js` in RM, the valibot schemas here). Nothing else is stored or served.
- **Posted results HTML** from RM 2.3 is served with `Content-Security-Policy: sandbox; default-src 'none'`, so no script in it runs. It's on the club's own address, never the platform's.
- **Backups** are encrypted with AES-256-GCM before they're stored. Only the club's Admins and Managers, or RM with the club's key, can fetch them.

## Inputs and limits
- Every write route validates its body with valibot and checks permission; the tests cover 400, 401 and 403.
- Request size limits: JSON bodies 1 MB, ingest 5 MB as sent (50 MB unzipped), backups 95 MB, socket messages 4 KB.
- SQL is all prepared statements in `db/repos/`. The one place a number is put into SQL text (`clubMerge.js`) is the club's integer id, passed through `Number()`.
- Storage keys are made by the server and checked against a strict pattern, so a request can't reach a path outside storage.

## Secrets
- No secrets are in the repository. Settings come from the environment and `deploy/env.example` holds placeholders only.
- The backup key is environment-only in production. It also encrypts the nightly database copy, so a stolen bucket alone reveals nothing.
- RM 2.3's `?cloudkey=` is the only key in a URL. The app's log leaves it out (`logPath`).
  - **Fixed:** the Caddyfile now says not to add an access log, which would record it.

## Transport
- HTTPS everywhere. Behind Cloudflare (live.axti.me) there are no exceptions, and RM 2.3 is pointed at `https://live.axti.me`. Behind Caddy, RM 2.3's API stays on plain HTTP at `live.` (SEC-04), and other plain-HTTP requests are redirected.
  - **Fixed:** the first Caddyfile draft sent HSTS with `includeSubDomains` on every host, which would have told browsers to stop using plain HTTP for live.axti.me. HSTS is now sent on club addresses only, without `includeSubDomains`.
- Security headers come from the app: CSP, `X-Content-Type-Options`, `Referrer-Policy`, and `frame-ancestors` (any site for the embed widget, only the same site otherwise).

## Dependencies
- `npm audit --omit=dev` reported three high findings, all for `ws` 8.21 under `socket.io-client`. The server's own `ws` was already fixed, and the browser uses its own WebSocket, so nothing that runs in production was exposed.
  - **Fixed:** an `overrides` entry pins `ws` to 8.23.2. `npm audit` now finds nothing.
- Licenses are checked by `npm run check:licenses`.

## Denial of service
- Ingest is limited to 600 requests a minute per key, registration to 5 a day per account, invitations and claims to small hourly or daily limits.
- *Accepted:* there's no cap on live-viewer sockets per address. Spectators at an event often share one address (the venue's wifi or a phone carrier), so a cap would block real viewers. The load test held 5,000 sockets in about 420 MB. If abuse shows up, cap connections per address in Caddy.

## Launch tasks outside the code (Chris)
- Revoke the old site's leaked credentials (SEC-01, see [deploy.md](deploy.md)).
- Keep a copy of the backup key off the server.
- Point an uptime monitor at `/api/v1/health`.
