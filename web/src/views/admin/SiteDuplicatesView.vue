<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- Clubs that look like the same club (L25b), by the check registration uses. Each links to
     both club pages; Merge… on the club list folds one into the other. -->
<script setup>
import { ref } from 'vue';
import { fetchClubDuplicates } from '../../api/siteAdmin.js';
import { useForm } from '../../composables/useForm.js';
import { clubState } from '../../domain/siteClubs.js';

/** @type {import('vue').Ref<Awaited<ReturnType<typeof fetchClubDuplicates>>['pairs']>} */
const pairs = ref([]);
const page = useForm();
const looked = ref(false);

// Every pair of clubs is compared, so it runs when asked, not on every visit to the tab.
async function look() {
  const result = await page.run(fetchClubDuplicates);
  if (!result) return;
  pairs.value = result.pairs;
  looked.value = true;
}
</script>

<template>
  <section class="stack" aria-labelledby="dups-h" data-testid="site-duplicates">
    <h2 id="dups-h">Possible duplicates</h2>
    <p v-if="page.error.value" class="alert" role="alert">{{ page.error.value }}</p>
    <div class="form-actions">
      <button class="btn" type="button" :disabled="page.busy.value" @click="look">
        {{ looked ? 'Look again' : 'Look for clubs that look alike' }}
      </button>
    </div>
    <p v-if="looked && !page.error.value && !pairs.length" class="muted">No clubs look alike.</p>
    <ul class="rows">
      <li v-for="p in pairs" :key="`${p.a.slug}-${p.b.slug}`">
        <RouterLink :to="`/admin/clubs/${p.a.slug}`">{{ p.a.name }}</RouterLink>
        <span class="muted"> ({{ p.a.slug }}, {{ clubState(p.a) }})</span>
        and
        <RouterLink :to="`/admin/clubs/${p.b.slug}`">{{ p.b.name }}</RouterLink>
        <span class="muted"> ({{ p.b.slug }}, {{ clubState(p.b) }})</span>
        · {{ p.reason }}<template v-if="p.kind === 'clear'"> (very likely)</template>
      </li>
    </ul>
    <p v-if="pairs.length" class="muted">To fold one into the other, use Merge… on it below.</p>
  </section>
</template>
