<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- The site admin's Storage tab (L26): space in all and per club against the photo quotas, the
     nightly database copies, files waiting to be removed (with Try now), and which clubs show
     results from the old site. Read only, except Try now. -->
<script setup>
import { onMounted, ref } from 'vue';
import { fetchSiteStorage, retryRemovals } from '../../api/siteAdmin.js';
import { useForm } from '../../composables/useForm.js';
import { clubState } from '../../domain/siteClubs.js';
import { formatBytes } from '../../domain/siteOverview.js';

/** @type {import('vue').Ref<import('../../api/siteAdmin.js').SiteStorage | null>} */
const data = ref(null);
const page = useForm();
const done = ref('');

async function load() {
  const result = await page.run(fetchSiteStorage);
  if (result) data.value = result;
}
onMounted(load);

/** @param {number | null | undefined} ms */
const when = (ms) => (ms ? new Date(ms).toLocaleString() : 'never');
/** @param {number} used @param {number | null} quota */
const share = (used, quota) => (quota ? `${Math.round((used / quota) * 100)}%` : '');

async function retry() {
  done.value = '';
  const result = await page.run(retryRemovals);
  if (!result) return;
  done.value = `Removed ${result.removed}; ${result.waiting} still waiting.`;
  await load();
}
</script>

<template>
  <section class="stack" aria-labelledby="storage-h" data-testid="site-storage">
    <h2 id="storage-h">Space</h2>
    <p v-if="page.error.value" class="alert" role="alert">{{ page.error.value }}</p>
    <template v-if="data">
      <p>
        Cloud backups {{ formatBytes(data.totals.backupBytes) }} ({{ data.totals.backups }}) ·
        photos {{ formatBytes(data.totals.photoBytes) }} · photo backups
        {{ formatBytes(data.totals.photoBackupBytes) }}
      </p>
      <p class="muted">
        Each club may keep {{ formatBytes(data.quotas.photoBytes) }} of photos<template
          v-if="data.quotas.photoBackupBytes"> and {{ formatBytes(data.quotas.photoBackupBytes) }} of photo backups</template>.
      </p>
      <div v-if="data.clubs.length" class="table-wrap">
        <table class="space">
          <thead>
            <tr>
              <th scope="col">Club</th>
              <th scope="col">Backups</th>
              <th scope="col">Photos</th>
              <th scope="col">Photo backups</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="c in data.clubs" :key="c.slug">
              <th scope="row">
                <RouterLink :to="`/admin/clubs/${c.slug}`">{{ c.name }}</RouterLink>
                <span v-if="c.status !== 'active'" class="muted"> ({{ clubState(c) }})</span>
              </th>
              <td>{{ formatBytes(c.backupBytes) }} ({{ c.backups }})</td>
              <td>
                {{ formatBytes(c.photoBytes) }}
                <span class="muted">{{ share(c.photoBytes, data.quotas.photoBytes) }}</span>
              </td>
              <td>
                {{ formatBytes(c.photoBackupBytes) }}
                <span class="muted">{{ share(c.photoBackupBytes, data.quotas.photoBackupBytes) }}</span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p v-else class="muted">No club has stored anything yet.</p>

      <h3>Nightly database copies</h3>
      <p class="muted">Daily copies are kept {{ data.copies.keepDays }} days, and the one from the 1st of each month for a year.</p>
      <p v-if="!data.copies.runs.length" class="muted">No nightly run recorded yet.</p>
      <ul class="rows">
        <li v-for="r in data.copies.runs" :key="r.startedAt">
          {{ when(r.startedAt) }} ·
          <template v-if="r.copied">copied ({{ formatBytes(r.copyBytes ?? 0) }})</template>
          <strong v-else>no copy</strong>
          <template v-if="r.problems.length"> · <strong>{{ r.problems.join('; ') }}</strong></template>
        </li>
      </ul>

      <h3>Files waiting to be removed</h3>
      <p v-if="done" class="muted" role="status">{{ done }}</p>
      <p>
        {{ data.removals.count }} waiting<template v-if="data.removals.oldestAt">, the oldest since
          {{ when(data.removals.oldestAt) }}</template>. They're tried again every night.
      </p>
      <div v-if="data.removals.count" class="form-actions">
        <button class="btn" type="button" :disabled="page.busy.value" @click="retry">Try now</button>
      </div>

      <h3>Results from the old site and hidden events</h3>
      <p v-if="!data.visibility.length" class="muted">No club has old-site events or hidden events.</p>
      <ul class="rows">
        <li v-for="c in data.visibility" :key="c.slug">
          <RouterLink :to="`/admin/clubs/${c.slug}`">{{ c.name }}</RouterLink>
          <template v-if="c.importedEvents">
            · {{ c.importedEvents }} from the old site,
            {{ c.unclaimed ? 'not claimed yet' : c.oldResultsShown ? 'shown' : 'hidden' }}
          </template>
          <template v-if="c.hiddenEvents"> · {{ c.hiddenEvents }} hidden by the club</template>
        </li>
      </ul>
    </template>
  </section>
</template>

<style scoped>
.table-wrap {
  overflow-x: auto;
}
.space {
  border-collapse: collapse;
}
.space th,
.space td {
  padding: var(--space-1) var(--space-2);
  text-align: left;
}
</style>
