// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatMs, ordinal, resultText, runMessage, runState } from '../../src/push/message.js';

test('times read as seconds with three decimals', () => {
  for (const [ms, text] of [
    [48512, '48.512'],
    [50005, '50.005'],
    [0, '0.000'],
    [61000, '61.000'],
  ]) {
    assert.equal(formatMs(/** @type {number} */ (ms)), text);
  }
});

test('places read as 1st, 2nd, 3rd, 11th, 22nd', () => {
  assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 101, 111].map(ordinal), [
    '1st',
    '2nd',
    '3rd',
    '4th',
    '11th',
    '12th',
    '13th',
    '21st',
    '22nd',
    '23rd',
    '101st',
    '111th',
  ]);
});

test('a run’s result with cones and penalties', () => {
  assert.equal(resultText({ rawMs: 48512, cones: 0, totalMs: 48512, penalty: '' }), '48.512');
  assert.equal(
    resultText({ rawMs: 48512, cones: 1, totalMs: 50512, penalty: '' }),
    '48.512 +1 = 50.512',
  );
  assert.equal(resultText({ rawMs: 48512, penalty: 'dnf' }), '48.512 DNF');
  assert.equal(resultText({ rawMs: 48512, penalty: 'off' }), '48.512 off course');
  assert.equal(resultText({ rawMs: 0, penalty: 'rerun' }), 'rerun');
});

test('the state changes with time, cones or penalty only', () => {
  const run = { rawMs: 48512, cones: 1, penalty: '', rankOverall: 3 };
  assert.equal(runState(run), runState({ ...run, rankOverall: 9 }));
  assert.notEqual(runState(run), runState({ ...run, cones: 2 }));
  assert.notEqual(runState(run), runState({ ...run, penalty: 'dnf' }));
  assert.notEqual(runState(run), runState({ ...run, rawMs: 48513 }));
});

test('the notification names the car, the run, the result and the class place', () => {
  const participant = {
    firstName: 'Ann',
    lastName: 'Driver',
    carNumber: '42',
    className: 'STR',
    rankClass: 3,
  };
  const run = { driverRunNumber: 3, runNumber: 17, rawMs: 48512, cones: 1, totalMs: 50512 };
  const url = 'https://nwr.axti.me/e/2027-04-11-opener';
  assert.deepEqual(runMessage({ participant, run, tag: 'run-1-7', update: false, url }), {
    title: '#42 STR · Ann Driver',
    body: 'Run 3: 48.512 +1 = 50.512 · 3rd in STR',
    url,
    tag: 'run-1-7',
  });
  assert.equal(
    runMessage({
      participant,
      run: { ...run, cones: 2, totalMs: 52512 },
      tag: 't',
      update: true,
      url,
    }).body,
    'Update: run 3 now 48.512 +2 = 52.512 · 3rd in STR',
  );
  assert.equal(
    runMessage({ participant, run: { ...run, penalty: 'rerun' }, tag: 't', update: false, url })
      .body,
    'Run 3: rerun',
  );
  assert.equal(
    runMessage({ participant: { ...participant, rankClass: 0 }, run, tag: 't', update: false, url })
      .body,
    'Run 3: 48.512 +1 = 50.512',
  );
});

test('on day 2 or later of a multi-day event, the combined class place comes too (L22)', () => {
  const participant = { carNumber: '42', className: 'STR', rankClass: 3, rankCombinedClass: 2 };
  const run = { driverRunNumber: 1, rawMs: 48512 };
  const message = (/** @type {Record<string, unknown>} */ p) =>
    runMessage({ participant: p, run, tag: 't', update: false, url: 'u' }).body;
  assert.equal(message(participant), 'Run 1: 48.512 · 3rd in STR, 2nd combined');
  assert.equal(message({ ...participant, rankClass: 0 }), 'Run 1: 48.512 · 2nd combined');
  assert.equal(message({ ...participant, rankCombinedClass: 0 }), 'Run 1: 48.512 · 3rd in STR');
});
