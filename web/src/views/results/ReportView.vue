<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- /results/<id> on a club's address: a posted results sheet (PB-08). The server reads RM 2.3's
     sheet back into rows, so it shows like live results: Overall, Class and PAX, a driver search
     and each driver's runs, with the view and driver in the address to share. A sheet the server
     can't read is shown as RM made it, in a sandboxed frame served under a sandbox policy: no
     scripts, no forms, no access to this site (Q-09, SEC-07). Either way the original is a click
     away. -->
<script setup>
import { computed, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { ApiError } from '../../api/client.js';
import { getReport, getReportSheet, reportHtmlUrl } from '../../api/reports.js';
import ReportSheet from '../../components/live/ReportSheet.vue';
import { useSiteStore } from '../../stores/site.js';

const route = useRoute();
const site = useSiteStore();
const id = computed(() => String(route.params.id));
/** @type {import('vue').Ref<import('../../api/reports.js').ReportSummary | null>} */
const report = ref(null);
/** @type {import('vue').Ref<import('../../api/reports.js').ReportSheet | null>} */
const sheet = ref(null);
const status = ref('loading');

// The router keeps this view when only the id changes, so load on each id.
watch(
  id,
  async (current) => {
    status.value = 'loading';
    report.value = null;
    sheet.value = null;
    try {
      const [loaded, read] = await Promise.all([
        getReport(current),
        // Without rows the sheet is still shown as posted.
        getReportSheet(current).catch(() => ({ sheet: null })),
      ]);
      if (current !== id.value) return;
      report.value = loaded.report;
      sheet.value = read.sheet;
      document.title = `${loaded.report.name || 'Results'} · ${site.club?.name ?? 'RM Live'}`;
      status.value = 'ready';
    } catch (err) {
      if (current !== id.value) return;
      status.value = err instanceof ApiError && err.status === 404 ? 'not-found' : 'error';
    }
  },
  { immediate: true },
);

const title = computed(() => {
  const r = report.value;
  return r ? r.name || `${r.season} #${r.eventNumber}` : '';
});
const subtitle = computed(() =>
  [
    report.value?.season && report.value.eventNumber ? `${report.value.season} #${report.value.eventNumber}` : '',
    report.value?.eventDate || sheet.value?.date,
    sheet.value ? `${sheet.value.participants.length} drivers` : '',
  ]
    .filter(Boolean)
    .join(' · '),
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
        <div>
          <h1>{{ title }}</h1>
          <p v-if="subtitle" class="muted">{{ subtitle }}</p>
        </div>
        <a class="btn" :href="reportHtmlUrl(id)" target="_blank" rel="noopener" data-testid="report-original">
          {{ sheet ? 'Original sheet' : 'Open on its own' }}
        </a>
      </header>

      <ReportSheet v-if="sheet" :key="id" :report-id="id" :sheet="sheet" />

      <iframe
        v-else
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
.report {
  max-width: 80rem;
  margin-inline: auto;
}
.report-header {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
  justify-content: space-between;
  align-items: flex-start;
}
.report-frame {
  width: 100%;
  height: 80dvh;
  padding: 0;
  border: var(--border-width) solid var(--color-border);
  background: var(--color-surface);
}
</style>
