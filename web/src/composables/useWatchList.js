// SPDX-License-Identifier: AGPL-3.0-only
import { ref, watch } from 'vue';

/**
 * Drivers a viewer follows at one event (LV-12), kept on this device. Driver ids belong to one
 * event, so each event has its own list.
 * @param {string} key For example the club's slug and the event's address.
 */
export function useWatchList(key) {
  const storageKey = `rml_watch:${key}`;
  /** @type {import('vue').Ref<Set<number>>} */
  const ids = ref(new Set(read()));

  function read() {
    try {
      const value = JSON.parse(localStorage.getItem(storageKey) ?? '[]');
      return Array.isArray(value) ? value.filter((v) => Number.isInteger(v)) : [];
    } catch {
      return [];
    }
  }

  watch(
    ids,
    (value) => {
      try {
        localStorage.setItem(storageKey, JSON.stringify([...value]));
      } catch {
        // Storage full or blocked: the list lasts for this visit only.
      }
    },
    { deep: true },
  );

  /** @param {number} id */
  function toggle(id) {
    const next = new Set(ids.value);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    ids.value = next;
  }

  return { ids, toggle };
}
