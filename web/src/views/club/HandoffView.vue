<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- Lands a login carried over from live.axti.me: the token is in the URL fragment. -->
<script setup>
import { onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { redeemHandoff } from '../../api/clubs.js';
import { handoffLanding } from '../../domain/myClubsMenu.js';
import { useAuthStore } from '../../stores/auth.js';

const router = useRouter();
const route = useRoute();
const auth = useAuthStore();
const message = ref('');

onMounted(async () => {
  const token = window.location.hash.slice(1);
  // The header's club menu sends people to the club's home; the account page, to its admin page.
  const landing = handoffLanding(route.query.next);
  // Take the token out of the address bar and history before anything else.
  history.replaceState(history.state, '', window.location.pathname);
  try {
    // Let the page's first "who am I" answer arrive first, so it can't overwrite the new login.
    await auth.ensureLoaded();
    auth.set(await redeemHandoff(token));
    router.replace(landing);
  } catch (err) {
    message.value = err instanceof Error ? err.message : String(err);
  }
});
</script>

<template>
  <section class="stack auth-card card">
    <template v-if="message">
      <h1>That link didn't work</h1>
      <p class="alert" role="alert">{{ message }}</p>
      <p><RouterLink to="/login">Log in here</RouterLink> instead.</p>
    </template>
    <h1 v-else>Logging you in…</h1>
  </section>
</template>
