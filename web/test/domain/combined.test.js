// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  combinedClassGroups,
  combinedStandings,
  dayLabel,
  groupDays,
  hasCombined,
  unplacedReason,
} from '../../src/domain/combined.js';

/** @param {Record<string, unknown>} p */
const entry = (p) =>
  /** @type {any} */ ({
    id: 1,
    firstName: 'A',
    lastName: 'Driver',
    carNumber: '1',
    className: 'SS',
    paxClass: '',
    isFun: false,
    ...p,
  });

const ann = entry({
  id: 11,
  firstName: 'Ann',
  carNumber: '7',
  combinedMs: 95000,
  combinedPaxMs: 80000,
  rankCombinedOverall: 1,
  rankCombinedPax: 2,
  rankCombinedClass: 1,
  dayBestMs: [50000, 45000],
  dayBestPaxMs: [42000, 38000],
});
const bob = entry({
  id: 12,
  firstName: 'Bob',
  carNumber: '8',
  combinedMs: 97000,
  combinedPaxMs: 79000,
  rankCombinedOverall: 2,
  diffCombinedOverallMs: 2000,
  diffPrevCombinedOverallMs: 2000,
  rankCombinedPax: 1,
  rankCombinedClass: 2,
  dayBestMs: [51000, 46000],
  dayBestPaxMs: [41000, 38000],
});
const dee = entry({
  id: 13,
  firstName: 'Dee',
  carNumber: '9',
  combinedMs: 47000,
  combinedFlags: 2,
  dayBestMs: [0, 47000],
  dayBestPaxMs: [0, 39000],
});
const cat = entry({
  id: 3,
  firstName: 'Cat',
  carNumber: '3',
  className: 'STR',
  dayNumber: 1,
  pathId: 'sat',
  dayBestMs: [49000, 0],
  dayBestPaxMs: [40000, 0],
});

test('the combined board: RM’s places, then the unplaced by days driven and partial time', () => {
  const rows = combinedStandings([dee, bob, ann], [cat], 2, 'overall');
  assert.deepEqual(
    rows.map((r) => [r.driver.firstName, r.rank, r.timeMs, r.dayBests]),
    [
      ['Ann', 1, 95000, [50000, 45000]],
      ['Bob', 2, 97000, [51000, 46000]],
      // Both drove one day: the faster partial first.
      ['Dee', 0, 47000, [0, 47000]],
      ['Cat', 0, 0, [49000, 0]],
    ],
  );
  assert.equal(rows[1].gapMs, 2000);
  assert.equal(rows[3].pathId, 'sat');
  assert.equal(rows[3].key, 'd1-3');
  assert.equal(rows[0].key, 'd2-11');
});

test('a driver of the day before who registers later today is no longer listed as gone', () => {
  const catBack = entry({ id: 15, firstName: 'Cat', className: 'STR', previousDayId: 3 });
  const rows = combinedStandings([ann, catBack], [cat], 2, 'overall');
  assert.deepEqual(
    rows.map((r) => r.key),
    ['d2-11', 'd2-15'],
  );
});

test('PAX uses the PAX places and day bests, and leaves FUN drivers out', () => {
  const fun = entry({ id: 14, isFun: true, rankCombinedOverall: 3 });
  const rows = combinedStandings([ann, bob, fun], [], 2, 'pax');
  assert.deepEqual(
    rows.map((r) => [r.driver.firstName, r.rank, r.timeMs, r.dayBests]),
    [
      ['Bob', 1, 79000, [41000, 38000]],
      ['Ann', 2, 80000, [42000, 38000]],
    ],
  );
});

test('class: one class group, on PAX time when the group has a PAX class', () => {
  const str = combinedStandings([ann, bob, dee], [cat], 2, 'class', 'STR');
  assert.deepEqual(
    str.map((r) => r.driver.firstName),
    ['Cat'],
  );
  const pax = combinedStandings(
    [
      { ...ann, paxClass: 'P' },
      { ...bob, paxClass: 'P' },
    ],
    [],
    2,
    'class',
    'P',
  );
  assert.deepEqual(
    pax.map((r) => [r.driver.firstName, r.rank, r.timeMs]),
    [
      ['Ann', 1, 80000],
      ['Bob', 2, 79000],
    ],
  );
  assert.deepEqual(combinedClassGroups([ann, dee], [cat]), ['SS', 'STR']);
});

test('why a line has no combined place', () => {
  const rows = combinedStandings([ann, dee], [cat], 2, 'overall');
  const reason = (/** @type {string} */ name) =>
    unplacedReason(/** @type {any} */ (rows.find((r) => r.driver.firstName === name)), 'overall');
  assert.equal(reason('Ann'), '');
  assert.equal(reason('Dee'), 'No time on day 1');
  assert.equal(reason('Cat'), 'Day 1 only');
  const moved = combinedStandings(
    [{ ...ann, rankCombinedClass: 0, combinedFlags: 1 }],
    [],
    2,
    'class',
    'SS',
  );
  assert.equal(unplacedReason(moved[0], 'class'), 'Changed class');
  const none = combinedStandings([entry({ id: 20 })], [], 2, 'overall');
  assert.equal(unplacedReason(none[0], 'overall'), 'No time yet');
  const threeDays = combinedStandings(
    [],
    [{ ...cat, dayNumber: 2, dayBestMs: [1, 2] }],
    3,
    'overall',
  );
  assert.equal(unplacedReason(threeDays[0], 'overall'), 'Days 1–2 only');
});

test('days of one event share a row on the club home, newest day leading', () => {
  const days = [
    { liveId: null, date: '2027-04-11', name: 'Sat', dayNumber: 1, pathId: 'sat' },
    { date: '2027-04-12', name: 'Sun', dayNumber: 2, pathId: 'sun' },
  ];
  const md = (/** @type {number} */ n) =>
    /** @type {any} */ ({ name: 'Weekend', dayNumber: n, dayCount: 2, days });
  const rows = groupDays([
    { pathId: 'later', multiDay: null },
    { pathId: 'sun', multiDay: md(2) },
    { pathId: 'sat', multiDay: md(1) },
    { pathId: 'earlier' },
  ]);
  assert.deepEqual(
    rows.map((r) => [r.event.pathId, r.days.map((d) => d.pathId)]),
    [
      ['later', ['later']],
      ['sun', ['sat', 'sun']],
      ['earlier', ['earlier']],
    ],
  );
  assert.equal(dayLabel(md(2)), 'Day 2 of 2');
  assert.equal(hasCombined(md(2)), true);
  assert.equal(hasCombined(md(1)), false);
  assert.equal(hasCombined(null), false);
});

test('two events that share a name and first date stay apart when their first days differ', () => {
  const md = (/** @type {string} */ first) =>
    /** @type {any} */ ({
      name: 'Weekend',
      dayNumber: 2,
      dayCount: 2,
      days: [
        { dayNumber: 1, date: '2027-04-11', name: 'Sat', pathId: first },
        { dayNumber: 2, date: '2027-04-12', name: 'Sun', pathId: null },
      ],
    });
  const rows = groupDays([
    { pathId: 'a2', multiDay: md('a1') },
    { pathId: 'b2', multiDay: md('b1') },
  ]);
  assert.equal(rows.length, 2);
});
