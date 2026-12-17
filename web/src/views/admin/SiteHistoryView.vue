<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- The whole history (L9): every club's changes and the site admin's, newest first. A deleted
     account's entries show "deleted account" as who did it (L24). -->
<script setup>
import { onMounted, ref } from 'vue';
import { fetchSiteAudit } from '../../api/siteAdmin.js';
import { useForm } from '../../composables/useForm.js';

/** @type {import('vue').Ref<import('../../api/siteAdmin.js').SiteAuditEntry[]>} */
const entries = ref([]);
const more = ref(false);
const page = useForm();

/** @param {number} [before] */
async function load(before) {
  const result = await page.run(() => fetchSiteAudit(before));
  if (!result) return;
  entries.value = before ? [...entries.value, ...result.entries] : result.entries;
  more.value = result.entries.length === 100;
}
onMounted(() => load());

/** @param {Record<string, any>} d */
function detail(d) {
  return Object.entries(d)
    .filter(([k, v]) => k !== 'actor' && v !== null && v !== '' && typeof v !== 'object')
    .map(([k, v]) => `${k}: ${v}`)
    .join(' · ');
}
</script>

<template>
  <section class="stack" aria-labelledby="site-history-h" data-testid="site-history">
    <h2 id="site-history-h">History</h2>
    <p v-if="page.error.value" class="alert" role="alert">{{ page.error.value }}</p>
    <ul class="rows">
      <li v-for="e in entries" :key="e.id">
        <span class="muted">{{ new Date(e.createdAt).toLocaleString() }} ·</span>
        <strong>{{ e.action }}</strong>
        <template v-if="e.clubSlug"> · {{ e.clubSlug }}</template>
        · {{ e.userName ?? 'RM or the system' }}<template v-if="e.ip"> · {{ e.ip }}</template>
        <br />
        <span class="muted">{{ detail(e.detail) }}</span>
      </li>
    </ul>
    <button v-if="more" class="btn" type="button" :disabled="page.busy.value" @click="load(entries.at(-1)?.id)">Older</button>
  </section>
</template>
