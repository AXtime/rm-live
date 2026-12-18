// SPDX-License-Identifier: AGPL-3.0-only
import { createHash, randomBytes, randomInt } from 'node:crypto';
import express from 'express';
import { rateLimit } from 'express-rate-limit';
import * as v from 'valibot';
import { mustBePlatform } from '../auth/clubAccess.js';
import { clubFromKey } from '../auth/clubKey.js';
import { mustAuth, requireSiteAdmin } from '../auth/middleware.js';
import { decrypt, encrypt } from '../backups/crypto.js';
import { createGate } from '../backups/store.js';
import { checkCapture } from '../captures/check.js';
import { auditRepo } from '../db/repos/audit.js';
import { captureBlocksRepo, capturesRepo } from '../db/repos/captures.js';
import { clubsRepo } from '../db/repos/clubs.js';
import { fileRemovalsRepo } from '../db/repos/fileRemovals.js';
import { whileUploading } from '../storage/removals.js';
import { HttpError } from './errors.js';
import { readBody } from './ingest.js';
import { parseBody } from './validate.js';

// Timer captures (L33): RM's timer test (its P5.9 capture kit) records what a club's timer
// sends, labels it, and offers "Send to AXti.me". That send comes here from an RM paired with a
// club on live: a zip of cap-*.axtcap recordings with the draft truth and report. Chris (2026-12-16): the readings are
// not public. They are kept encrypted in the private file storage, only site admins list and
// download them, and nothing here publishes them or sends them anywhere else (GitHub included).
// A developer picks the ones that become test fixtures by hand.
//
// Event-day recordings (RM Phase 17, Chris 2026-12-17) come the same way, from the event page's
// "Send to AXti.me", with `X-Capture-Mode: recording`: a zip holding an anonymized `.axtrec`
// (itself a zip of manifest.json, start.db, inputs.jsonl and end.json) instead of an `.axtcap`,
// with a larger cap since a whole day's inputs and start database are bigger.
//
// Who may send (Chris, 2026-12-18): only an RM paired with a club, so the upload carries the
// club's key as sync does (`Authorization: Bearer`). Live knows which club sent each capture,
// counts sends per club, and a site admin can stop one club from sending. An RM that isn't
// paired offers "Download and email" to captures@axti.me instead. Since a key can leak, every
// upload is also checked file by file and kept only as the zip live builds again from what it
// read (captures/check.js), never as it arrived.

/** Most bytes one capture may be (the RM capture kit checks the same before sending). */
export const MAX_CAPTURE_BYTES = 5 * 1024 * 1024;

/** Most bytes one event-day recording (`X-Capture-Mode: recording`) may be. */
export const MAX_RECORDING_BYTES = 10 * 1024 * 1024;

/**
 * What one send in this mode may hold at most.
 * @param {string} mode
 */
export const maxBytes = (mode) => (mode === 'recording' ? MAX_RECORDING_BYTES : MAX_CAPTURE_BYTES);

/**
 * Limits on what can be sent: per address (counted before the key is checked), per club, all
 * together per day, and what is kept at once. Past the last two, sends are refused until a site
 * admin clears old captures.
 */
export const CAPTURE_LIMITS = {
  perAddressPerHour: 10,
  perClubPerHour: 10,
  perDay: 200,
  count: 2000,
  bytes: 2 * 1024 ** 3,
};

/** Crockford base32: no I, L, O or U, so a receipt read aloud or by phone can't be misheard. */
const RECEIPT_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** A new receipt such as `CAP-7K3Q-M9XA`. */
export function newReceipt() {
  let s = '';
  for (let i = 0; i < 8; i++) s += RECEIPT_ALPHABET[randomInt(RECEIPT_ALPHABET.length)];
  return `CAP-${s.slice(0, 4)}-${s.slice(4)}`;
}

const ReceiptSchema = v.pipe(
  v.string(),
  v.trim(),
  v.toUpperCase(),
  v.regex(/^CAP-[0-9A-Z]{4}-[0-9A-Z]{4}$/, 'not a receipt'),
);

/**
 * Optional free text from a header, URL-encoded by RM.
 * @param {number} max
 * @param {string} label
 */
const text = (max, label) =>
  v.optional(
    v.pipe(
      v.string(),
      v.trim(),
      v.maxLength(max, `${label} is at most ${max} characters`),
      v.regex(/^[^\p{Cc}]*$/u, `${label} has control characters`),
    ),
    '',
  );

const HeadersSchema = v.object({
  'x-capture-consent': v.literal(
    'test-data',
    'X-Capture-Consent must be test-data: the person agrees it may be used, anonymized, as test data',
  ),
  'x-capture-mode': v.picklist(
    ['guided', 'event-day', 'live', 'recording'],
    'X-Capture-Mode must be guided, event-day, live or recording',
  ),
  'x-capture-timer': text(100, 'X-Capture-Timer'),
  'x-capture-club': text(100, 'X-Capture-Club'),
  // The note may keep its line breaks; no other control characters.
  'x-capture-note': v.optional(
    v.pipe(
      v.string(),
      v.transform((s) => s.replace(/\r\n?/g, '\n')),
      v.trim(),
      v.maxLength(500, 'X-Capture-Note is at most 500 characters'),
      v.regex(/^(?:[^\p{Cc}]|\n)*$/u, 'X-Capture-Note has control characters'),
    ),
    '',
  ),
  'x-rm-version': text(40, 'X-RM-Version'),
});

/**
 * A header's value, URL-decoded (RM encodes them so any text fits). Missing → undefined.
 * @param {import('express').Request} req
 * @param {string} name
 */
function decodedHeader(req, name) {
  const raw = req.headers[name];
  if (typeof raw !== 'string') return undefined;
  try {
    return decodeURIComponent(raw);
  } catch {
    throw new HttpError('validation', `${name} is not valid URL encoding`, {
      fields: { [name]: 'is not valid URL encoding' },
    });
  }
}

/** @type {Record<string, string>} */
const MODE_NAMES = {
  guided: 'guided timer test',
  live: 'live view recording',
  'event-day': 'event day (timer recordings)',
  recording: 'event-day recording',
};

/**
 * The README.txt live writes into the zip it keeps, in place of the one RM sent.
 * @param {{ mode: string, club: { name: string, slug: string }, timer: string, note: string, rmVersion: string, receivedAt: number }} about
 */
export function captureReadme({ mode, club, timer, note, rmVersion, receivedAt }) {
  return [
    'A timer capture sent to live.axti.me (RM Live) from AXti.me RM.',
    '',
    `Kind: ${MODE_NAMES[mode] ?? mode}`,
    `Club: ${club.name} (${club.slug})`,
    ...(timer ? [`Timer: ${timer}`] : []),
    ...(rmVersion ? [`RM version: ${rmVersion}`] : []),
    `Received: ${new Date(receivedAt).toISOString()}`,
    ...(note ? ['', 'Note from the club:', note] : []),
    '',
    'The club agreed it may be used, anonymized, as test data. It is private: never post it',
    'anywhere as it is. Live checked every file and built this zip again from what it read.',
    '',
  ].join('\n');
}

/**
 * A capture as the site admin list shows it.
 * @param {import('../db/repos/captures.js').Capture} c
 */
const captureItem = (c) => ({
  receipt: c.id,
  mode: c.mode,
  timer: c.timer,
  clubId: c.clubId,
  clubName: c.clubName,
  note: c.note,
  rmVersion: c.rmVersion,
  files: c.files,
  size: c.size,
  receivedAt: c.createdAt,
  downloadedAt: c.downloadedAt,
});

/**
 * Mounted before the JSON body parser: the upload is the raw zip. On the platform host only.
 * @param {object} deps
 * @param {import('../db/sqlite.js').Db} deps.db
 * @param {import('../storage/storage.js').Storage} deps.storage The private file storage.
 * @param {Buffer} deps.key The backup key; captures are encrypted with it.
 * @param {ReturnType<typeof import('../auth/rateLimit.js').createRateLimiter>} deps.addressLimit
 *   Sends per address.
 * @param {ReturnType<typeof import('../auth/rateLimit.js').createRateLimiter>} deps.clubLimit
 *   Sends per club.
 * @param {typeof CAPTURE_LIMITS} [deps.limits]
 * @param {number} [deps.readDeadlineMs] How long a 5 MB body may take to arrive (5 MB in two
 *   minutes is about 350 kbit/s, slower than a weak phone hotspot). A recording, up to 10 MB,
 *   gets twice as long, so the same slow link still makes it.
 * @param {number} [deps.maxReading] Bodies read at once, from all addresses together; past it,
 *   a send is refused (503) rather than queued, so memory stays bounded (8 × 10 MB at most).
 * @returns {import('express').Router}
 */
export function capturesRouter({
  db,
  storage,
  key,
  addressLimit,
  clubLimit,
  limits = CAPTURE_LIMITS,
  readDeadlineMs = 2 * 60 * 1000,
  maxReading = 8,
}) {
  const router = express.Router();
  const repo = capturesRepo(db);
  const blocks = captureBlocksRepo(db);
  const removals = fileRemovalsRepo(db);
  // A body is read under its address's own turn (one at a time per address), with a deadline,
  // so a sender on a slow or stalling link only ever holds up itself. Encrypting and storing
  // then takes one of two shared turns, which no network wait can hold. At most `maxReading`
  // bodies are held at once across every address; a send past that is refused, not queued.
  const uploads = createGate(2);
  let reading = 0;
  /** @type {Map<string, ReturnType<typeof createGate>>} */
  const addressTurns = new Map();
  /** @template T @param {string} address @param {() => Promise<T>} fn @returns {Promise<T>} */
  const addressTurn = async (address, fn) => {
    let gate = addressTurns.get(address);
    if (!gate) {
      gate = createGate(1);
      addressTurns.set(address, gate);
    }
    try {
      return await gate.run(fn);
    } finally {
      if (!gate.busy()) addressTurns.delete(address);
    }
  };
  /**
   * @param {import('express').Request} req
   * @param {number} max Most bytes this send may hold.
   * @returns {Promise<Buffer>}
   */
  const readWithDeadline = (req, max) => {
    const deadlineMs = readDeadlineMs * Math.max(1, max / MAX_CAPTURE_BYTES);
    /** @type {NodeJS.Timeout | undefined} */
    let timer;
    const late = new Promise((_resolve, reject) => {
      timer = setTimeout(() => {
        reject(new HttpError('validation', 'The capture took too long to arrive', { status: 408 }));
        req.destroy();
      }, deadlineMs);
    });
    return /** @type {Promise<Buffer>} */ (
      Promise.race([readBody(req, max), late]).finally(() => clearTimeout(timer))
    );
  };
  const day = 24 * 60 * 60 * 1000;
  const unavailable = () =>
    new HttpError(
      'internal',
      'AXti.me is not taking timer captures right now. Download the zip and send it another way.',
      { status: 503 },
    );

  router.post('/captures', async (req, res) => {
    if (req.tenant?.kind !== 'platform') throw new HttpError('not_found', 'No such API endpoint');
    const gate = addressLimit.hit(req.ip ?? '');
    if (!gate.allowed) {
      req.resume();
      res.setHeader('Retry-After', String(Math.ceil(gate.retryAfterMs / 1000)));
      throw new HttpError('validation', 'Too many captures from here. Try again later.', {
        status: 429,
      });
    }
    // Only an RM paired with an active club: its key decides the club (401 / 403 otherwise).
    let club;
    try {
      ({ club } = clubFromKey(db, req));
    } catch (err) {
      req.resume();
      throw err;
    }
    if (blocks.isBlocked(club.id)) {
      req.resume();
      throw new HttpError(
        'forbidden',
        'This club can’t send timer captures to AXti.me right now. Download the zip and email it instead.',
      );
    }
    const clubGate = clubLimit.hit(String(club.id));
    if (!clubGate.allowed) {
      req.resume();
      res.setHeader('Retry-After', String(Math.ceil(clubGate.retryAfterMs / 1000)));
      throw new HttpError('validation', 'Too many captures from this club. Try again later.', {
        status: 429,
      });
    }
    const headers = parseBody(HeadersSchema, {
      'x-capture-consent': decodedHeader(req, 'x-capture-consent'),
      'x-capture-mode': decodedHeader(req, 'x-capture-mode'),
      'x-capture-timer': decodedHeader(req, 'x-capture-timer'),
      'x-capture-club': decodedHeader(req, 'x-capture-club'),
      'x-capture-note': decodedHeader(req, 'x-capture-note'),
      'x-rm-version': decodedHeader(req, 'x-rm-version'),
    });
    const tooManyToday = () => {
      res.setHeader('Retry-After', String(60 * 60));
      return new HttpError('validation', 'AXti.me has had too many captures today. Try tomorrow.', {
        status: 429,
      });
    };
    if (repo.countSince(db.clock() - day) >= limits.perDay) {
      req.resume();
      throw tooManyToday();
    }
    /** @param {number} size Bytes about to be added. */
    const full = (size) => {
      const use = repo.usage();
      return use.count >= limits.count || use.bytes + size > limits.bytes;
    };
    if (full(1)) {
      req.resume();
      throw unavailable();
    }
    const data = await addressTurn(req.ip ?? '', async () => {
      if (reading >= maxReading) {
        req.resume();
        res.setHeader('Retry-After', '60');
        throw unavailable();
      }
      reading++;
      try {
        return await readWithDeadline(req, maxBytes(headers['x-capture-mode']));
      } finally {
        reading--;
      }
    });
    const saved = await uploads.run(async () => {
      // Checked and built again under the shared turns, so at most two are unpacked at once.
      const checked = await checkCapture(data, headers['x-capture-mode'], {
        readme: captureReadme({
          mode: headers['x-capture-mode'],
          club,
          timer: headers['x-capture-timer'],
          note: headers['x-capture-note'],
          rmVersion: headers['x-rm-version'],
          receivedAt: db.clock(),
        }),
      });
      const storageKey = `captures/${randomBytes(16).toString('hex')}.bin`;
      // Queued first, so a crash before it's recorded leaves no file behind (removed nightly).
      removals.add([storageKey]);
      const row = await whileUploading(storageKey, async () => {
        await storage.put(storageKey, encrypt(key, checked.zip), {
          contentType: 'application/octet-stream',
        });
        // The limits again, in the transaction that records it, so sends arriving together
        // can't go past them.
        return db.transaction(() => {
          if (repo.countSince(db.clock() - day) >= limits.perDay) return 'daily';
          if (full(checked.zip.length)) return 'full';
          // A clash among 32^8 receipts is unlikely, but a second try costs nothing.
          let id = newReceipt();
          while (repo.get(id)) id = newReceipt();
          const row = repo.insert({
            id,
            mode: headers['x-capture-mode'],
            timer: headers['x-capture-timer'],
            clubId: club.id,
            // The club's name on live: the key says which club it is.
            clubName: club.name,
            note: headers['x-capture-note'],
            rmVersion: headers['x-rm-version'],
            files: checked.files,
            size: checked.zip.length,
            sha256: createHash('sha256').update(checked.zip).digest('hex'),
            storageKey,
          });
          removals.done(storageKey);
          return row;
        });
      });
      if (typeof row === 'string') {
        // A limit was reached while this one was arriving.
        await storage.remove(storageKey).then(
          () => removals.done(storageKey),
          () => {}, // Stays queued for the nightly retry.
        );
        if (row === 'daily') throw tooManyToday();
        throw unavailable();
      }
      return row;
    });
    res.status(201).json({
      receipt: saved.id,
      receivedAt: new Date(saved.createdAt).toISOString(),
      size: data.length,
    });
  });

  return router;
}

const BlockSchema = v.strictObject({
  clubId: v.pipe(v.number(), v.integer(), v.minValue(1)),
  blocked: v.boolean(),
});

/**
 * The site admin's list: see, download and delete captures, and stop a club sending them.
 * @param {object} deps
 * @param {import('../db/sqlite.js').Db} deps.db
 * @param {import('../storage/storage.js').Storage} deps.storage
 * @param {Buffer} deps.key
 * @param {typeof CAPTURE_LIMITS} [deps.limits]
 * @returns {import('express').Router}
 */
export function captureAdminRouter({ db, storage, key, limits = CAPTURE_LIMITS }) {
  const router = express.Router();
  const repo = capturesRepo(db);
  const blocks = captureBlocksRepo(db);
  const clubs = clubsRepo(db);
  const removals = fileRemovalsRepo(db);
  const downloads = createGate(2);
  // Each download decrypts a file in memory, so even site admins get a generous ceiling.
  const adminLimit = rateLimit({
    windowMs: 60 * 1000,
    limit: 120,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, _res, next) =>
      next(new HttpError('validation', 'Too many requests: try again shortly', { status: 429 })),
  });

  router.get('/admin/captures', adminLimit, requireSiteAdmin, (req, res) => {
    mustBePlatform(req);
    res.set('Cache-Control', 'no-store');
    const blocked = blocks.list();
    const blockedIds = new Set(blocked.map((b) => b.clubId));
    /** @type {Map<number, { slug: string, name: string } | null>} */
    const seen = new Map();
    /** @param {number | null} id */
    const clubOf = (id) => {
      if (id == null) return null;
      if (!seen.has(id)) {
        const c = clubs.getById(id);
        seen.set(id, c ? { slug: c.slug, name: c.name } : null);
      }
      const c = seen.get(id);
      return c ? { id, ...c, blocked: blockedIds.has(id) } : null;
    };
    res.json({
      items: repo.list().map((c) => ({ ...captureItem(c), club: clubOf(c.clubId) })),
      blocked,
      usage: repo.usage(),
      limits: { count: limits.count, bytes: limits.bytes },
    });
  });

  router.get('/admin/captures/:receipt/file', adminLimit, requireSiteAdmin, async (req, res) => {
    mustBePlatform(req);
    const capture = repo.get(parseBody(ReceiptSchema, req.params.receipt));
    if (!capture) throw new HttpError('not_found', 'No such capture');
    const data = await downloads.run(async () => {
      const file = await storage.get(capture.storageKey);
      if (!file) throw new HttpError('internal', 'The capture file is missing');
      const plain = decrypt(key, file);
      if (createHash('sha256').update(plain).digest('hex') !== capture.sha256) {
        throw new HttpError('internal', 'The capture file is damaged');
      }
      return plain;
    });
    repo.markDownloaded(capture.id);
    // Always a download, never shown in the browser: a plain zip, no sniffing, and a policy that
    // would run nothing even if a browser tried to show it.
    res.attachment(`${capture.id}.zip`);
    res.set({
      'Content-Type': 'application/zip',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
    });
    res.send(data);
  });

  // Stop one club sending captures (a leaked key, or a club sending junk), or let it again.
  router.post('/admin/captures/blocks', adminLimit, requireSiteAdmin, (req, res) => {
    mustBePlatform(req);
    const auth = mustAuth(req);
    const body = parseBody(BlockSchema, req.body);
    const club = clubs.getById(body.clubId);
    if (!club) throw new HttpError('not_found', 'No such club');
    db.transaction(() => {
      if (!blocks.set(club.id, body.blocked, auth.user.id)) return;
      // In the site's history only: the club's own history doesn't show site admin moves.
      auditRepo(db).add({
        clubId: null,
        userId: auth.user.id,
        action: body.blocked ? 'capture.club_blocked' : 'capture.club_unblocked',
        detail: { clubId: club.id, slug: club.slug, name: club.name },
        ip: req.ip,
      });
    });
    res.json({ blocked: blocks.list() });
  });

  router.delete('/admin/captures/:receipt', adminLimit, requireSiteAdmin, async (req, res) => {
    mustBePlatform(req);
    const receipt = parseBody(ReceiptSchema, req.params.receipt);
    const auth = mustAuth(req);
    const capture = db.transaction(() => {
      const found = repo.get(receipt);
      if (!found) return null;
      repo.remove(found.id);
      removals.add([found.storageKey]);
      auditRepo(db).add({
        clubId: null,
        userId: auth.user.id,
        action: 'capture.deleted',
        detail: { receipt: found.id, timer: found.timer, clubName: found.clubName },
        ip: req.ip,
      });
      return found;
    });
    if (!capture) throw new HttpError('not_found', 'No such capture');
    await storage.remove(capture.storageKey).then(
      () => removals.done(capture.storageKey),
      () => {}, // Stays queued for the nightly retry.
    );
    res.status(204).end();
  });

  return router;
}
