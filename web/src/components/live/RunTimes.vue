<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- A driver's runs in fixed columns, so every row's Run 1, Run 2… line up (Table view). The best
     run is marked; runs not made yet show a dot. Too narrow for every column, they wrap. -->
<script setup>
import { computed } from 'vue';
import { formatTime, penaltyText } from '../../domain/results.js';

const props = defineProps({
  /** @type {import('vue').PropType<import('../../domain/results.js').Run[]>} */
  runs: { type: Array, required: true },
  /** How many columns every row has. */
  slots: { type: Number, required: true },
  /** The driver's best total time, to mark that run. */
  bestMs: { type: Number, default: 0 },
});

const cells = computed(() => {
  const bestIndex = props.runs.findIndex(
    (r) => !r.penalty && r.totalMs > 0 && r.totalMs === props.bestMs,
  );
  return Array.from({ length: props.slots }, (_, i) => {
    const run = props.runs[i];
    if (!run) return { key: `empty-${i}`, run: null, best: false };
    return { key: run.id, run, best: i === bestIndex };
  });
});
</script>

<template>
  <span class="run-times" :style="{ '--run-slots': slots }">
    <span
      v-for="cell in cells"
      :key="cell.key"
      class="run-time mono"
      :class="{ 'run-best': cell.best, 'run-empty': !cell.run, 'run-penalty': cell.run?.penalty }"
    >
      <template v-if="cell.run">
        {{ cell.run.penalty ? penaltyText(cell.run) : formatTime(cell.run.totalMs) }}<span
          v-if="!cell.run.penalty && cell.run.cones"
          class="run-cones"
        >{{ penaltyText(cell.run) }}</span>
        <span v-if="cell.best" class="visually-hidden"> (best)</span>
      </template>
      <template v-else><span aria-hidden="true">·</span></template>
    </span>
  </span>
</template>

<style scoped>
.run-times {
  --run-col: 5.5rem;
  position: relative;
  display: grid;
  grid-template-columns: repeat(auto-fill, var(--run-col));
  gap: var(--space-1) var(--space-2);
  width: calc(var(--run-slots) * var(--run-col) + (var(--run-slots) - 1) * var(--space-2));
  max-width: 100%;
  font-size: var(--font-size-1);
}
.run-time {
  padding: 0 var(--space-1);
  border-radius: var(--radius-1);
  white-space: nowrap;
  text-align: end;
}
/* The best run pops: accent text on a soft accent fill with a thin accent outline, as in RM. */
.run-best {
  background: var(--color-accent-soft);
  box-shadow: inset 0 0 0 var(--border-width) color-mix(in srgb, var(--color-accent) 60%, transparent);
  color: var(--color-accent);
  font-weight: 700;
}
.run-empty,
.run-penalty {
  color: var(--color-text-muted);
}
.run-cones {
  margin-inline-start: var(--space-1);
  color: var(--color-warn);
  font-size: var(--font-size-0);
}
</style>
