<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- One event's live standings, compact, for a club's website to frame. Read-only: every link
     opens the full live page in a new tab. Query options: view=overall|pax (default overall),
     class=<class group> for one class's standings, limit=1..100 (default 10). -->
<script setup>
import { computed } from 'vue';
import { useRoute } from 'vue-router';
import { useLiveEvent } from '../../composables/useLiveEvent.js';
import { driverName, formatGap, formatTime, standings } from '../../domain/results.js';

const props = defineProps({
  pathId: { type: String, required: true },
});
const route = useRoute();
const live = useLiveEvent(props.pathId);

const options = computed(() => {
  const q = route.query;
  const group = typeof q.class === 'string' ? q.class.slice(0, 20) : '';
  const view = group ? 'class' : q.view === 'pax' ? 'pax' : 'overall';
  const limit = Math.min(100, Math.max(1, Number.parseInt(String(q.limit ?? ''), 10) || 10));
  return { view: /** @type {import('../../domain/results.js').View} */ (view), group, limit };
});
const rows = computed(() =>
  standings(live.participants.value, options.value.view, options.value.group).slice(
    0,
    options.value.limit,
  ),
);
const title = computed(() => {
  const e = live.event.value;
  if (!e) return 'Live results';
  return e.name || [e.seasonName, e.eventNumber ? `#${e.eventNumber}` : ''].filter(Boolean).join(' ');
});
const heading = computed(() => {
  const { view, group } = options.value;
  return view === 'class' ? `Class ${group}` : view === 'pax' ? 'PAX' : 'Overall';
});
const fullPage = computed(() => `/e/${encodeURIComponent(props.pathId)}`);
</script>

<template>
  <section class="embed stack" data-testid="embed-event">
    <p v-if="live.status.value === 'loading'" class="muted">Loading…</p>
    <p v-else-if="live.status.value === 'not-found'" class="muted">These results aren't available.</p>
    <p v-else-if="live.status.value === 'error'" class="muted">Results can't be loaded right now.</p>
    <template v-else>
      <header class="embed-header">
        <a :href="fullPage" target="_blank" rel="noopener" class="embed-title">{{ title }}</a>
        <span class="muted">{{ heading }}</span>
      </header>
      <p v-if="!rows.length" class="muted">No times yet.</p>
      <ol v-else class="embed-rows">
        <li v-for="row in rows" :key="row.driver.id" class="embed-row">
          <span class="embed-rank mono">{{ row.rank || '–' }}</span>
          <span class="embed-name">
            {{ driverName(row.driver) }}
            <span class="muted">#{{ row.driver.carNumber }} {{ row.driver.className }}</span>
          </span>
          <span class="embed-time mono">
            {{ formatTime(row.timeMs) || 'DNS' }}
            <span v-if="row.rank > 1" class="muted">{{ formatGap(row.gapMs) }}</span>
          </span>
        </li>
      </ol>
      <p class="embed-foot muted">
        <a :href="fullPage" target="_blank" rel="noopener">All results</a> · live on RM Live
      </p>
    </template>
  </section>
</template>

<style scoped>
.embed-header {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: var(--space-2);
}
.embed-title {
  font-weight: 600;
}
.embed-rows {
  list-style: none;
  margin: 0;
  padding: 0;
}
.embed-row {
  display: grid;
  grid-template-columns: 2.5ch 1fr auto;
  gap: var(--space-2);
  padding: var(--space-1) 0;
  border-bottom: var(--border-width) solid var(--color-border-subtle);
}
.embed-time {
  display: grid;
  justify-items: end;
}
.embed-foot {
  font-size: var(--font-size-sm);
}
</style>
