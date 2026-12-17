// SPDX-License-Identifier: AGPL-3.0-only
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { gzipSync, inflateRawSync, inflateSync } from 'node:zlib';
import * as v from 'valibot';
import { hashClubKey } from '../clubs/keys.js';
import { nameKey, shortNameKey, suggestSlugs, websiteHost } from '../clubs/match.js';
import { clubKeysRepo } from '../db/repos/clubKeys.js';
import { clubsRepo } from '../db/repos/clubs.js';
import { eventsRepo } from '../db/repos/events.js';
import { membershipsRepo } from '../db/repos/memberships.js';
import { oldSiteRepo } from '../db/repos/oldSite.js';
import { rejoinsRepo } from '../db/repos/rejoins.js';
import { reportsRepo } from '../db/repos/reports.js';
import { normalizeEmail, usersRepo } from '../db/repos/users.js';
import { applyRm2, PAYLOADS } from '../ingest/rm2.js';
import { readBson } from './bson.js';

/** RM 2.3 cloud keys are 32 characters; anything that can't be a key is left out. */
const CLOUD_KEY = /^[\x21-\x7e]{8,200}$/;
const REPORT_ID = /^[A-Za-z0-9_-]{6,20}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** The old roles: 'club admin' ran a club; 'admin' was the site's owner, who ran one too. */
const ADMIN_ROLES = new Set(['club admin', 'admin']);
/** Imported clubs get this until whoever claims them chooses theirs. */
const DEFAULT_TIME_ZONE = 'UTC';

/**
 * @typedef {object} ImportSummary
 * @property {{ added: number, linked: number, already: number }} clubs `linked`: clubs already
 *   here that hold the old club's cloud key (claimed through L7), which get its history.
 * @property {{ added: number, already: number, empty: number }} events
 * @property {{ added: number, already: number }} reports
 * @property {{ added: number, existing: number, memberships: number, waiting: number }} users
 *   `existing`: an account with that email is already here; it is left as it is and only given
 *   the club. `waiting`: old Admins of a club already live here, who wait to rejoin it.
 * @property {{ what: string, reason: string }[]} skipped
 */

/**
 * Bring the old live.axti.me's data in from a `mongodump` folder (L11). Run again, it adds only
 * what's new. Nothing imported is public: a club made here waits to be claimed, and a club's old
 * events and posted results stay off its pages until an Admin chooses to show them.
 *
 * Kept: clubs (name, short name, website, sanctioning body), each club's cloud key (hashed, as
 * its RM 2.3 key, so laptops still set up with it keep working once the club is claimed), events
 * with results-sheet data only, posted results reports, and accounts (name, email, the clubs they
 * ran). Dropped: passwords, phone numbers, verification codes, sessions, page views, version
 * checks, downloads and builds, and anything in a result that isn't on a results sheet.
 *
 * @param {object} deps
 * @param {import('../db/sqlite.js').Db} deps.db
 * @param {import('../storage/storage.js').Storage} deps.storage
 * @param {string} deps.dir The dump folder (`clubs.bson`, `events.bson` and so on).
 * @param {(line: string) => void} [deps.report] Progress.
 * @returns {Promise<ImportSummary>}
 */
export async function importOldSite({ db, storage, dir, report = () => {} }) {
  /** @type {ImportSummary} */
  const summary = {
    clubs: { added: 0, linked: 0, already: 0 },
    events: { added: 0, already: 0, empty: 0 },
    reports: { added: 0, already: 0 },
    users: { added: 0, existing: 0, memberships: 0, waiting: 0 },
    skipped: [],
  };
  const read = (/** @type {string} */ name) => {
    const file = path.join(dir, `${name}.bson`);
    return existsSync(file) ? [...readBson(readFileSync(file))] : [];
  };
  const clubs = clubsRepo(db);
  const keys = clubKeysRepo(db);
  const old = oldSiteRepo(db);

  // --- Clubs ---
  /** @type {Map<string, number>} old club id → club id here */
  const clubIds = new Map();
  for (const c of read('clubs')) {
    const legacyId = String(c._id);
    const name = String(c.name ?? '').trim();
    if (!name) {
      summary.skipped.push({ what: `club ${legacyId}`, reason: 'no name' });
      continue;
    }
    const id = db.transaction(() => {
      const known = old.clubIdByLegacyId(legacyId);
      if (known !== null) {
        summary.clubs.already += 1;
        return known;
      }
      const key = typeof c.cloudKey === 'string' && CLOUD_KEY.test(c.cloudKey) ? c.cloudKey : null;
      const holder = key ? keys.findAny(hashClubKey(key)) : null;
      if (holder) {
        // A club here already uses the old key (it claimed its old backups): it is this club.
        old.setLegacyClub(holder.clubId, legacyId, false);
        summary.clubs.linked += 1;
        return holder.clubId;
      }
      const shortName = String(c.shortName ?? '').trim() || name.slice(0, 20);
      const website = String(c.website ?? '').trim() || null;
      const slug = freeSlug(clubs, name, shortName);
      const club = clubs.insert({
        slug,
        name: name.slice(0, 100),
        shortName: shortName.slice(0, 20),
        website,
        nationalBody: String(c.national ?? '').trim() || null,
        timeZone: DEFAULT_TIME_ZONE,
        status: 'pending',
        nameKey: nameKey(name),
        shortNameKey: shortNameKey(shortName),
        websiteHost: websiteHost(website),
        createdBy: null,
      });
      old.setLegacyClub(club.id, legacyId, true);
      if (key) {
        keys.replace({
          clubId: club.id,
          kind: 'rm2-legacy',
          keyHash: hashClubKey(key),
          prefix: key.slice(0, 6),
          createdBy: null,
        });
      }
      summary.clubs.added += 1;
      return club.id;
    });
    clubIds.set(legacyId, id);
  }
  report(
    `Clubs: ${summary.clubs.added} added, ${summary.clubs.linked} matched by cloud key, ${summary.clubs.already} imported before`,
  );

  // --- Events, from participants and runs grouped by club and RM's event id ---
  const byEvent = (/** @type {Record<string, any>[]} */ docs) => {
    /** @type {Map<string, Record<string, any>[]>} */
    const map = new Map();
    for (const d of docs) {
      const k = `${d.club}/${d.clubEventId}`;
      const list = map.get(k) ?? [];
      list.push(d);
      map.set(k, list);
    }
    return map;
  };
  const participants = byEvent(read('participants'));
  const runs = byEvent(read('runs'));
  const events = eventsRepo(db);
  for (const e of read('events')) {
    const clubId = clubIds.get(String(e.club));
    const liveId = String(e.clubEventId ?? '');
    if (clubId === undefined || !liveId) continue;
    const people = participants.get(`${e.club}/${liveId}`) ?? [];
    if (!people.length) {
      summary.events.empty += 1;
      continue;
    }
    if (events.get(clubId, liveId)) {
      // Imported before, or the club's RM has sent it here since: either way it stays as it is.
      summary.events.already += 1;
      continue;
    }
    const payload = {
      id: liveId,
      location: e.location ?? '',
      eventNumber: e.eventNumber ?? 0,
      season: String(e.season ?? ''),
      dateInt: String(e.dateInt ?? ''),
      participants: people.map(({ _id, ...p }) => ({ ...p, id: p.clubParticipantId })),
      runs: (runs.get(`${e.club}/${liveId}`) ?? []).map(({ _id, ...r }) => ({
        ...r,
        id: r.clubRunId,
        participantId: r.clubParticipantId,
      })),
      queue: [],
    };
    const parsed = v.safeParse(PAYLOADS.full, payload);
    if (!parsed.success) {
      const issue = parsed.issues[0];
      summary.skipped.push({
        what: `event ${e.dateInt ?? '?'} of old club ${e.club}`,
        reason: `${v.getDotPath(issue) ?? 'event'}: ${issue.message}`,
      });
      continue;
    }
    db.transaction(() => {
      const outcome = applyRm2(db, clubId, 'full', liveId, parsed.output);
      const synched =
        typeof e.lastSynched === 'number' && e.lastSynched > 1e12 ? e.lastSynched : null;
      old.markEventImported(outcome.eventId, String(e.name ?? '').slice(0, 200), synched);
    });
    summary.events.added += 1;
  }
  report(
    `Events: ${summary.events.added} added, ${summary.events.already} already here, ${summary.events.empty} with no results`,
  );

  // --- Posted results ---
  const reports = reportsRepo(db);
  for (const r of read('resultfiles')) {
    const clubId = clubIds.get(String(r.club));
    const rmEventId = String(r.eventId ?? '');
    if (clubId === undefined || !rmEventId) continue;
    if (reports.forEvent(clubId, rmEventId)) {
      summary.reports.already += 1;
      continue;
    }
    let html;
    try {
      const packed = Buffer.from(String(r.data ?? ''), 'base64');
      html = inflateOrRaw(packed);
    } catch {
      summary.skipped.push({ what: `posted results ${r.id}`, reason: 'could not be unpacked' });
      continue;
    }
    const id =
      // `seasons` is the season list's address (`/reports/seasons`), never a report's.
      typeof r.id === 'string' &&
      REPORT_ID.test(r.id) &&
      r.id !== 'seasons' &&
      !old.reportIdTaken(r.id)
        ? r.id
        : randomBytes(9).toString('base64url');
    const storageKey = `reports/${clubId}/${randomBytes(12).toString('base64url')}.html.gz`;
    await storage.put(storageKey, gzipSync(html), { contentType: 'application/gzip' });
    const date = String(r.eventDateInt ?? '');
    try {
      db.transaction(() => {
        // Checked again: another run may have added it while the file was stored.
        if (reports.forEvent(clubId, rmEventId)) throw new Error('already');
        old.insertReport({
          id,
          clubId,
          rmEventId,
          name: String(r.name ?? '').slice(0, 200),
          season: String(r.season ?? ''),
          eventNumber: Number.isFinite(r.eventNumber) ? Math.trunc(r.eventNumber) : 0,
          eventDate: /^\d{8}$/.test(date)
            ? `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}`
            : '',
          storageKey,
          size: html.length,
          postedAt: typeof r.dateUploaded === 'number' ? r.dateUploaded : db.clock(),
        });
      });
    } catch (err) {
      await storage.remove(storageKey);
      if (err instanceof Error && err.message === 'already') {
        summary.reports.already += 1;
        continue;
      }
      throw err;
    }
    summary.reports.added += 1;
  }
  report(`Posted results: ${summary.reports.added} added, ${summary.reports.already} already here`);

  // --- Accounts ---
  const users = usersRepo(db);
  const memberships = membershipsRepo(db);
  const rejoins = rejoinsRepo(db);
  for (const u of read('users')) {
    const legacyId = String(u._id);
    const email = normalizeEmail(String(u.email ?? ''));
    if (!EMAIL.test(email) || u.enabled === false) continue;
    db.transaction(() => {
      let userId = old.userIdByLegacyId(legacyId);
      if (userId === null) {
        const existing = users.getByEmail(email);
        if (existing) {
          userId = existing.id;
          summary.users.existing += 1;
        } else {
          userId = old.insertUser({
            email,
            name:
              String(u.name ?? '')
                .trim()
                .slice(0, 100) || email.split('@')[0],
            legacyId,
            createdAt: typeof u.dateCreated === 'number' ? u.dateCreated : db.clock(),
          });
          summary.users.added += 1;
        }
      }
      const clubId = u.club ? clubIds.get(String(u.club)) : undefined;
      if (
        clubId !== undefined &&
        ADMIN_ROLES.has(String(u.role)) &&
        !memberships.roleOf(clubId, userId)
      ) {
        // A club that is already live (matched by its cloud key, or claimed since an earlier
        // import) has Admins who decide: its old Admins wait to rejoin it instead.
        if (clubs.getById(clubId)?.unclaimed) {
          memberships.upsert(clubId, userId, 'admin');
          summary.users.memberships += 1;
        } else if (!rejoins.has(clubId, userId)) {
          rejoins.hold(clubId, userId, 'admin');
          summary.users.waiting += 1;
        }
      }
    });
  }
  report(
    `Accounts: ${summary.users.added} added (each confirms with a password-reset email), ${summary.users.existing} already here, ${summary.users.memberships} made Admins of their club, ${summary.users.waiting} waiting to rejoin a club already here`,
  );
  return summary;
}

/**
 * The first free address from the club's names, or one with a number after it.
 * @param {ReturnType<typeof clubsRepo>} clubs
 * @param {string} name
 * @param {string} shortName
 */
function freeSlug(clubs, name, shortName) {
  const ideas = suggestSlugs(name, shortName);
  for (const s of ideas) if (!clubs.slugTaken(s)) return s;
  const base = (ideas[0] ?? 'old-club').slice(0, 26);
  for (let n = 2; ; n++) if (!clubs.slugTaken(`${base}-${n}`)) return `${base}-${n}`;
}

/** The old site stored reports deflated; a few may be raw deflate. @param {Buffer} data */
function inflateOrRaw(data) {
  try {
    return inflateSync(data);
  } catch {
    return inflateRawSync(data);
  }
}
