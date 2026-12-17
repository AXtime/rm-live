// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseSheet } from '../../src/reports/sheet.js';
import { rm2Sheet, SAMPLE_ENTRIES } from '../helpers/rm2Sheet.js';

// Reading RM 2.3's posted results sheets back into rows (PB-08).

test('a sheet becomes drivers and runs, joined across its three tables', () => {
  const sheet = parseSheet(rm2Sheet({ entries: SAMPLE_ENTRIES }));
  assert.ok(sheet);
  assert.equal(sheet.clubName, 'Test Region');
  assert.equal(sheet.eventName, '2015 Test #1');
  assert.equal(sheet.date, '04/24/2015');
  assert.equal(sheet.conePenaltyMs, 2000, 'from the best run with a cone');
  assert.deepEqual(
    sheet.participants.map((p) => [p.firstName, p.carNumber, p.className, p.paxClass, p.isFun]),
    [
      ['Ada Lovelace', '12', 'STR', 'PRO', false],
      ['Grace Hopper', '7', 'SS', '', false],
      ['Tom & Jerry #2', '99', 'FUN', '', true],
    ],
    'entities decoded, the number after the last " #", the class number left off',
  );
  const [ada, grace, tom] = sheet.participants;
  assert.deepEqual(
    [ada.bestMs, ada.bestPaxMs, ada.rankOverall, ada.rankClass, ada.rankPax],
    [45500, 38948, 1, 1, 1],
  );
  assert.deepEqual(
    [grace.bestMs, grace.diffOverallMs, grace.diffPrevOverallMs, grace.rankClass, grace.diffPaxMs],
    [46123, 623, 623, 1, 992],
    "a float's long tail rounds to whole ms; a trophy place is still the place",
  );
  assert.equal(grace.carModel, '', 'RM printed a missing car as "undefined"');
  assert.deepEqual([tom.rankPax, tom.bestPaxMs, tom.diffOverallMs], [0, 0, 14500]);

  const adaRuns = sheet.runs.filter((r) => r.participantId === ada.id);
  assert.deepEqual(
    adaRuns.map((r) => [
      r.driverRunNumber,
      r.rawMs,
      r.cones,
      r.penalty,
      r.totalMs,
      r.timeOffBestMs,
      r.best,
    ]),
    [
      [1, 47010, 0, '', 47010, 0, false],
      [2, 43500, 1, '', 45500, 1510, true],
      [3, 0, 0, 'dnf', 0, 0, false],
      [4, 44900, 1, 'rerun', 0, 0, false],
    ],
  );
  assert.deepEqual(
    sheet.runs
      .filter((r) => r.participantId === grace.id)
      .map((r) => [r.penalty, r.rawMs, r.totalMs]),
    [
      ['off', 0, 0],
      ['', 46123, 46123],
      ['', -1500, 0],
    ],
    'a negative time (a timer fault) is kept but never counts',
  );
  assert.equal(sheet.runs.length, 8);
  assert.ok(sheet.runs.every((r, i) => r.id === i + 1 && r.status === 'F'));
});

test('a class group named like the class still counts as PAX when it showed the PAX time', () => {
  const entries = [
    { ...SAMPLE_ENTRIES[0], group: 'STR' },
    {
      ...SAMPLE_ENTRIES[1],
      inClass: /** @type {[number, string, string]} */ ([2, '+1', '+1']),
      classNumber: undefined,
    },
  ];
  const sheet = parseSheet(rm2Sheet({ entries }));
  assert.deepEqual(
    sheet?.participants.map((p) => p.paxClass),
    ['STR', ''],
  );
});

test('the cone penalty is read from the sheet, and 2 seconds when no best run has cones', () => {
  const oneSecond = [
    { ...SAMPLE_ENTRIES[0], best: '44.500', runs: ['*43.500 +1'] },
    { ...SAMPLE_ENTRIES[1], best: '44.001', runs: ['*43.000 +1'] },
    { ...SAMPLE_ENTRIES[2], best: '50.999', runs: ['*49.000 +1'] },
  ];
  assert.equal(
    parseSheet(rm2Sheet({ entries: oneSecond }))?.conePenaltyMs,
    1000,
    'the most common',
  );
  const none = [{ ...SAMPLE_ENTRIES[1], runs: ['*46.123'] }];
  assert.equal(parseSheet(rm2Sheet({ entries: none }))?.conePenaltyMs, 2000);
});

test('a broken row with many runs is refused quickly', () => {
  const runs = Array.from({ length: 60 }, () => '45.100');
  const html = rm2Sheet({ entries: [{ ...SAMPLE_ENTRIES[1], runs }] }).replaceAll(
    '<div style="clear:left"></div>',
    '',
  );
  const start = performance.now();
  assert.equal(parseSheet(html), null);
  assert.ok(performance.now() - start < 500, 'no runaway backtracking');
});

test('an empty event reads as no drivers', () => {
  assert.deepEqual(parseSheet(rm2Sheet({ entries: [] }))?.participants, []);
});

test('anything off the template is not read', () => {
  const good = rm2Sheet({ entries: SAMPLE_ENTRIES });
  const broken = {
    'not a sheet': '<h1>Results</h1>',
    'a table missing': good.replace(/<table id="result-pax"[\s\S]*?<\/table>/, ''),
    'an unknown cell': good.replace('<td>+0.623</td>', '<td>soon</td>'),
    'an unknown run': good
      .replace('<div class="time">OFF</div>', '<div class="time">??</div>')
      .replace('<span class="pen">OFF</span>', '<b>OFF</b>'),
    'a row outside a class': good.replace('<tr class="divider"><td colspan="7">PRO</td></tr>', ''),
    'a driver with no number': good.replaceAll('Ada Lovelace #12', 'Ada Lovelace'),
    'two drivers alike': rm2Sheet({ entries: [SAMPLE_ENTRIES[2], SAMPLE_ENTRIES[2]] }),
  };
  for (const [what, html] of Object.entries(broken)) {
    assert.notEqual(html, good, what);
    assert.equal(parseSheet(html), null, what);
  }
});
