<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- /results: posted results reports (PB-07). On the platform, the latest from every club; on a
     club's address, that club's. -->
<script setup>
import { onMounted, ref } from 'vue';
import { recentResults } from '../../api/live.js';
import { listReports } from '../../api/reports.js';
import PageHeader from '../../components/PageHeader.vue';
import { useSiteStore } from '../../stores/site.js';

const site = useSiteStore();
const isClub = site.kind === 'club';
/** @type {import('vue').Ref<(import('../../api/reports.js').ReportSummary & { club?: { name: string }, url?: string })[]>} */
const reports = ref([]);
const status = ref('loading');

onMounted(async () => {
  try {
    reports.value = (isClub ? await listReports(100) : await recentResults()).reports;
    status.value = 'ready';
  } catch {
    status.value = 'error';
  }
});

/** @param {number} ms */
const when = (ms) => new Date(ms).toLocaleDateString();
</script>

<template>
  <section class="readable stack" data-testid="results-list">
    <PageHeader
      title="Posted results"
      :description="isClub ? `Results sheets ${site.club?.name ?? 'the club'} posted from AXti.me RM` : 'The latest results sheets clubs posted'"
    />
    <p v-if="status === 'loading'" class="muted">Loading…</p>
    <p v-else-if="status === 'error'" class="alert" role="alert">The results can't be loaded right now.</p>
    <p v-else-if="!reports.length" class="muted">No results have been posted yet.</p>
    <table v-else class="results">
      <thead>
        <tr>
          <th scope="col">Event</th>
          <th v-if="!isClub" scope="col">Club</th>
          <th scope="col">Date</th>
          <th scope="col">Posted</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="r in reports" :key="r.id">
          <td>
            <RouterLink v-if="isClub" :to="`/results/${r.id}`">{{ r.name || `${r.season} #${r.eventNumber}` }}</RouterLink>
            <a v-else :href="r.url">{{ r.name || `${r.season} #${r.eventNumber}` }}</a>
          </td>
          <td v-if="!isClub">{{ r.club?.name }}</td>
          <td>{{ r.eventDate }}</td>
          <td>{{ when(r.postedAt) }}</td>
        </tr>
      </tbody>
    </table>
  </section>
</template>

<style scoped>
.results {
  width: 100%;
  border-collapse: collapse;
}
.results th,
.results td {
  padding: var(--space-2);
  border-bottom: var(--border-width) solid var(--color-border-subtle);
  text-align: start;
}
</style>
