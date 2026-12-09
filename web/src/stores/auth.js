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

  const user = computed(() => me.value.user);
  const loggedIn = computed(() => me.value.user !== null);

  /** Load the session once; a failed load is retried on the next call. */
  function ensureLoaded() {
    loading ??= authApi.fetchMe().then(
      (current) => {
        me.value = current;
      },
      () => {
        me.value = { user: null };
        loading = null;
      },
    );
    return loading;
  }

  /** @param {import('../api/auth.js').Me} next */
  function set(next) {
    me.value = next;
  }

  /** @param {{ email: string, password: string }} credentials */
  async function login(credentials) {
    me.value = await authApi.login(credentials);
  }

  async function logout() {
    await authApi.logout();
    me.value = { user: null };
  }

  /** The server said this session is gone. */
  function sessionEnded() {
    me.value = { user: null };
  }

  return { me, user, loggedIn, ensureLoaded, set, login, logout, sessionEnded };
});
