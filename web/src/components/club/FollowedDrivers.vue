<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- On the club home during an event: the drivers this viewer follows there (the event page's
     watch list, or notifications on), with their best time and places. -->
<script setup>
import { Bell } from '@lucide/vue';
import { ordinal } from '../../domain/clubHome.js';
import { driverName, formatTime } from '../../domain/results.js';

defineProps({
  pathId: { type: String, required: true },
  /** @type {import('vue').PropType<import('../../domain/results.js').Participant[]>} */
  drivers: { type: Array, required: true },
  /** How many cars have notifications on. */
  notified: { type: Number, default: 0 },
});

/** @param {import('../../domain/results.js').Participant} p */
const places = (p) =>
  [
    p.rankClass ? `${ordinal(p.rankClass)} ${p.className}` : '',
    p.rankPax ? `${ordinal(p.rankPax)} PAX` : '',
    `${p.countedRuns} ${p.countedRuns === 1 ? 'run' : 'runs'}`,
  ]
    .filter(Boolean)
    .join(' · ');
</script>

<template>
  <section class="followed card" aria-labelledby="followed-h" data-testid="followed-drivers">
    <h2 id="followed-h"><Bell :size="18" aria-hidden="true" /> Drivers you follow</h2>
    <ul>
      <li v-for="p in drivers" :key="p.id">
        <RouterLink :to="`/e/${pathId}`" class="fd-row">
          <span class="fd-car">#{{ p.carNumber }}</span>
          <span class="fd-name">{{ driverName(p) }} <span class="muted">{{ places(p) }}</span></span>
          <span class="mono fd-time">{{ formatTime(p.bestMs) || '–' }}</span>
        </RouterLink>
      </li>
    </ul>
    <p v-if="notified" class="muted fd-note">You get a notification on this device after each of their runs.</p>
  </section>
</template>

<style scoped>
.followed {
  display: grid;
  gap: var(--space-3);
  border-radius: var(--radius-3);
}
h2 {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  margin: 0;
  font-size: var(--font-size-3);
}
h2 svg {
  color: var(--color-accent);
}
ul {
  display: grid;
  gap: var(--space-2);
  list-style: none;
  margin: 0;
  padding: 0;
}
.fd-row {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  padding: var(--space-2) var(--space-3);
  border-radius: var(--radius-2);
  background: var(--color-surface-2);
  color: var(--color-text);
  text-decoration: none;
}
.fd-car {
  min-width: 2.75rem;
  font-weight: 800;
}
.fd-name {
  flex: 1;
  min-width: 0;
}
.fd-name .muted {
  display: block;
  font-size: var(--font-size-1);
}
.fd-time {
  font-weight: 700;
}
.fd-note {
  margin: 0;
  font-size: var(--font-size-1);
}
</style>
