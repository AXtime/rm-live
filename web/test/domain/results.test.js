// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  carText,
  classGroups,
  coneDetail,
  formatGap,
  formatTime,
  penaltyText,
  queue,
  recentRuns,
  runsOf,
  searchDrivers,
  standings,
} from '../../src/domain/results.js';

/** @param {Partial<import('../../src/domain/results.js').Participant>} p */
const driver = (p) =>
  /** @type {import('../../src/domain/results.js').Participant} */ ({
    id: 1,
    firstName: 'Ann',
    lastName: 'Lee',
    carNumber: '1',
    carYear: null,
    carMake: '',
    carModel: '',
    carColor: '',
    className: 'SS',
    paxClass: '',
    paxIndexE4: 10000,
    isLadies: false,
    isFun: false,
    isRookie: false,
    runGroupId: null,
    bestMs: 0,
    bestPaxMs: 0,
    totalRuns: 0,
    countedRuns: 0,
    totalCones: 0,
    rankOverall: 0,
    diffOverallMs: 0,
    diffPrevOverallMs: 0,
    rankPax: 0,
    diffPaxMs: 0,
    diffPrevPaxMs: 0,
    rankClass: 0,
    diffClassMs: 0,
    diffPrevClassMs: 0,
    ...p,
  });

test('times and penalties read as on results sheets', () => {
  assert.equal(formatTime(45123), '45.123');
  assert.equal(formatTime(75010), '75.010');
  assert.equal(formatTime(0), '');
  assert.equal(formatGap(512), '+0.512');
  assert.equal(formatGap(0), '');
  assert.equal(penaltyText({ penalty: '', cones: 2 }), '+2');
  assert.equal(penaltyText({ penalty: 'dnf', cones: 0 }), 'DNF');
  assert.equal(penaltyText({ penalty: 'rerun', cones: 0 }), 'RRN');
  assert.equal(
    coneDetail({
      cones: 2,
      coneHits: [
        { station: 4, cones: 1 },
        { station: 7, cones: 1 },
      ],
    }),
    '1 @ Station 4, 1 @ Station 7',
  );
  assert.equal(coneDetail({ cones: 1, coneHits: [] }), '1 cone');
  assert.equal(
    carText({ carYear: 2004, carColor: 'Red', carMake: 'Mazda', carModel: 'Miata' }),
    '2004 Red Mazda Miata',
  );
});

test('standings follow RM’s places; drivers without a time come last', () => {
  const people = [
    driver({
      id: 1,
      carNumber: '30',
      bestMs: 46000,
      rankOverall: 2,
      rankClass: 1,
      className: 'SS',
    }),
    driver({
      id: 2,
      carNumber: '4',
      bestMs: 45000,
      rankOverall: 1,
      className: 'STR',
      paxClass: '',
    }),
    driver({ id: 3, carNumber: '12', rankOverall: 0, className: 'SS' }),
    driver({ id: 4, carNumber: '2', bestMs: 50000, rankOverall: 3, isFun: true, rankPax: 0 }),
  ];
  assert.deepEqual(
    standings(people, 'overall').map((s) => s.driver.id),
    [2, 1, 4, 3],
  );
  assert.deepEqual(
    standings(people, 'pax')
      .map((s) => s.driver.id)
      .includes(4),
    false,
  );
  assert.deepEqual(
    standings(people, 'class', 'SS').map((s) => s.driver.id),
    [1, 4, 3],
  );
  assert.deepEqual(classGroups(people), ['SS', 'STR']);
});

test('a class with a PAX class is grouped and timed on PAX', () => {
  const people = [
    driver({
      id: 1,
      className: 'SS',
      paxClass: 'Street',
      bestMs: 50000,
      bestPaxMs: 41000,
      rankClass: 1,
    }),
    driver({
      id: 2,
      className: 'STR',
      paxClass: 'Street',
      bestMs: 49000,
      bestPaxMs: 41500,
      rankClass: 2,
    }),
  ];
  assert.deepEqual(classGroups(people), ['Street']);
  assert.deepEqual(
    standings(people, 'class', 'Street').map((s) => s.timeMs),
    [41000, 41500],
  );
});

test('ticker, queue, a driver’s runs and search', () => {
  /** @type {any[]} */
  const runs = [
    { id: 1, participantId: 1, runNumber: 1, driverRunNumber: 1, status: 'F', finishedAt: 100 },
    { id: 2, participantId: 2, runNumber: 2, driverRunNumber: 1, status: 'F', finishedAt: 200 },
    { id: 4, participantId: 1, runNumber: 4, driverRunNumber: 2, status: 'Q', finishedAt: null },
    { id: 3, participantId: 2, runNumber: 3, driverRunNumber: 2, status: 'Q', finishedAt: null },
  ];
  assert.deepEqual(
    recentRuns(runs, 16).map((r) => r.id),
    [2, 1],
  );
  assert.deepEqual(
    queue(runs).map((r) => r.id),
    [3, 4],
  );
  assert.deepEqual(
    runsOf(runs, 1).map((r) => r.id),
    [1],
  );
  const people = [
    driver({ id: 1, carNumber: '42' }),
    driver({ id: 2, firstName: 'Bo', carNumber: '142' }),
  ];
  assert.deepEqual(
    searchDrivers(people, '42').map((p) => p.id),
    [1],
  );
  assert.deepEqual(
    searchDrivers(people, 'bo').map((p) => p.id),
    [2],
  );
  assert.deepEqual(searchDrivers(people, '  '), []);
});

test('clubToday uses the club’s time zone and falls back to the device’s', async () => {
  const { clubToday } = await import('../../src/domain/clubDay.js');
  const now = new Date('2027-04-11T05:00:00Z');
  assert.equal(clubToday('America/Los_Angeles', now), '2027-04-10');
  assert.equal(clubToday('Europe/London', now), '2027-04-11');
  assert.match(clubToday('Mars/Base', now), /^\d{4}-\d{2}-\d{2}$/);
});
