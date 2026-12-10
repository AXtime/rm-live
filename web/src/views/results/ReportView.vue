<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- /results/<id> on a club's address: a posted results sheet, exactly as RM made it (PB-08).
     The HTML is RM's, so it is shown in a sandboxed frame and served under a sandbox policy:
     no scripts, no forms, no access to this site (Q-09, SEC-07). -->
<script setup>
import { computed, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { ApiError } from '../../api/client.js';
import { getReport, reportHtmlUrl } from '../../api/reports.js';
import { useSiteStore } from '../../stores/site.js';

const route = useRoute();
const site = useSiteStore();
const id = computed(() => String(route.params.id));
/** @type {import('vue').Ref<import('../../api/reports.js').ReportSummary | null>} */
const report = ref(null);
const status = ref('loading');

// The router keeps this view when only the id changes, so load on each id.
watch(
  id,
  async (current) => {
    status.value = 'loading';
    report.value = null;
    try {
      const loaded = (await getReport(current)).report;
      if (current !== id.value) return;
      report.value = loaded;
      document.title = `${loaded.name || 'Results'} · ${site.club?.name ?? 'RM Live'}`;
      status.value = 'ready';
    } catch (err) {
      if (current !== id.value) return;
      status.value = err instanceof ApiError && err.status === 404 ? 'not-found' : 'error';
    }
  },
  { immediate: true },
);
</script>

<template>
  <section class="report stack" data-testid="report">
    <p v-if="status === 'loading'" class="muted">Loading…</p>
    <template v-else-if="status === 'not-found'">
      <h1>No such results</h1>
      <p><RouterLink to="/results">See the club's posted results</RouterLink></p>
    </template>
    <p v-else-if="status === 'error'" class="alert" role="alert">The results can't be loaded right now.</p>
    <template v-else-if="report">
      <header class="report-header">
        <h1>{{ report.name || `${report.season} #${report.eventNumber}` }}</h1>
        <a class="btn" :href="reportHtmlUrl(id)" target="_blank" rel="noopener">Open on its own</a>
      </header>
      <iframe
        class="report-frame card"
        :src="reportHtmlUrl(id)"
        sandbox=""
        referrerpolicy="no-referrer"
        :title="`Results: ${report.name}`"
      />
    </template>
  </section>
</template>

<style scoped>
.report-header {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
  justify-content: space-between;
  align-items: center;
}
.report-frame {
  width: 100%;
  height: 80dvh;
  padding: 0;
  border: var(--border-width) solid var(--color-border);
  background: var(--color-surface);
}
</style>
