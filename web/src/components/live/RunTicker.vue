<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- Next up and the latest runs, newest first (LV-09, LV-19, LV-20). A run that improved its
     driver's best is marked; a new one flashes in. -->
<script setup>
import { computed } from 'vue';
import { formatTime, penaltyText, queue, recentRuns } from '../../domain/results.js';

const props = defineProps({
  /** @type {import('vue').PropType<import('../../domain/results.js').Run[]>} */
  runs: { type: Array, required: true },
  /** @type {import('vue').PropType<Map<number, import('../../domain/results.js').Participant>>} */
  drivers: { type: Map, required: true },
});
defineEmits(['select']);

const recent = computed(() => recentRuns(props.runs, 16));
const next = computed(() => queue(props.runs)[0] ?? null);
const nextDriver = computed(() => (next.value ? props.drivers.get(next.value.participantId) : null));
</script>

<template>
  <ul class="ticker" aria-label="Latest runs" data-testid="ticker">
    <li v-if="nextDriver" class="tile tile-next">
      <span class="tile-label">Next up</span>
      <span class="tile-car car-number">{{ nextDriver.carNumber }}</span>
      <span class="tile-time muted">{{ nextDriver.className }}</span>
    </li>
    <li v-for="run in recent" :key="run.id">
      <button
        class="tile"
        :class="{ 'tile-improved': run.timeOffBestMs > 0 }"
        type="button"
        @click="$emit('select', run.participantId)"
      >
        <span class="tile-car car-number">{{ drivers.get(run.participantId)?.carNumber ?? '?' }}</span>
        <span class="tile-time mono">
          {{ run.penalty ? penaltyText(run) : formatTime(run.totalMs) }}
          <span v-if="!run.penalty && run.cones" class="tile-cones">{{ penaltyText(run) }}</span>
        </span>
      </button>
    </li>
  </ul>
</template>

<style scoped>
.ticker {
  list-style: none;
  margin: 0;
  padding-inline: 0;
  display: flex;
  gap: var(--space-2);
  overflow-x: auto;
  padding-block: var(--space-2);
  scrollbar-width: thin;
}
.tile {
  display: flex;
  flex: none;
  flex-direction: column;
  align-items: center;
  min-width: calc(var(--tap-target) * 1.75);
  padding: var(--space-1) var(--space-2);
  border: var(--border-width) solid var(--color-border);
  border-radius: var(--radius-2);
  background: var(--color-surface);
  color: var(--color-text);
  font: inherit;
  cursor: pointer;
  animation: tile-in 0.6s ease-out;
}
.tile-next {
  border-color: var(--color-accent);
  cursor: default;
  animation: none;
}
.tile-improved {
  background: var(--color-accent-soft);
}
.tile-label {
  font-size: var(--font-size-0);
  color: var(--color-text-muted);
}
.tile-car {
  font-weight: 700;
}
.tile-time {
  font-size: var(--font-size-1);
}
.tile-cones {
  color: var(--color-warn);
}
@keyframes tile-in {
  from {
    background: var(--color-warn-soft);
  }
}
@media (prefers-reduced-motion: reduce) {
  .tile {
    animation: none;
  }
}
</style>
