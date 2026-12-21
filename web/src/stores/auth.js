// SPDX-License-Identifier: AGPL-3.0-only
import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import * as authApi from '../api/auth.js';

/** Who is logged in on this site (sessions belong to one host: the platform or one club). */
export const useAuthStore = defineStore('auth', () => {
  /** @type {import('vue').Ref<import('../api/auth.js').Me>} */
  const me = ref({ user: null });
  /** @type {Promise<void> | null} */
  let loading = null;
  /** Bumped by every change of who is logged in, so a slower lookup can't undo a newer one. */
  let generation = 0;

  const user = computed(() => me.value.user);
  const loggedIn = computed(() => me.value.user !== null);

  /** Load the session once; a failed load is retried on the next call. */
  function ensureLoaded() {
    const started = generation;
    loading ??= authApi.fetchMe().then(
      (current) => {
        if (generation === started) me.value = current;
      },
      () => {
        if (generation === started) me.value = { user: null };
        loading = null;
      },
    );
    return loading;
  }

  /** @param {import('../api/auth.js').Me} next */
  function set(next) {
    generation++;
    me.value = next;
  }

  /**
   * @param {{ email: string, password: string }} credentials
   * @param {string} [humanToken] A Turnstile answer, when the site uses one.
   */
  async function login(credentials, humanToken) {
    set(await authApi.login(credentials, humanToken));
  }

  async function logout() {
    await authApi.logout();
    set({ user: null });
  }

  /** The server said this session is gone. */
  function sessionEnded() {
    set({ user: null });
  }

  /** Read the session again (after a change the server made, such as a verified email). */
  async function refresh() {
    set(await authApi.fetchMe());
  }

  return { me, user, loggedIn, ensureLoaded, set, login, logout, sessionEnded, refresh };
});
