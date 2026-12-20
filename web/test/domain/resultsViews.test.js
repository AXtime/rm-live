// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  boardGroups,
  finishNote,
  followCards,
  gapNote,
  latestFinishes,
  runSlots,
  runsByDriver,
  viewOf,
} from '../../src/domain/resultsViews.js';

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

/** @param {Partial<import('../../src/domain/results.js').Run>} r */
const run = (r) =>
  /** @type {import('../../src/domain/results.js').Run} */ ({
    id: 1,
    participantId: 1,
    runNumber: 1,
    driverRunNumber: 1,
    session: 1,
    status: 'F',
    rawMs: 50000,
    cones: 0,
    penalty: '',
    totalMs: 50000,
    paxMs: 50000,
    coneHits: [],
    finishedAt: null,
    rankOverall: 0,
    rankClass: 0,
    rankPax: 0,
    rankOverallChange: 0,
    rankClassChange: 0,
    rankPaxChange: 0,
    timeOffBestMs: 0,
    timeOffPaxMs: 0,
    ...r,
  });

test('a ?view= value names a view; anything else is the table', () => {
  assert.equal(viewOf('classes'), 'classes');
  assert.equal(viewOf('live'), 'live');
  assert.equal(viewOf('table'), 'table');
  assert.equal(viewOf(undefined), 'table');
  assert.equal(viewOf(['live']), 'table');
  assert.equal(viewOf('nope'), 'table');
});

test('runs by driver are finished runs in driver run order; slots are the most runs', () => {
  const by = runsByDriver([
    run({ id: 3, participantId: 1, runNumber: 5, driverRunNumber: 2 }),
    run({ id: 1, participantId: 1, runNumber: 1, driverRunNumber: 1 }),
    run({ id: 2, participantId: 2, runNumber: 2, driverRunNumber: 1 }),
    run({ id: 4, participantId: 2, runNumber: 6, status: 'Q' }),
  ]);
  assert.deepEqual(
    by.get(1)?.map((r) => r.id),
    [1, 3],
  );
  assert.deepEqual(
    by.get(2)?.map((r) => r.id),
    [2],
  );
  assert.equal(runSlots(by), 2);
  assert.equal(runSlots(new Map()), 1);
  const noReruns = runsByDriver(
    [
      run({ id: 1, runNumber: 1, driverRunNumber: 1 }),
      run({ id: 2, runNumber: 2, driverRunNumber: 1, penalty: 'rerun', totalMs: 0 }),
      run({ id: 3, runNumber: 3, driverRunNumber: 2 }),
    ],
    { skipReruns: true },
  );
  assert.deepEqual(
    noReruns.get(1)?.map((r) => r.id),
    [1, 3],
  );
  assert.equal(runSlots(noReruns), 2);
});

test('the class board puts classes with runs first, each in name order', () => {
  const list = boardGroups(
    [
      driver({ id: 1, className: 'AS', rankClass: 0 }),
      driver({ id: 2, className: 'BS', rankClass: 1, totalRuns: 2 }),
      driver({ id: 3, className: 'BS', rankClass: 0 }),
      // Only a DNF: no place, but the class has results.
      driver({ id: 4, className: 'CS', rankClass: 0, totalRuns: 1 }),
    ],
    ['AS', 'BS', 'CS'],
  );
  assert.deepEqual(
    list.map((g) => [g.group, g.size, g.timed]),
    [
      ['BS', 2, true],
      ['CS', 1, true],
      ['AS', 1, false],
    ],
  );
});

test('the gap note says who to catch and by how much', () => {
  assert.equal(gapNote({ rankClass: 0, diffClassMs: 0, diffPrevClassMs: 0 }), 'No time yet');
  assert.equal(gapNote({ rankClass: 1, diffClassMs: 0, diffPrevClassMs: 0 }), 'Leading the class');
  assert.equal(gapNote({ rankClass: 2, diffClassMs: 500, diffPrevClassMs: 500 }), '+0.500 to P1');
  assert.equal(
    gapNote({ rankClass: 3, diffClassMs: 1000, diffPrevClassMs: 0 }),
    '+0.000 to P2 · +1.000 to the lead',
  );
});

test('follow cards show the class place, best (PAX when the class is), last run', () => {
  const ann = driver({
    id: 1,
    bestMs: 50000,
    bestPaxMs: 41000,
    rankClass: 2,
    diffClassMs: 300,
    diffPrevClassMs: 300,
  });
  const bo = driver({ id: 2, firstName: 'Bo', rankClass: 1 });
  const by = runsByDriver([
    run({ id: 1, participantId: 1, totalMs: 50000 }),
    run({ id: 2, participantId: 1, runNumber: 2, driverRunNumber: 2, totalMs: 51000 }),
  ]);
  const [card] = followCards([ann], [ann, bo], by);
  assert.equal(card.place, 2);
  assert.equal(card.size, 2);
  assert.equal(card.bestMs, 50000);
  assert.equal(card.lastRun?.id, 2);
  assert.equal(card.lastIsBest, false);
  assert.equal(card.gapNote, '+0.300 to P1');

  const paxAnn = { ...ann, paxClass: 'S' };
  const [paxCard] = followCards([paxAnn], [paxAnn], new Map());
  assert.equal(paxCard.bestMs, 41000);
  assert.equal(paxCard.usesPax, true);
  assert.equal(card.usesPax, false);
  assert.equal(paxCard.lastRun, null);
});

test('a finish note says what the run did', () => {
  const ann = driver({ className: 'SS' });
  assert.equal(
    finishNote(run({ penalty: 'dnf', totalMs: 0, rankClass: 3 }), ann, true),
    'DNF · P3 in SS',
  );
  assert.equal(
    finishNote(run({ penalty: 'off', totalMs: 0, rankClass: 0 }), ann, false),
    'Off course',
  );
  assert.equal(
    finishNote(run({ timeOffBestMs: 200, rankClass: 1, rankOverall: 1 }), ann, true),
    'Top time of the day · P1 in SS',
  );
  assert.equal(
    finishNote(run({ rankClass: 1, rankOverall: 1 }), ann, false),
    'Top time of the day · P1 in SS',
  );
  assert.equal(
    finishNote(run({ timeOffBestMs: 200, rankClass: 3, rankOverall: 9 }), ann, true),
    'Now P3 in SS',
  );
  assert.equal(
    finishNote(run({ rankClass: 4, rankOverall: 9 }), ann, false),
    'First time · P4 in SS',
  );
  assert.equal(
    finishNote(run({ rankClass: 2, rankOverall: 9 }), ann, true),
    'No improvement · P2 in SS',
  );
});

test('latest finishes are newest first, with best runs and class moves (up is positive)', () => {
  const ann = driver({ id: 1, bestMs: 49000 });
  const drivers = new Map([[1, ann]]);
  const runs = [
    run({ id: 1, runNumber: 1, driverRunNumber: 1, totalMs: 50000, rankClass: 3, finishedAt: 1 }),
    run({
      id: 2,
      runNumber: 2,
      driverRunNumber: 2,
      totalMs: 49000,
      timeOffBestMs: 1000,
      rankClass: 1,
      rankClassChange: -2,
      rankOverall: 4,
      finishedAt: 2,
    }),
    run({
      id: 3,
      runNumber: 3,
      driverRunNumber: 3,
      penalty: 'dnf',
      totalMs: 0,
      rankClass: 1,
      finishedAt: 3,
    }),
    run({ id: 4, runNumber: 4, status: 'Q' }),
    run({ id: 5, participantId: 9, runNumber: 5, finishedAt: 4 }),
  ];
  const list = latestFinishes(runs, drivers, runsByDriver(runs), 10);
  assert.deepEqual(
    list.map((f) => [f.run.id, f.isBest, f.move, f.note]),
    [
      [3, false, 0, 'DNF · P1 in SS'],
      [2, true, 2, 'Now P1 in SS'],
      [1, true, 0, 'First time · P3 in SS'],
    ],
  );
  // A run of a driver the page doesn't have (yet) is left out.
  assert.deepEqual(
    latestFinishes(runs, drivers, runsByDriver(runs), 2).map((f) => f.run.id),
    [3],
  );
});
