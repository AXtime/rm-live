// SPDX-License-Identifier: AGPL-3.0-only
import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue';
import { getEvent } from '../api/events.js';
import { useLiveEvent } from './useLiveEvent.js';

/**
 * The event the club home leads with. Today's stays live (it joins the event's updates, as the
 * event page does); an earlier one is read once, since its results no longer change.
 * @param {string} pathId
 * @param {boolean} live
 */
export function useFeaturedEvent(pathId, live) {
  if (live) {
    const ev = useLiveEvent(pathId);
    return {
      status: ev.status,
      event: ev.event,
      participants: ev.participants,
      runs: ev.runs,
      stats: ev.stats,
      updatedAt: ev.updatedAt,
    };
  }
  /** @type {import('vue').Ref<'loading' | 'ready' | 'not-found' | 'error'>} */
  const status = ref('loading');
  /** @type {import('vue').ShallowRef<any>} */
  const snapshot = shallowRef(null);
  const controller = new AbortController();
  onMounted(async () => {
    try {
      snapshot.value = await getEvent(pathId, { signal: controller.signal });
      status.value = 'ready';
    } catch {
      if (!controller.signal.aborted) status.value = 'error';
    }
  });
  onBeforeUnmount(() => controller.abort());
  return {
    status,
    event: computed(() => snapshot.value?.event ?? null),
    /** @type {import('vue').ComputedRef<import('../domain/results.js').Participant[]>} */
    participants: computed(() => snapshot.value?.participants ?? []),
    /** @type {import('vue').ComputedRef<import('../domain/results.js').Run[]>} */
    runs: computed(() => snapshot.value?.runs ?? []),
    stats: computed(() => snapshot.value?.stats ?? null),
    updatedAt: computed(() => snapshot.value?.event?.updatedAt ?? 0),
  };
}
