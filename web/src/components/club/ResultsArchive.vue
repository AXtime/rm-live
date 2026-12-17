<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- The club's posted results sheets (RM 2, L34) on its home: how many there are per season, and
     the way to the full list. -->
<script setup>
defineProps({
  /** Every season's count, newest first, from the API. */
  /** @type {import('vue').PropType<{ season: string, reports: number }[]>} */
  seasons: { type: Array, required: true },
  /** Every sheet the club posted. */
  total: { type: Number, required: true },
});
</script>

<template>
  <section class="archive card" aria-labelledby="archive-h" data-testid="results-archive">
    <div class="archive-head">
      <h2 id="archive-h">Results archive</h2>
      <RouterLink to="/results">All {{ total }} {{ total === 1 ? 'sheet' : 'sheets' }}</RouterLink>
    </div>
    <p class="muted">Results sheets the club posted from RM 2.</p>
    <ul class="archive-seasons">
      <li v-for="s in seasons" :key="s.season">
        <RouterLink :to="{ path: '/results', query: { season: s.season } }">
          <strong>{{ s.season }}</strong> <span class="muted">{{ s.reports }} {{ s.reports === 1 ? 'event' : 'events' }}</span>
        </RouterLink>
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
.archive-seasons a {
  display: block;
  padding: var(--space-1) var(--space-3);
  border-radius: var(--radius-2);
  background: var(--color-surface-2);
  color: var(--color-text);
  font-size: var(--font-size-1);
  text-decoration: none;
}
.archive-seasons a:hover strong {
  text-decoration: underline;
}
</style>
