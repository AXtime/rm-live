// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyUpdate, createLiveSync, fromSnapshot } from '../../src/domain/liveEvent.js';

const snapshot = () =>
  fromSnapshot({
    event: { name: 'Opener' },
    seq: 4,
    participants: [{ id: 1, bestMs: 50000 }],
    runs: [{ id: 9, participantId: 1 }],
    stats: null,
  });

/** @param {Partial<Parameters<typeof applyUpdate>[1]>} u */
const update = (u) => ({ seq: 5, full: false, removed: false, event: null, rows: [], ...u });

test('updates apply in order; rows are replaced or removed', () => {
  const state = snapshot();
  const result = applyUpdate(
    state,
    update({
      event: { name: 'Season Opener' },
      rows: [
        { kind: 'participant', id: 1, data: { bestMs: 48000 } },
        { kind: 'run', id: 9, data: null },
        { kind: 'stats', id: 0, data: { ttod: { participantId: 1, ms: 48000 } } },
      ],
    }),
  );
  assert.equal(result, 'applied');
  assert.equal(state.seq, 5);
  assert.equal(state.event.name, 'Season Opener');
  assert.deepEqual(state.participants.get(1), { id: 1, bestMs: 48000 });
  assert.equal(state.runs.size, 0);
  assert.equal(state.stats?.ttod.ms, 48000);
});

test('old updates are ignored; a gap, a whole send or a removal needs the page to act', () => {
  const state = snapshot();
  assert.equal(applyUpdate(state, update({ seq: 4 })), 'old');
  assert.equal(applyUpdate(state, update({ seq: 6 })), 'reload');
  assert.equal(applyUpdate(state, update({ full: true })), 'reload');
  assert.equal(applyUpdate(state, update({ removed: true })), 'removed');
  assert.equal(state.seq, 4, 'nothing applied');
});

test('updates that arrive while loading wait and go on top of the snapshot', () => {
  const sync = createLiveSync();
  assert.equal(
    sync.update(update({ seq: 6, rows: [{ kind: 'run', id: 9, data: null }] }), true),
    'waiting',
  );
  assert.equal(sync.update(update({ seq: 5, event: { name: 'Renamed' } }), true), 'waiting');
  assert.equal(
    sync.snapshot({
      event: { name: 'Opener' },
      seq: 4,
      participants: [],
      runs: [{ id: 9 }],
      stats: null,
    }),
    'ready',
  );
  assert.equal(sync.state?.seq, 6);
  assert.equal(sync.state?.event.name, 'Renamed');
  assert.equal(sync.state?.runs.size, 0);
  assert.equal(sync.update(update({ seq: 7 }), false), 'applied');
});

test('a snapshot older than a join or update seen is loaded again', () => {
  const sync = createLiveSync();
  sync.joined(9, true);
  assert.equal(
    sync.snapshot({ event: {}, seq: 8, participants: [], runs: [], stats: null }),
    'reload',
  );
  assert.equal(
    sync.snapshot({ event: {}, seq: 9, participants: [], runs: [], stats: null }),
    'ready',
  );
  assert.equal(sync.joined(9, false), 'ok');
  assert.equal(sync.joined(10, false), 'reload', 'an update was missed while away');
});

test('a removal is final, even for a snapshot already on its way', () => {
  const sync = createLiveSync();
  assert.equal(sync.update(update({ seq: 5, removed: true }), true), 'gone');
  assert.equal(
    sync.snapshot({ event: {}, seq: 4, participants: [], runs: [], stats: null }),
    'gone',
  );
  assert.equal(sync.gone, true);
});
