<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- /results: posted results reports (PB-07). On the platform, the latest from every club; on a
     club's address, that club's, one season at a time (`?season=`), so every sheet can be reached
     however many the club posted. -->
<script setup>
import { onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { recentResults } from '../../api/live.js';
import { listReportSeasons, listSeasonReports } from '../../api/reports.js';
import PageHeader from '../../components/PageHeader.vue';
import { useSiteStore } from '../../stores/site.js';

const site = useSiteStore();
const route = useRoute();
const router = useRouter();
const isClub = site.kind === 'club';
/** @type {import('vue').Ref<(import('../../api/reports.js').ReportSummary & { club?: { name: string }, url?: string })[]>} */
const reports = ref([]);
/** On a club's address: every season with sheets, so all of them can be reached. */
/** @type {import('vue').Ref<{ season: string, reports: number }[]>} */
const seasons = ref([]);
const season = ref('');
const status = ref('loading');

/** One season's sheets, all of them. @param {string} s */
async function loadSeason(s) {
  status.value = 'loading';
  try {
    const { reports: list } = await listSeasonReports(s);
    if (season.value !== s) return;
    reports.value = list;
    status.value = 'ready';
  } catch {
    if (season.value === s) status.value = 'error';
  }
}

/** The season the address asks for, else the latest. */
function askedSeason() {
  const asked = String(route.query.season ?? '');
  return seasons.value.some((s) => s.season === asked) ? asked : (seasons.value[0]?.season ?? '');
}

onMounted(async () => {
  try {
    if (!isClub) {
      reports.value = (await recentResults()).reports;
      status.value = 'ready';
      return;
    }
    seasons.value = (await listReportSeasons()).seasons;
    season.value = askedSeason();
    if (season.value) await loadSeason(season.value);
    else status.value = 'ready';
  } catch {
    status.value = 'error';
  }
});

// The season is in the address, so the archive's links and the back button land on it; a link
// to /results while the page is open (the page stays) shows the season it asks for.
watch(season, (s) => {
  if (s && s !== String(route.query.season ?? '')) {
    router.replace({ query: { ...route.query, season: s } });
  }
});
watch(
  () => route.query.season,
  () => {
    if (!isClub || !seasons.value.length) return;
    const s = askedSeason();
    if (s !== season.value) {
      season.value = s;
      loadSeason(s);
    }
  },
);

/** Picked in the list: load it (the address follows). @param {Event} e */
function pick(e) {
  loadSeason(/** @type {HTMLSelectElement} */ (e.target).value);
}

/** @param {number} ms */
const when = (ms) => new Date(ms).toLocaleDateString();

</script>

<template>
  <section class="stack" data-testid="results-list">
    <PageHeader
      title="Posted results"
      :description="isClub ? `Results sheets ${site.club?.name ?? 'the club'} posted from AXti.me RM` : 'The latest results sheets clubs posted'"
    />
    <label v-if="seasons.length > 1" class="season-pick">
      <span>Season</span>
      <select v-model="season" data-testid="results-season" @change="pick">
        <option v-for="s in seasons" :key="s.season" :value="s.season">
          {{ s.season }} ({{ s.reports }} {{ s.reports === 1 ? 'sheet' : 'sheets' }})
        </option>
      </select>
    </label>
    <p v-if="status === 'loading'" class="muted">Loading…</p>
    <p v-else-if="status === 'error'" class="alert" role="alert">The results can't be loaded right now.</p>
    <p v-else-if="!reports.length" class="muted">No results have been posted yet.</p>
    <table v-else class="results">
      <thead>
        <tr>
          <th scope="col">Event</th>
          <th v-if="!isClub" scope="col">Club</th>
          <th scope="col">Date</th>
          <th scope="col">Posted</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="r in reports" :key="r.id">
          <td>
            <RouterLink v-if="isClub" :to="`/results/${r.id}`">{{ r.name || `${r.season} #${r.eventNumber}` }}</RouterLink>
            <a v-else :href="r.url">{{ r.name || `${r.season} #${r.eventNumber}` }}</a>
          </td>
          <td v-if="!isClub">{{ r.club?.name }}</td>
          <td>{{ r.eventDate }}</td>
          <td>{{ when(r.postedAt) }}</td>
        </tr>
      </tbody>
    </table>
  </section>
</template>

<style scoped>
.season-pick {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  font-weight: 600;
}
.results {
  width: 100%;
  border-collapse: collapse;
}
.results th,
.results td {
  padding: var(--space-2);
  border-bottom: var(--border-width) solid var(--color-border-subtle);
  text-align: start;
}
</style>
