// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  agoText,
  archiveSeasons,
  featuredEvent,
  followedDrivers,
  monogram,
  ordinal,
  seasonOf,
  seasonsOf,
  standingsPeek,
  websiteUrl,
} from '../../src/domain/clubHome.js';

/** @param {Partial<import('../../src/api/events.js').EventSummary>} e */
const ev = (e) =>
  /** @type {import('../../src/api/events.js').EventSummary} */ ({
    pathId: 'x',
    name: '',
    date: '2026-05-01',
    seasonName: '2026',
    eventNumber: 1,
    locationName: '',
    updatedAt: 0,
    entries: 0,
    topTime: null,
    ...e,
  });

/** @param {Partial<import('../../src/domain/standings.js').StandingsEntry>} e */
const entry = (e) =>
  /** @type {import('../../src/domain/standings.js').StandingsEntry} */ ({
    name: 'Sam Driver',
    classKey: 'SS',
    rank: 1,
    priorRank: null,
    totalE3: 0,
    totalWithDropsE3: 0,
    eventCount: 0,
    qualified: true,
    points: [],
    dropped: [],
    ...e,
  });

/** @param {Partial<import('../../src/domain/results.js').Participant>} p */
const driver = (p) =>
  /** @type {import('../../src/domain/results.js').Participant} */ ({
    id: 1,
    firstName: 'Ann',
    lastName: 'Driver',
    carNumber: '42',
    className: 'SS',
    rankOverall: 0,
    ...p,
  });

test('the page leads with today’s event (the latest updated), else the newest', () => {
  const events = [
    ev({ pathId: 'a', date: '2026-06-02', updatedAt: 1 }),
    ev({ pathId: 'b', date: '2026-06-02', updatedAt: 5 }),
    ev({ pathId: 'c', date: '2026-05-01' }),
  ];
  assert.deepEqual(featuredEvent(events, '2026-06-02'), {
    event: events[1],
    live: true,
    alsoToday: [events[0]],
  });
  assert.deepEqual(featuredEvent(events, '2026-06-09'), {
    event: events[0],
    live: false,
    alsoToday: [],
  });
  // An event published ahead of its day doesn't push the latest results off the page.
  const ahead = [ev({ pathId: 'next', date: '2026-07-01' }), ...events];
  assert.equal(featuredEvent(ahead, '2026-06-09')?.event.pathId, 'a');
  // Only events to come: the soonest.
  const future = [ev({ pathId: 'z', date: '2026-08-01' }), ev({ pathId: 'y', date: '2026-07-01' })];
  assert.equal(featuredEvent(future, '2026-06-09')?.event.pathId, 'y');
  assert.equal(featuredEvent([], '2026-06-09'), null);
});

test('seasons come from RM’s season name, else the year, newest first', () => {
  const events = [
    ev({ seasonName: '2026' }),
    ev({ seasonName: '', date: '2025-09-01' }),
    ev({ seasonName: '2026' }),
  ];
  assert.equal(seasonOf(events[1]), '2025');
  assert.deepEqual(seasonsOf(events), ['2026', '2025']);
});

test('the standings peek: PAX top places, or each class’s leader', () => {
  const boards = {
    pax: [3, 1, 2, 4, 5, 6].map((rank) => entry({ name: `P${rank}`, rank })),
    class: [
      entry({ name: 'S2', classKey: 'SS', rank: 2 }),
      entry({ name: 'S1', classKey: 'SS', rank: 1 }),
      entry({ name: 'T1', classKey: 'STR', rank: 1 }),
    ],
  };
  assert.deepEqual(
    standingsPeek(boards, 'pax').map((e) => e.name),
    ['P1', 'P2', 'P3', 'P4', 'P5'],
  );
  assert.deepEqual(
    standingsPeek(boards, 'class').map((e) => e.name),
    ['S1', 'T1'],
  );
  assert.deepEqual(standingsPeek({}, 'pax'), []);
});

test('followed drivers: by watch list or by car number, best place first', () => {
  const people = [
    driver({ id: 1, carNumber: '10', rankOverall: 4 }),
    driver({ id: 2, carNumber: '7a', rankOverall: 0 }),
    driver({ id: 3, carNumber: '22', rankOverall: 1 }),
    driver({ id: 4, carNumber: '99', rankOverall: 2 }),
  ];
  assert.deepEqual(
    followedDrivers(people, new Set([1]), new Set(['7A', '22'])).map((p) => p.id),
    [3, 1, 2],
  );
  assert.deepEqual(followedDrivers(people, new Set(), new Set()), []);
});

test('the archive counts sheets per season, newest first', () => {
  const r = (/** @type {string} */ season, eventDate = '') =>
    /** @type {any} */ ({ id: season, name: '', season, eventNumber: 1, eventDate, postedAt: 0 });
  assert.deepEqual(archiveSeasons([r('2015'), r('2019'), r('2015'), r('', '2014-05-01')]), [
    { season: '2019', count: 1 },
    { season: '2015', count: 2 },
    { season: '2014', count: 1 },
  ]);
});

test('places, monograms and how long ago', () => {
  assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 21, 22, 103, 0].map(ordinal), [
    '1st',
    '2nd',
    '3rd',
    '4th',
    '11th',
    '12th',
    '13th',
    '21st',
    '22nd',
    '103rd',
    '',
  ]);
  assert.equal(monogram({ name: 'Cascade Sports Car Club', shortName: 'cscc' }), 'CSCC');
  assert.equal(monogram({ name: 'Cascade Sports Car Club', shortName: '' }), 'CSC');
  assert.equal(agoText(0, 12_000), '12 s ago');
  assert.equal(agoText(0, 5 * 60_000), '5 min ago');
  assert.equal(agoText(0, 3 * 3600_000), '3 h ago');
  assert.equal(agoText(0, 2 * 86400_000), '');
  assert.equal(agoText(5000, 0), '0 s ago');
});

test('a club website typed without https:// still links; anything else does not', () => {
  assert.equal(websiteUrl('https://nwr.example.org/solo'), 'https://nwr.example.org/solo');
  assert.equal(websiteUrl('nwr.example.org'), 'https://nwr.example.org');
  assert.equal(websiteUrl(' example.org/ax '), 'https://example.org/ax');
  assert.equal(websiteUrl('javascript:alert(1)'), '');
  assert.equal(websiteUrl('not a site'), '');
  assert.equal(websiteUrl(null), '');
});
