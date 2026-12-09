// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyUpdate, fromSnapshot } from '../../src/domain/liveEvent.js';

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
