// SPDX-License-Identifier: AGPL-3.0-only
import { io } from 'socket.io-client';
import { computed, onBeforeUnmount, ref, shallowRef, triggerRef } from 'vue';
import { ApiError } from '../api/client.js';
import { getEvent } from '../api/events.js';
import { createLiveSync } from '../domain/liveEvent.js';

/**
 * One event's results, kept live: load it over HTTP, join its updates, and follow
 * `createLiveSync`'s answers (docs/public-api.md).
 * @param {string} pathId
 */
export function useLiveEvent(pathId) {
  const sync = createLiveSync();
  /** @type {import('vue').ShallowRef<import('../domain/liveEvent.js').EventState | null>} */
  const state = shallowRef(null);
  /** @type {import('vue').Ref<'loading' | 'ready' | 'not-found' | 'error'>} */
  const status = ref('loading');
  const connected = ref(false);
  /** When the results last changed, for "Updated 2 minutes ago". */
  const updatedAt = ref(0);
  /** Goes up when the event's photos may have changed (L19): a page showing them loads again. */
  const photosVersion = ref(0);
  /** Day 2 or later of a multi-day event (L22): earlier days' drivers who didn't come back. */
  /** @type {import('vue').ShallowRef<import('../domain/combined.js').NotBack[]>} */
  const notBack = shallowRef([]);
  /** @type {AbortController | null} */
  let loading = null;
  let stopped = false;

  function gone() {
    sync.remove();
    loading?.abort();
    loading = null;
    status.value = 'not-found';
  }

  async function load() {
    if (stopped || sync.gone) return;
    loading?.abort();
    const controller = new AbortController();
    loading = controller;
    try {
      const snapshot = await getEvent(pathId, { signal: controller.signal });
      if (controller.signal.aborted) return;
      loading = null;
      const result = sync.snapshot(snapshot);
      if (result === 'gone') return gone();
      if (result === 'reload') return load();
      state.value = sync.state;
      notBack.value = snapshot.notBack ?? [];
      triggerRef(state);
      updatedAt.value = snapshot.event.updatedAt ?? Date.now();
      status.value = 'ready';
      photosVersion.value += 1;
    } catch (err) {
      if (controller.signal.aborted) return;
      loading = null;
      if (err instanceof ApiError && err.status === 404) gone();
      else status.value = 'error';
    }
  }

  const socket = io({ path: '/socket.io', transports: ['websocket', 'polling'] });
  socket.on('connect', () => {
    connected.value = true;
    socket.emit(
      'join',
      pathId,
      (/** @type {{ ok: boolean, seq?: number, error?: string }} */ reply) => {
        if (stopped) return;
        if (!reply?.ok) {
          if (reply?.error === 'not_found') gone();
          return;
        }
        // A first load that failed is tried again now the server is reachable.
        if (status.value === 'error' && loading === null) return load();
        // Updates sent while this page wasn't joined are never sent again.
        if (sync.joined(reply.seq ?? 0, loading !== null) === 'reload') load();
      },
    );
  });
  socket.on('disconnect', () => {
    connected.value = false;
  });
  socket.on('update', (/** @type {any} */ update) => {
    if (stopped || update?.pathId !== pathId) return;
    if (update.photos) photosVersion.value += 1;
    const result = sync.update(update, loading !== null);
    if (result === 'applied') {
      // A photos-only update leaves "Updated 2 minutes ago" alone: the results didn't change.
      if (update.rows?.length || update.event || update.removed) updatedAt.value = Date.now();
      triggerRef(state);
    } else if (result === 'reload') {
      load();
    } else if (result === 'gone') {
      gone();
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

  return {
    status,
    connected,
    updatedAt,
    event,
    participants,
    runs,
    stats,
    notBack,
    photosVersion,
    reload: () => {
      status.value = 'loading';
      return load();
    },
  };
}
