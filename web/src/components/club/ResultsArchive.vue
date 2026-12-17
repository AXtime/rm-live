<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- The club's posted results sheets (RM 2, L34) on its home: how many there are per season, and
     the way to the full list. -->
<script setup>
import { computed } from 'vue';
import { archiveSeasons } from '../../domain/clubHome.js';

const props = defineProps({
  /** @type {import('vue').PropType<import('../../api/reports.js').ReportSummary[]>} */
  reports: { type: Array, required: true },
});

const seasons = computed(() => archiveSeasons(props.reports));
// The home loads the newest 200 sheets (the API's most): past that, the counts are of those.
const capped = computed(() => props.reports.length >= 200);
</script>

<template>
  <section class="archive card" aria-labelledby="archive-h" data-testid="results-archive">
    <div class="archive-head">
      <h2 id="archive-h">Results archive</h2>
      <RouterLink to="/results">{{ capped ? 'All sheets' : `All ${reports.length} ${reports.length === 1 ? 'sheet' : 'sheets'}` }}</RouterLink>
    </div>
    <p class="muted">Results sheets the club posted from RM 2<template v-if="capped">; the newest 200 are counted here</template>.</p>
    <ul class="archive-seasons">
      <li v-for="s in seasons" :key="s.season">
        <strong>{{ s.season }}</strong> <span class="muted">{{ s.count }} {{ s.count === 1 ? 'event' : 'events' }}</span>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.archive {
  display: grid;
  gap: var(--space-2);
  border-radius: var(--radius-3);
}
.archive-head {
  display: flex;
  align-items: baseline;
  gap: var(--space-3);
}
h2 {
  flex: 1;
  margin: 0;
  font-size: var(--font-size-3);
}
.archive-head a {
  font-weight: 600;
  text-decoration: none;
}
p {
  margin: 0;
  font-size: var(--font-size-1);
}
.archive-seasons {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
  list-style: none;
  margin: 0;
  padding: 0;
}
.archive-seasons li {
  padding: var(--space-1) var(--space-3);
  border-radius: var(--radius-2);
  background: var(--color-surface-2);
  font-size: var(--font-size-1);
}
</style>
