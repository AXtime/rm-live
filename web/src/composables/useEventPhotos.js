// SPDX-License-Identifier: AGPL-3.0-only
import { onBeforeUnmount, ref, watch } from 'vue';
import { getEventPhotos } from '../api/events.js';

/** How long after a change the list is loaded again, so a burst of photos is one request. */
const RELOAD_DELAY_MS = 1500;
/** After a failed load, try again after this long, doubling up to the most. */
const RETRY_MS = 5000;
const RETRY_MAX_MS = 60_000;

/**
 * An event's photos (L19), loaded again whenever `version` goes up (the live updates say the
 * photos changed). A failed load keeps what was shown and is tried again.
 * @param {string} pathId
 * @param {import('vue').Ref<number>} version
 */
export function useEventPhotos(pathId, version) {
  /** @type {import('vue').Ref<import('../api/events.js').EventPhoto[]>} */
  const items = ref([]);
  /** @type {AbortController | null} */
  let loading = null;
  /** @type {ReturnType<typeof setTimeout> | null} */
  let timer = null;
  let first = true;
  let retryMs = RETRY_MS;

  /** @param {number} ms */
  function loadIn(ms) {
    if (timer) clearTimeout(timer);
    timer = setTimeout(load, ms);
  }

  async function load() {
    timer = null;
    loading?.abort();
    const controller = new AbortController();
    loading = controller;
    try {
      const { items: list } = await getEventPhotos(pathId, { signal: controller.signal });
      if (!controller.signal.aborted) items.value = list;
      retryMs = RETRY_MS;
    } catch {
      // Photos are extra: the results page works without them. Try again, unless a newer
      // load or the page closing stopped this one.
      if (!controller.signal.aborted && !timer) {
        loadIn(retryMs);
        retryMs = Math.min(retryMs * 2, RETRY_MAX_MS);
      }
    } finally {
      if (loading === controller) loading = null;
    }
  }

  watch(
    version,
    (v) => {
      if (!v) return;
      if (first) {
        first = false;
        load();
        return;
      }
      loadIn(RELOAD_DELAY_MS);
    },
    { immediate: true },
  );
  onBeforeUnmount(() => {
    if (timer) clearTimeout(timer);
    loading?.abort();
  });
  return { items };
}
