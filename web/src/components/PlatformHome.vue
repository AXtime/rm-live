<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<script setup>
import { computed, onMounted, ref } from 'vue';
import { clubDirectory, recentResults, todayEvents } from '../api/live.js';

/** @type {import('vue').Ref<import('../api/live.js').TodayEvent[]>} */
const today = ref([]);
/** @type {import('vue').Ref<import('../api/live.js').PostedReport[]>} */
const reports = ref([]);
const reportsTotal = ref(0);
/** @type {import('vue').Ref<import('../api/live.js').ClubListing[]>} */
const clubs = ref([]);
const status = ref('loading');
const clubFilter = ref('');

onMounted(async () => {
  try {
    const [t, r, c] = await Promise.all([
      todayEvents(),
      recentResults({ recent: true }),
      clubDirectory(),
    ]);
    today.value = t.events;
    reports.value = r.reports;
    reportsTotal.value = r.total ?? r.reports.length;
    clubs.value = c.clubs;
    status.value = 'ready';
  } catch {
    status.value = 'error';
  }
});

/** @param {{ name: string, seasonName: string, eventNumber: number }} e */
const label = (e) =>
  e.name || [e.seasonName, e.eventNumber ? `#${e.eventNumber}` : ''].filter(Boolean).join(' ');

/** @param {number} n @param {string} one @param {string} many */
const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/**
 * A YYYY-MM-DD date as a calendar leaf: short month and day, read at noon so no time zone moves it.
 * @param {string} date
 */
function leaf(date) {
  const d = new Date(`${date}T12:00:00`);
  if (Number.isNaN(d.getTime())) return null;
  return {
    month: d.toLocaleDateString(undefined, { month: 'short' }),
    day: d.getDate(),
    full: d.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' }),
  };
}

/** Two letters for a club's badge, from its short name or the first letters of its name. */
function initials(/** @type {import('../api/live.js').ClubListing} */ c) {
  const short = (c.shortName || '').replace(/[^\p{L}\p{N}]/gu, '');
  if (short) return short.slice(0, 3).toUpperCase();
  const words = c.name.split(/\s+/).filter((w) => /^[\p{L}\p{N}]/u.test(w));
  return words
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase();
}

const shownClubs = computed(() => {
  const q = clubFilter.value.trim().toLowerCase();
  if (!q) return clubs.value;
  return clubs.value.filter(
    (c) => c.name.toLowerCase().includes(q) || (c.shortName || '').toLowerCase().includes(q),
  );
});
</script>

<template>
  <div class="home" data-testid="platform-home">
    <section class="hero" aria-labelledby="hero-h">
      <div class="hero-text">
        <a v-if="today.length" class="live-pill" href="#today-h">
          <span class="live-dot" aria-hidden="true"></span>
          {{ count(today.length, 'event', 'events') }} on today
        </a>
        <p v-else class="eyebrow">AXti.me RM Live</p>
        <h1 id="hero-h">Autocross results, <span class="hero-accent">live from the grid.</span></h1>
        <p class="hero-lede">
          Every run, cone and time, straight from the timing table to your phone, tablet or the
          big screen. No refreshing, no waiting for the results email.
        </p>
        <div class="hero-actions">
          <a v-if="today.length" class="btn btn-primary btn-big" href="#today-h">Follow today's events</a>
          <RouterLink v-else class="btn btn-primary btn-big" to="/results">See recent results</RouterLink>
          <a class="btn btn-big" href="#clubs-h">Find your club</a>
        </div>
      </div>
      <div class="hero-art" aria-hidden="true">
        <div class="hero-stage">
          <img class="hero-car" src="/axtime-car.png" alt="" width="300" height="150" />
          <div class="hero-road"></div>
        </div>
      </div>
    </section>

    <p v-if="status === 'loading'" class="muted">Loading…</p>
    <p v-else-if="status === 'error'" class="alert" role="alert">
      RM Live can't load its lists right now. Try again in a moment.
    </p>
    <template v-else>
      <ul class="stats" aria-label="RM Live right now">
        <li class="stat">
          <span class="stat-n">{{ today.length }}</span>
          <span class="stat-label">{{ today.length === 1 ? 'event' : 'events' }} today</span>
        </li>
        <li class="stat">
          <span class="stat-n">{{ reportsTotal }}</span>
          <span class="stat-label">{{ reportsTotal === 1 ? 'result' : 'results' }} this week</span>
        </li>
        <li class="stat">
          <span class="stat-n">{{ clubs.length }}</span>
          <span class="stat-label">{{ clubs.length === 1 ? 'club' : 'clubs' }} on RM Live</span>
        </li>
      </ul>

      <section class="section" aria-labelledby="today-h">
        <h2 id="today-h">Today's events</h2>
        <div v-if="!today.length" class="empty">
          <span class="empty-icon" aria-hidden="true">🏁</span>
          <p>No club is on course today. Recent results are just below.</p>
        </div>
        <ul v-else class="tile-grid">
          <li v-for="e in today" :key="e.url">
            <a class="card tile tile-live" :href="e.url">
              <span class="badge-live"><span class="live-dot" aria-hidden="true"></span>Today</span>
              <strong class="tile-title">{{ label(e) }}</strong>
              <span class="muted">{{ e.club.name }}<template v-if="e.locationName"> · {{ e.locationName }}</template></span>
              <span class="tile-go" aria-hidden="true">Watch →</span>
            </a>
          </li>
        </ul>
      </section>

      <section class="section" aria-labelledby="recent-h">
        <div class="section-head">
          <h2 id="recent-h">Recent results</h2>
          <RouterLink to="/results">All recent results →</RouterLink>
        </div>
        <div v-if="!reports.length" class="empty">
          <span class="empty-icon" aria-hidden="true">📋</span>
          <p>No results were posted in the last week.</p>
        </div>
        <ul v-else class="tile-grid">
          <li v-for="r in reports" :key="r.url">
            <a class="card tile tile-result" :href="r.url">
              <span v-if="r.eventDate && leaf(r.eventDate)" class="leaf" :title="leaf(r.eventDate)?.full">
                <span class="leaf-month">{{ leaf(r.eventDate)?.month }}</span>
                <span class="leaf-day">{{ leaf(r.eventDate)?.day }}</span>
              </span>
              <span class="tile-body">
                <strong class="tile-title">{{ r.name || `${r.season} #${r.eventNumber}` }}</strong>
                <span class="muted">{{ r.club.name }}</span>
              </span>
            </a>
          </li>
        </ul>
      </section>

      <section class="section how" aria-labelledby="how-h">
        <h2 id="how-h">How it works</h2>
        <ol class="how-steps">
          <li class="how-step">
            <span class="how-n" aria-hidden="true">1</span>
            <strong>Run your event in AXti.me RM</strong>
            <span class="muted">Registration, timing and cones on one laptop at the site. No internet needed.</span>
          </li>
          <li class="how-step">
            <span class="how-n" aria-hidden="true">2</span>
            <strong>Connect RM to your club</strong>
            <span class="muted">Type one short code. RM sends results whenever it finds a connection.</span>
          </li>
          <li class="how-step">
            <span class="how-n" aria-hidden="true">3</span>
            <strong>Everyone follows along</strong>
            <span class="muted">Drivers watch their runs, standings and PAX on any screen, as they happen.</span>
          </li>
        </ol>
      </section>

      <section class="section" aria-labelledby="clubs-h">
        <div class="section-head">
          <h2 id="clubs-h">Clubs</h2>
          <label v-if="clubs.length > 8" class="club-search">
            <span class="visually-hidden">Find a club</span>
            <input v-model="clubFilter" type="search" placeholder="Find a club" autocomplete="off" />
          </label>
        </div>
        <p v-if="!clubs.length" class="muted">No clubs yet. Yours could be the first.</p>
        <p v-else-if="!shownClubs.length" class="muted">No club matches “{{ clubFilter }}”.</p>
        <ul v-else class="club-grid">
          <li v-for="c in shownClubs" :key="c.slug">
            <a class="card club" :href="c.url">
              <span class="club-badge" aria-hidden="true">{{ initials(c) }}</span>
              <strong class="club-name">{{ c.name }}</strong>
            </a>
          </li>
        </ul>
      </section>

      <section class="cta" aria-labelledby="cta-h">
        <div>
          <h2 id="cta-h">Run a club?</h2>
          <p>Put your events on RM Live, keep a cloud backup of RM, and give your drivers live results.</p>
        </div>
        <div class="cta-actions">
          <RouterLink class="btn btn-primary btn-big" to="/clubs/new">Register your club</RouterLink>
          <RouterLink class="cta-link" to="/clubs/claim">Used the old live.axti.me? Claim your club</RouterLink>
        </div>
      </section>
    </template>
  </div>
</template>

<style scoped>
.home {
  display: grid;
  gap: var(--space-7);
}

/* The hero: words on the left, the car on the right; stacked on a phone. */
.hero {
  display: grid;
  gap: var(--space-5);
  align-items: center;
  padding: var(--space-6) var(--space-5);
  border-radius: var(--radius-3);
  background:
    radial-gradient(circle at 85% 20%, var(--color-accent-soft), transparent 60%),
    var(--color-surface);
  border: var(--border-width) solid var(--color-border);
  overflow: hidden;
}
@media (min-width: 48rem) {
  .hero {
    grid-template-columns: 1.15fr 1fr;
    padding: var(--space-7) var(--space-7);
  }
}
.hero-text {
  display: grid;
  gap: var(--space-4);
  justify-items: start;
}
.hero h1 {
  margin: 0;
  font-size: clamp(2rem, 5vw, 3.5rem); /* tokens-ok: fluid display size between --font-size-5 and the display scale */
  line-height: 1.1;
  letter-spacing: -0.02em;
}
.hero-accent {
  color: var(--color-accent);
}
.hero-lede {
  margin: 0;
  max-width: 36rem;
  font-size: var(--font-size-3);
  color: var(--color-text-muted);
}
.eyebrow {
  margin: 0;
  font-size: var(--font-size-1);
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--color-accent);
}
.hero-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-3);
}
.btn-big {
  min-height: 3rem;
  padding-inline: var(--space-5);
  border-radius: var(--radius-pill);
  font-size: var(--font-size-2);
}
.btn-big:not(.btn-primary) {
  background: var(--color-surface);
}

.live-pill {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
  padding: var(--space-1) var(--space-3);
  border-radius: var(--radius-pill);
  background: var(--color-danger-soft);
  color: var(--color-text);
  font-weight: 600;
  text-decoration: none;
}
.live-dot {
  position: relative;
  display: inline-block;
  width: 0.625rem;
  height: 0.625rem;
  border-radius: 50%;
  background: var(--color-live);
}
.live-dot::after {
  content: '';
  position: absolute;
  inset: 0;
  border-radius: 50%;
  background: var(--color-live);
  animation: ping 1.6s ease-out infinite;
}
@keyframes ping {
  from {
    transform: scale(1);
    opacity: 0.7;
  }
  to {
    transform: scale(2.6);
    opacity: 0;
  }
}

/* The car drives in once, over a road whose dashes rush past, then parks. */
.hero-art {
  display: grid;
  place-items: center;
}
/* On a phone the car leads, small, so the headline and buttons stay near the top. */
@media (max-width: 47.99rem) {
  .hero-art {
    order: -1;
  }
  .hero-stage {
    width: min(100%, 15rem);
  }
}
.hero-stage {
  position: relative;
  width: min(100%, 26rem);
  padding-bottom: var(--space-4);
}
.hero-car {
  position: relative;
  z-index: 1;
  display: block;
  width: 100%;
  height: auto;
  animation: drive-in 1.1s cubic-bezier(0.2, 0.9, 0.3, 1.15) both;
}
.hero-road {
  position: absolute;
  inset: auto 0 0 0;
  height: 0.375rem;
  border-radius: var(--radius-pill);
  background: repeating-linear-gradient(
    90deg,
    var(--color-border) 0 1.5rem,
    transparent 1.5rem 2.75rem
  );
  background-size: 2.75rem 100%;
  animation: road 0.35s linear 3;
}
@keyframes drive-in {
  from {
    transform: translateX(-45%);
    opacity: 0;
  }
  60% {
    opacity: 1;
  }
  to {
    transform: none;
    opacity: 1;
  }
}
@keyframes road {
  to {
    background-position: -2.75rem 0;
  }
}

/* The numbers strip. */
.stats {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: var(--space-3);
  margin: 0;
  padding: 0;
  list-style: none;
}
.stat {
  display: grid;
  justify-items: center;
  gap: var(--space-1);
  padding: var(--space-4) var(--space-2);
  border-radius: var(--radius-2);
  background: var(--color-surface);
  border: var(--border-width) solid var(--color-border);
  text-align: center;
}
.stat-n {
  font-size: var(--font-size-5);
  font-weight: 800;
  line-height: 1;
  font-variant-numeric: tabular-nums;
  color: var(--color-accent);
}
.stat-label {
  font-size: var(--font-size-1);
  color: var(--color-text-muted);
}

.section {
  display: grid;
  gap: var(--space-4);
}
.section h2 {
  margin: 0;
}
.section-head {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--space-2) var(--space-4);
}

.empty {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  padding: var(--space-4);
  border: var(--border-width) dashed var(--color-border);
  border-radius: var(--radius-2);
  color: var(--color-text-muted);
}
.empty p {
  margin: 0;
}
.empty-icon {
  font-size: var(--font-size-4);
}

/* Tiles lift a little under the pointer. */
.tile {
  position: relative;
  display: grid;
  height: 100%;
  gap: var(--space-1);
  color: var(--color-text);
  text-decoration: none;
  transition:
    transform 0.15s ease,
    box-shadow 0.15s ease,
    border-color 0.15s ease;
}
.tile:hover {
  transform: translateY(-2px);
  box-shadow: var(--shadow-1);
  border-color: var(--color-accent);
}
.tile-title {
  font-size: var(--font-size-3);
  line-height: 1.25;
}
.tile-live {
  border-left: var(--space-1) solid var(--color-live);
}
.badge-live {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
  justify-self: start;
  font-size: var(--font-size-0);
  font-weight: 800;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--color-live);
}
.tile-go {
  margin-top: var(--space-2);
  font-weight: 600;
  color: var(--color-accent);
}
.tile-result {
  grid-template-columns: auto 1fr;
  align-items: center;
  gap: var(--space-3);
}
.tile-body {
  display: grid;
  gap: var(--space-1);
  min-width: 0;
}
.leaf {
  display: grid;
  justify-items: center;
  min-width: 3.25rem;
  overflow: hidden;
  border-radius: var(--radius-2);
  border: var(--border-width) solid var(--color-border);
  background: var(--color-surface);
  text-align: center;
}
.leaf-month {
  width: 100%;
  padding: var(--space-1) 0;
  background: var(--color-accent);
  color: var(--color-accent-text);
  font-size: var(--font-size-0);
  font-weight: 700;
  text-transform: uppercase;
}
.leaf-day {
  padding: var(--space-1) var(--space-2);
  font-size: var(--font-size-4);
  font-weight: 800;
  line-height: 1.1;
}

/* How it works: three numbered steps, side by side once there's room. */
.how-steps {
  display: grid;
  gap: var(--space-4);
  margin: 0;
  padding: 0;
  list-style: none;
}
@media (min-width: 48rem) {
  .how-steps {
    grid-template-columns: repeat(3, 1fr);
  }
}
.how-step {
  display: grid;
  align-content: start;
  gap: var(--space-2);
  padding: var(--space-5);
  border-radius: var(--radius-3);
  background: var(--color-surface-2);
}
.how-n {
  display: grid;
  place-items: center;
  width: 2.5rem;
  height: 2.5rem;
  border-radius: 50%;
  background: var(--color-accent);
  color: var(--color-accent-text);
  font-size: var(--font-size-3);
  font-weight: 800;
}

/* Clubs: a badge and the name; the search shows once the list is long. */
.club-search input {
  min-width: min(100%, 16rem);
}
.club-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 15rem), 1fr));
  gap: var(--space-3);
  margin: 0;
  padding: 0;
  list-style: none;
}
.club {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  height: 100%;
  padding: var(--space-3);
  color: var(--color-text);
  text-decoration: none;
  transition:
    transform 0.15s ease,
    border-color 0.15s ease;
}
.club:hover {
  transform: translateY(-2px);
  border-color: var(--color-accent);
}
.club-badge {
  display: grid;
  flex-shrink: 0;
  place-items: center;
  width: 2.75rem;
  height: 2.75rem;
  border-radius: var(--radius-2);
  background: var(--color-accent-soft);
  color: var(--color-accent);
  font-size: var(--font-size-1);
  font-weight: 800;
  letter-spacing: 0.02em;
}
.club-name {
  min-width: 0;
  overflow-wrap: anywhere;
}

/* The closing call to action for club organisers. */
.cta {
  display: grid;
  gap: var(--space-4);
  align-items: center;
  padding: var(--space-6) var(--space-5);
  border-radius: var(--radius-3);
  background:
    radial-gradient(circle at 10% 100%, var(--color-accent-soft), transparent 55%),
    var(--color-surface);
  border: var(--border-width) solid var(--color-border);
}
@media (min-width: 48rem) {
  .cta {
    grid-template-columns: 1fr auto;
    padding: var(--space-6) var(--space-7);
  }
}
.cta h2,
.cta p {
  margin: 0;
}
.cta p {
  margin-top: var(--space-2);
  color: var(--color-text-muted);
}
.cta-actions {
  display: grid;
  gap: var(--space-2);
  justify-items: start;
}
@media (min-width: 48rem) {
  .cta-actions {
    justify-items: end;
  }
}
.cta-link {
  font-size: var(--font-size-1);
}

@media (prefers-reduced-motion: reduce) {
  .hero-car,
  .hero-road,
  .live-dot::after {
    animation: none;
  }
  .tile,
  .club {
    transition: none;
  }
  .tile:hover,
  .club:hover {
    transform: none;
  }
}
</style>
