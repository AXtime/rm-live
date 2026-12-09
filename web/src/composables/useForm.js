// SPDX-License-Identifier: AGPL-3.0-only
import { ref } from 'vue';
import { ApiError } from '../api/client.js';

/**
 * Submit state for a form: busy flag, the page error and per-field errors from a 400.
 * `run(action)` clears them, runs the action and fills them from an `ApiError`.
 */
export function useForm() {
  const busy = ref(false);
  const error = ref('');
  /** @type {import('vue').Ref<Record<string, string>>} */
  const fields = ref({});

  /**
   * @template T
   * @param {() => Promise<T>} action
   * @returns {Promise<T | undefined>} undefined when the action failed.
   */
  async function run(action) {
    busy.value = true;
    error.value = '';
    fields.value = {};
    try {
      return await action();
    } catch (err) {
      if (err instanceof ApiError && err.fields) fields.value = err.fields;
      else error.value = err instanceof Error ? err.message : String(err);
      return undefined;
    } finally {
      busy.value = false;
    }
  }

  return { busy, error, fields, run };
}
