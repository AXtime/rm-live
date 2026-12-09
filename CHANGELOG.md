# Changelog

All notable changes to RM Live. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Added
- L5a live results pages: a club's address lists its events (today's on top), and `/e/<event>` shows the live results: next up and the latest 16 runs, Overall / Class / PAX standings with places and gaps (cards move when the order changes), driver search, driver info with every run, a watch list kept on the device, and top times. The page loads the event, applies each pushed change in order, and reloads after a gap, a whole send or a reconnect. Display helpers have tests (`web/test`, run by `npm test`).
- L3b public results API and live updates: `GET /api/v1/events` and `GET /api/v1/events/<pathId>` on a club's address, and socket.io pushes of each change with a per-event update number (a whole send from RM tells viewers to reload). Viewers can watch up to 3 events per connection. See `docs/public-api.md`.
- L3a ingest from RM 3: `GET /api/v1/hello` (test a club key) and `POST /api/v1/ingest` per `conversion/sync-protocol.md`. The club comes from the Bearer key alone; bodies may be gzip-compressed (5 MB); each kind keeps only results-sheet fields; a bad change refuses the whole request; changes apply by per-row marks within an install's epoch, with full sends, removal marks and resync. Events get a readable address on the club's site.
- L2b clubs and people (pages): register a club with a live web-address check and suggestions, your clubs on the account page with a Manage link that carries the login to the club's address, invitation pages (accept with your account or create one), the club's admin page (people and roles, invitations, club key shown once, history) and the site admin's approval queue.
- L2a clubs and people (server): register a club on the platform with a slug check and suggestions; a duplicate check refuses clear matches and sends near matches (and sanctioning-body names) to the site admin's approval queue. Memberships with Admin and Manager roles, email invitations (7 days, single use, for the invited address only), role changes and removal with at least one Admin always kept, an audit log, and an email to every Admin on each change. Club keys are random, shown once, stored as SHA-256 and replaced on rotation. A one-minute link carries a login from the platform to a club's subdomain.

### Fixed
- Review fixes for L2a, L2b and L3a: revoking sessions also cancels login handoffs; demoted Admins and withdrawn invitations are emailed; accepting an invitation as a new account is rate limited; ingest checks the key before reading the body, counts the bytes actually received, and treats a whole-event send as covering rows it left out; several club page fixes (key copy state, links in emails, UTC, address suggestions).

### Changed
- **License: AGPL-3.0-only** (was GPL-3.0-only), like RM 3. Every page's footer links to the running version's source (`sourceUrl`, `RMLIVE_SOURCE_URL`), and `GET /api/v1/site` returns it. Contributions need a DCO sign-off (CONTRIBUTING.md).
- `conversion/sync-protocol.md` now matches RM's copy: an `epoch` per install, full sends compared by snapshot id, removal marks, no `queue` kind.
- L1 accounts: sign up, email verification by link, log in and out, password reset by email, change name and password. Passwords are hashed with scrypt; sessions are host-only cookies stored as hashes; logins are throttled and email sends rate-limited; sign-up and reset never reveal whether an address has an account. Mail goes through Amazon SES in production and to `data/mail` in development. New pages: log in, create an account, confirm email, forgot and reset password, and your account.
- L0 foundations: server (Express 5, SQLite with migrations, health route, security headers, JSON error shape), club subdomain routing from the host name with a reserved-name list, `GET /api/v1/site`, and the Vue 3 web shell with themes. CI runs lint, types, tests, SPDX, token and license checks.
