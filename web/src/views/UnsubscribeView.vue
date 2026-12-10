<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- The link at the end of the site admin's news (L9, Q-12). The token is in the URL fragment. -->
<script setup>
import { onMounted, ref } from 'vue';
import { unsubscribe } from '../api/siteAdmin.js';

const state = ref(/** @type {'working' | 'done' | 'failed'} */ ('working'));
const message = ref('');

onMounted(async () => {
  const token = window.location.hash.slice(1);
  history.replaceState(history.state, '', window.location.pathname);
  try {
    await unsubscribe(token);
    state.value = 'done';
  } catch (err) {
    message.value = err instanceof Error ? err.message : String(err);
    state.value = 'failed';
  }
});
</script>

<template>
  <section class="stack auth-card card" data-testid="unsubscribe">
    <h1 v-if="state === 'working'">One moment…</h1>
    <template v-else-if="state === 'done'">
      <h1>You won't get these emails again</h1>
      <p>Emails about your clubs, such as changes to people and keys, still come.</p>
    </template>
    <template v-else>
      <h1>That link didn't work</h1>
      <p class="alert" role="alert">{{ message }}</p>
    </template>
  </section>
</template>
