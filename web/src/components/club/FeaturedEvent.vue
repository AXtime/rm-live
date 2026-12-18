<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- The event a club's home leads with: today's, live, or the latest one's results. Shows its top
     time and top PAX, and while it runs, the latest run. -->
<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { runGroupOnCourse } from '../../domain/announcements.js';
import { clubToday } from '../../domain/clubDay.js';
import { agoText } from '../../domain/clubHome.js';
import { driverName, formatTime, penaltyText, recentRuns } from '../../domain/results.js';
import { useSiteStore } from '../../stores/site.js';

const site = useSiteStore();
const props = defineProps({
  /** @type {import('vue').PropType<import('../../api/events.js').EventSummary>} */
  summary: { type: Object, required: true },
  live: { type: Boolean, default: false },
  /** The day's other events, when a club runs more than one. */
  /** @type {import('vue').PropType<import('../../api/events.js').EventSummary[]>} */
  alsoToday: { type: Array, default: () => [] },
  status: { type: String, default: 'loading' },
  /** @type {import('vue').PropType<Record<string, any> | null>} */
  event: { type: Object, default: null },
  /** @type {import('vue').PropType<import('../../domain/results.js').Participant[]>} */
  participants: { type: Array, required: true },
  /** @type {import('vue').PropType<import('../../domain/results.js').Run[]>} */
  runs: { type: Array, required: true },
  /** @type {import('vue').PropType<Record<string, any> | null>} */
  stats: { type: Object, default: null },
  updatedAt: { type: Number, default: 0 },
});

// "Updated 12 s ago" moves on by itself while the event runs.
const now = ref(Date.now());
/** @type {ReturnType<typeof setInterval> | undefined} */
let timer;
onMounted(() => {
  if (props.live) timer = setInterval(() => (now.value = Date.now()), 10_000);
});
onBeforeUnmount(() => clearInterval(timer));

const byId = computed(() => new Map(props.participants.map((p) => [p.id, p])));
const title = computed(
  () =>
    // A day of a multi-day event (L22) goes by the whole event's name; the day comes below it.
    props.summary.multiDay?.name ||
    props.summary.name ||
    [props.summary.seasonName, props.summary.eventNumber ? `#${props.summary.eventNumber}` : '']
      .filter(Boolean)
      .join(' '),
);
const drivers = computed(() => props.participants.length || props.summary.entries || 0);
const subtitle = computed(() =>
  [
    new Date(`${props.summary.date}T12:00:00`).toLocaleDateString(undefined, {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      year: props.live ? undefined : 'numeric',
    }),
    props.summary.locationName,
    drivers.value ? `${drivers.value} ${drivers.value === 1 ? 'driver' : 'drivers'}` : '',
  ]
    .filter(Boolean)
    .join(' · '),
);
const session = computed(() => {
  const e = props.event;
  return e && e.sessions > 1 && e.currentSession > 0
    ? `Session ${e.currentSession} of ${e.sessions}`
    : '';
});
const onCourse = computed(() => {
  // Not the next morning, on a page left open overnight.
  const today = props.summary.date === clubToday(site.club?.timeZone, new Date(now.value));
  const group = today ? runGroupOnCourse(props.event) : null;
  return group ? `${group.name} on course` : '';
});
const ago = computed(() => (props.updatedAt ? agoText(props.updatedAt, now.value) : ''));

/**
 * @param {string} key A stats category.
 * @param {string} label
 */
function statTile(key, label) {
  const entry = props.stats?.[key];
  const p = entry?.participantId != null ? byId.value.get(Number(entry.participantId)) : null;
  if (!entry || !p || !(entry.ms > 0)) return null;
  return { key, label, time: formatTime(entry.ms), extra: '', name: driverName(p), car: `#${p.carNumber} ${p.className}` };
}

const tiles = computed(() => {
  const list = [statTile('ttod', 'Top time'), statTile('pax', 'Top PAX')];
  // Day 2 or later of a multi-day event (L22): who leads when the days are added up.
  // From the live entries when they're in, so it moves as the day goes on.
  const leader = props.participants.find((p) => p.rankCombinedOverall === 1 && p.combinedMs > 0);
  const lead = leader ? { ...leader, ms: leader.combinedMs } : props.summary.combinedTop;
  if (lead) {
    list.unshift({
      key: 'combined',
      label: 'Combined lead',
      time: formatTime(lead.ms),
      extra: '',
      name: driverName(lead),
      car: `#${lead.carNumber} ${lead.className}`,
    });
  }
  if (props.live) {
    const run = recentRuns(props.runs, 1)[0];
    const p = run ? byId.value.get(run.participantId) : null;
    if (run && p) {
      const penalty = penaltyText(run);
      list.push({
        key: 'latest',
        label: 'Latest run',
        time: run.penalty ? penalty : formatTime(run.totalMs || run.rawMs),
        extra: run.penalty ? '' : penalty,
        name: driverName(p),
        car: `#${p.carNumber} ${p.className}`,
      });
    }
  } else {
    list.push(statTile('womens', 'Top woman'));
  }
  return list.filter((t) => t !== null);
});
</script>

<template>
  <section class="featured" :class="{ 'is-live': live }" aria-labelledby="featured-h" data-testid="featured-event">
    <div class="featured-top">
      <span v-if="live" class="pill pill-live"><span class="dot" aria-hidden="true"></span>Live now</span>
      <span v-else class="pill">Latest results</span>
      <span v-if="live && (session || onCourse || ago)" class="muted featured-when">
        {{ [session, onCourse, ago ? `updated ${ago}` : ''].filter(Boolean).join(' · ') }}
      </span>
    </div>
    <div>
      <h2 id="featured-h">{{ title }}</h2>
      <p v-if="summary.multiDay" class="featured-day" data-testid="featured-day">
        Day {{ summary.multiDay.dayNumber }} of {{ summary.multiDay.dayCount }}<template v-if="summary.name"> · {{ summary.name }}</template>
      </p>
      <p class="muted featured-sub">{{ subtitle }}</p>
    </div>
    <p v-if="status === 'error'" class="muted">The results can't be loaded right now.</p>
    <dl v-else-if="tiles.length" class="tiles">
      <div v-for="t in tiles" :key="t.key" class="tile">
        <dt>{{ t.label }}</dt>
        <dd class="tile-time mono">{{ t.time }} <span v-if="t.extra" class="tile-extra">{{ t.extra }}</span></dd>
        <dd class="tile-name">{{ t.name }} <span class="muted">{{ t.car }}</span></dd>
      </div>
    </dl>
    <div class="featured-actions">
      <RouterLink class="btn btn-primary" :to="`/e/${summary.pathId}`">{{ live ? 'Live results' : 'Results' }}</RouterLink>
      <RouterLink v-for="e in alsoToday" :key="e.pathId" class="btn" :to="`/e/${e.pathId}`">
        Also live: {{ e.name || `${e.seasonName} #${e.eventNumber}` }}
      </RouterLink>
    </div>
  </section>
</template>

<style scoped>
.featured {
  display: grid;
  gap: var(--space-4);
  padding: var(--space-4);
  background: var(--color-surface);
  border: var(--border-width) solid var(--color-border);
  border-radius: var(--radius-3);
}
.featured.is-live {
  border: calc(2 * var(--border-width)) solid var(--color-accent);
}
.featured-top {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2) var(--space-3);
}
.pill {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
  padding: 0 var(--space-3);
  border-radius: var(--radius-pill);
  background: var(--color-surface-2);
  font-size: var(--font-size-0);
  font-weight: 800;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}
.pill-live {
  background: var(--color-danger-soft);
  color: var(--color-live);
}
.dot {
  width: 0.5rem;
  height: 0.5rem;
  border-radius: 50%;
  background: var(--color-live);
}
.featured-when {
  font-size: var(--font-size-1);
}
h2 {
  margin: 0;
  font-size: var(--font-size-5);
  line-height: 1.1;
}
.featured-sub {
  margin: var(--space-1) 0 0;
}
.tiles {
  display: grid;
  gap: var(--space-3);
  margin: 0;
}
.tile {
  padding: var(--space-3);
  border-radius: var(--radius-2);
  background: var(--color-surface-2);
}
.tile dt {
  font-size: var(--font-size-0);
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--color-text-muted);
}
.tile dd {
  margin: 0;
}
.tile-time {
  font-size: var(--font-size-4);
  font-weight: 700;
}
.tile-extra {
  font-size: var(--font-size-2);
  color: var(--color-warn);
}
.featured-day {
  margin: 0;
  font-weight: 700;
}
.tile-name {
  font-size: var(--font-size-1);
}
.featured-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-3);
}
@media (min-width: 40rem) {
  .tiles {
    grid-auto-flow: column;
    grid-auto-columns: minmax(0, 1fr);
  }
}
@media (min-width: 48rem) {
  .featured {
    padding: var(--space-5);
  }
  h2 {
    font-size: var(--font-size-6);
  }
}
</style>
