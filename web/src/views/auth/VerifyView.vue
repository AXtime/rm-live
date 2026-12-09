<!-- SPDX-License-Identifier: GPL-3.0-only -->
<!-- Where the link in the verification email lands. -->
<script setup>
import { onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { verifyEmail } from '../../api/auth.js';
import { useAuthStore } from '../../stores/auth.js';

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
/** @type {import('vue').Ref<'working' | 'done' | 'failed'>} */
const state = ref('working');
const message = ref('');

onMounted(async () => {
  const token = typeof route.query.token === 'string' ? route.query.token : '';
  // Take the token out of the address bar and history.
  router.replace({ query: {} });
  try {
    auth.set(await verifyEmail(token));
    state.value = 'done';
  } catch (err) {
    message.value = err instanceof Error ? err.message : String(err);
    state.value = 'failed';
  }
});
</script>

<template>
  <section class="stack auth-card card" data-testid="verify">
    <template v-if="state === 'working'">
      <h1>Confirming your email…</h1>
    </template>
    <template v-else-if="state === 'done'">
      <h1>Email confirmed</h1>
      <p>Thanks, {{ auth.user?.name }}. You're logged in.</p>
      <p><RouterLink class="btn btn-primary" to="/account">Go to your account</RouterLink></p>
    </template>
    <template v-else>
      <h1>That link didn't work</h1>
      <p class="alert" role="alert">{{ message }}</p>
      <p><RouterLink to="/login">Log in</RouterLink> to get a new link.</p>
    </template>
  </section>
</template>
