<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- The club's events and posted results from the old live.axti.me (L11): hidden until an Admin
     chooses to show them. -->
<script setup>
import { onMounted, ref } from 'vue';
import { fetchOldResults, setOldResultsShown } from '../api/clubAdmin.js';
import { useForm } from '../composables/useForm.js';

/** @type {import('vue').Ref<import('../api/clubAdmin.js').OldResults | null>} */
const old = ref(null);
const page = useForm();
const act = useForm();
/** The events list's Share buttons follow whether old events are public (L38). */
const emit = defineEmits(['changed']);

onMounted(async () => {
  const result = await page.run(fetchOldResults);
  if (result) old.value = result;
});

async function toggle() {
  if (!old.value) return;
  const result = await act.run(() => setOldResultsShown(!old.value?.shown));
  if (result) {
    old.value = result;
    emit('changed');
  }
}
</script>

<template>
  <section
    v-if="old && (old.events > 0 || old.reports > 0)"
    class="card stack"
    aria-labelledby="old-results-h"
    data-testid="old-results"
  >
    <h2 id="old-results-h">Results from the old site</h2>
    <p>
      Your club had {{ old.events }} {{ old.events === 1 ? 'event' : 'events' }} and
      {{ old.reports }} posted {{ old.reports === 1 ? 'results sheet' : 'results sheets' }} on the
      old live.axti.me.
      <template v-if="old.shown">They are on your club's pages, and old links to them work.</template>
      <template v-else>Nobody can see them until you choose to show them.</template>
    </p>
    <p v-if="act.error.value || page.error.value" class="alert" role="alert">
      {{ act.error.value || page.error.value }}
    </p>
    <p>
      <button class="btn" :class="{ 'btn-primary': !old.shown }" type="button" :disabled="act.busy.value" @click="toggle">
        {{ old.shown ? 'Hide them' : 'Show them' }}
      </button>
    </p>
  </section>
</template>
