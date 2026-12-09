// SPDX-License-Identifier: AGPL-3.0-only
import { io } from 'socket.io-client';
import { computed, onBeforeUnmount, ref, shallowRef, triggerRef } from 'vue';
import { ApiError } from '../api/client.js';
import { getEvent } from '../api/events.js';
import { applyUpdate, fromSnapshot } from '../domain/liveEvent.js';

/**
 * One event's results, kept live: load it over HTTP, then apply pushed updates in order, and
 * load it again after a gap, a whole send from RM or a reconnect (docs/public-api.md).
 * @param {string} pathId
 */
export function useLiveEvent(pathId) {
  /** @type {import('vue').ShallowRef<import('../domain/liveEvent.js').EventState | null>} */
  const state = shallowRef(null);
  /** @type {import('vue').Ref<'loading' | 'ready' | 'not-found' | 'error'>} */
  const status = ref('loading');
  const connected = ref(false);
  /** When the results last changed, for "Updated 2 minutes ago". */
  const updatedAt = ref(0);
  /** @type {AbortController | null} */
  let loading = null;
  let stopped = false;

  async function load() {
    loading?.abort();
    const controller = new AbortController();
    loading = controller;
    try {
      const snapshot = await getEvent(pathId, { signal: controller.signal });
      if (controller.signal.aborted) return;
      state.value = fromSnapshot(snapshot);
      updatedAt.value = snapshot.event.updatedAt ?? Date.now();
      status.value = 'ready';
    } catch (err) {
      if (controller.signal.aborted) return;
      status.value = err instanceof ApiError && err.status === 404 ? 'not-found' : 'error';
    }
  }

  const socket = io({ path: '/socket.io', transports: ['websocket', 'polling'] });
  function join() {
    socket.emit('join', pathId, (/** @type {{ ok: boolean, seq?: number }} */ reply) => {
      if (!reply?.ok) return;
      // Anything pushed while disconnected was missed: load again unless the page is current.
      // (While the first load is still on its way, its answer is current enough: any update
      // after it arrives in order, and a gap reloads.)
      if (state.value && reply.seq !== state.value.seq) load();
    });
  }
  socket.on('connect', () => {
    connected.value = true;
    join();
  });
  socket.on('disconnect', () => {
    connected.value = false;
  });
  socket.on('update', (/** @type {any} */ update) => {
    if (stopped || update?.pathId !== pathId || !state.value) return;
    const result = applyUpdate(state.value, update);
    if (result === 'applied') {
      updatedAt.value = Date.now();
      triggerRef(state);
    } else if (result === 'reload') {
      load();
    } else if (result === 'removed') {
      status.value = 'not-found';
    }
  });

  load();
  onBeforeUnmount(() => {
    stopped = true;
    loading?.abort();
    socket.close();
  });

  const participants = computed(() => (state.value ? [...state.value.participants.values()] : []));
  const runs = computed(() => (state.value ? [...state.value.runs.values()] : []));
  const event = computed(() => state.value?.event ?? null);
  const stats = computed(() => state.value?.stats ?? null);

  return { status, connected, updatedAt, event, participants, runs, stats, reload: load };
}
