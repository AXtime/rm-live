// SPDX-License-Identifier: AGPL-3.0-only
import { onBeforeUnmount, ref } from 'vue';

/**
 * Whether a CSS media query matches now, kept up to date as the window changes size.
 * @param {string} query For example '(min-width: 64rem)'.
 * @returns {import('vue').Ref<boolean>}
 */
export function useMediaQuery(query) {
  const list = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia(query) : null;
  const matches = ref(list?.matches ?? false);
  /** @param {MediaQueryListEvent} e */
  const onChange = (e) => {
    matches.value = e.matches;
  };
  list?.addEventListener('change', onChange);
  onBeforeUnmount(() => list?.removeEventListener('change', onChange));
  return matches;
}
