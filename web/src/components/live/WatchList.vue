<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- The drivers a viewer follows at this event (LV-12), with their best time and places. Drivers
     in the car queue are marked. -->
<script setup>
import { driverName, formatTime } from '../../domain/results.js';

defineProps({
  /** @type {import('vue').PropType<import('../../domain/results.js').Participant[]>} */
  drivers: { type: Array, required: true },
  /** @type {import('vue').PropType<Set<number>>} */
  queued: { type: Set, required: true },
});
defineEmits(['select']);
</script>

<template>
  <section v-if="drivers.length" class="card stack" aria-labelledby="watch-list">
    <h2 id="watch-list">Watch list</h2>
    <ul class="watch-list">
      <li v-for="p in drivers" :key="p.id" :class="{ queued: queued.has(p.id) }">
        <button class="btn-link" type="button" @click="$emit('select', p.id)">{{ driverName(p) }}</button>
        <span class="muted"><span class="car-number">#{{ p.carNumber }}</span> {{ p.className }}</span>
        <span class="mono">{{ formatTime(p.bestMs) || 'DNS' }}</span>
        <span>{{ p.rankOverall || '–' }}-{{ p.rankClass || '–' }}-{{ p.rankPax || '–' }}</span>
        <span class="muted">{{ p.countedRuns }} {{ p.countedRuns === 1 ? 'run' : 'runs' }}</span>
        <span v-if="queued.has(p.id)" class="queued-label">In the queue</span>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.watch-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: var(--space-1);
}
.watch-list li {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
  align-items: baseline;
}
.queued {
  font-weight: 700;
}
.queued-label {
  color: var(--color-accent);
  font-size: var(--font-size-0);
}
</style>
