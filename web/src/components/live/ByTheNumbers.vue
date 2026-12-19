<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- The event's counts (L37, RM phase 18 P18.7), sent by RM only when the club shares them. -->
<script setup>
import { computed } from 'vue';
import { numberTiles } from '../../domain/numbers.js';

const props = defineProps({
  /** @type {import('vue').PropType<import('../../domain/numbers.js').EventNumbers | null>} */
  numbers: { type: Object, default: null },
});

const tiles = computed(() => (props.numbers ? numberTiles(props.numbers) : []));
const heats = computed(() => (props.numbers?.heats?.length ?? 0) > 1 ? props.numbers?.heats ?? [] : []);
const classes = computed(() => props.numbers?.classes ?? []);
const most = computed(() => Math.max(1, ...classes.value.map((c) => c.count)));
</script>

<template>
  <section v-if="numbers" class="card stack" aria-labelledby="by-the-numbers" data-testid="by-the-numbers">
    <h2 id="by-the-numbers">By the numbers</h2>
    <dl class="tiles">
      <div v-for="tile in tiles" :key="tile.key" class="tile">
        <dt class="muted">{{ tile.label }}</dt>
        <dd class="mono">{{ tile.value }}</dd>
      </div>
    </dl>
    <template v-if="heats.length">
      <h3>Heats</h3>
      <table class="heats">
        <thead>
          <tr><th scope="col">Heat</th><th scope="col">Runs</th><th scope="col">Runs per hour</th></tr>
        </thead>
        <tbody>
          <tr v-for="h in heats" :key="h.session">
            <td>{{ h.session }}</td>
            <td class="mono">{{ h.runs }}</td>
            <td class="mono">{{ h.runsPerHour || '–' }}</td>
          </tr>
        </tbody>
      </table>
    </template>
    <template v-if="classes.length">
      <h3>Classes by size</h3>
      <ul class="classes" aria-label="Entries per class">
        <li v-for="c in classes" :key="c.name">
          <span class="class-name">{{ c.name || 'No class' }}</span>
          <span class="bar" aria-hidden="true"><span :style="{ width: `${(c.count / most) * 100}%` }" /></span>
          <span class="mono count">{{ c.count }}</span>
        </li>
      </ul>
    </template>
  </section>
</template>

<style scoped>
.tiles {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(7rem, 1fr));
  gap: var(--space-3);
  margin: 0;
}
.tile dt {
  font-size: var(--font-size-0);
}
.tile dd {
  margin: 0;
  font-size: var(--font-size-4);
}
h3 {
  margin: 0;
  font-size: var(--font-size-2);
}
.heats {
  border-collapse: collapse;
}
.heats th,
.heats td {
  padding: var(--space-1) var(--space-3) var(--space-1) 0;
  text-align: left;
}
.classes {
  display: grid;
  gap: var(--space-1);
  margin: 0;
  padding: 0;
  list-style: none;
}
.classes li {
  display: grid;
  grid-template-columns: 4rem 1fr 2.5rem;
  gap: var(--space-2);
  align-items: center;
}
.class-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.bar {
  height: var(--space-2);
}
.bar span {
  display: block;
  height: 100%;
  min-width: 2px;
  border-radius: 0 var(--radius-1) var(--radius-1) 0;
  background: var(--color-accent);
}
.count {
  text-align: right;
}
</style>
