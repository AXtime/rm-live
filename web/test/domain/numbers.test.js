// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { numberTiles } from '../../src/domain/numbers.js';

const base = {
  entries: 120,
  drivers: 118,
  firstTimers: 9,
  runs: 1480,
  cones: 212,
  dnfs: 31,
  reruns: 4,
  runsPerHour: 142,
  heats: [],
  classes: [],
};

test('every tile on a busy day, in order, with thousands separated', () => {
  assert.deepEqual(numberTiles(base), [
    { key: 'entries', label: 'Entries', value: '120' },
    { key: 'drivers', label: 'Drivers', value: '118' },
    { key: 'firstTimers', label: 'First-timers', value: '9' },
    { key: 'runs', label: 'Runs', value: '1,480' },
    { key: 'cones', label: 'Cones', value: '212' },
    { key: 'dnfs', label: 'DNFs', value: '31' },
    { key: 'reruns', label: 'Reruns', value: '4' },
    { key: 'runsPerHour', label: 'Runs per hour', value: '142' },
  ]);
});

test('a quiet day leaves out drivers when equal to entries and the zero counts, cones stay', () => {
  const tiles = numberTiles({
    ...base,
    drivers: 120,
    firstTimers: 0,
    dnfs: 0,
    reruns: 0,
    runsPerHour: 0,
    cones: 0,
  });
  assert.deepEqual(
    tiles.map((t) => t.key),
    ['entries', 'runs', 'cones'],
  );
});
