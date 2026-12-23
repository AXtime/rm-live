<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- The site admin's Overview (L23): what needs doing first, then how big the site is and how
     the server is. -->
<script setup>
import { computed, onMounted, ref } from 'vue';
import { fetchSiteOverview } from '../../api/siteAdmin.js';
import { useForm } from '../../composables/useForm.js';
import { publishedCommit } from '../../domain/publishedCommit.js';
import { formatBytes, formatUptime, todoItems } from '../../domain/siteOverview.js';
import { useSiteStore } from '../../stores/site.js';

/** @type {import('vue').Ref<import('../../api/siteAdmin.js').SiteOverview | null>} */
const overview = ref(null);
const page = useForm();
const site = useSiteStore();

onMounted(async () => {
  const result = await page.run(fetchSiteOverview);
  if (result) overview.value = result;
});

const todo = computed(() => (overview.value ? todoItems(overview.value, Date.now()) : []));

// The version from this answer, not the site store's: the page may have been open since before a
// deploy.
const commit = computed(() =>
  overview.value && site.source
    ? publishedCommit({ url: site.source.url, version: overview.value.server.version })
    : null,
);

/** @param {number | null | undefined} ms */
const when = (ms) => (ms ? new Date(ms).toLocaleString() : 'never');

const lastNightly = computed(() => {
  const run = overview.value?.server.lastNightly;
  if (!overview.value?.server.nightly) return 'Off (files are on this server’s disk)';
  if (!run) return 'Not run yet';
  return `${when(run.startedAt)}: ${run.problems.length ? 'needs a look' : 'all well'}`;
});
</script>

<template>
  <div class="stack" data-testid="site-overview">
    <p v-if="page.error.value" class="alert" role="alert">{{ page.error.value }}</p>
    <template v-if="overview">
      <section class="card stack" aria-labelledby="todo-h" data-testid="site-todo">
        <h2 id="todo-h">To do</h2>
        <p v-if="!todo.length" class="muted">Nothing needs you right now.</p>
        <ul v-else class="rows">
          <li v-for="item in todo" :key="item.text" :class="{ urgent: item.urgent }">
            <RouterLink v-if="item.to" :to="item.to">{{ item.text }}</RouterLink>
            <template v-else>{{ item.text }}</template>
          </li>
        </ul>
      </section>

      <div class="panels">
        <section class="card stack" aria-labelledby="numbers-h">
          <h2 id="numbers-h">Clubs and accounts</h2>
          <dl class="facts" data-testid="site-numbers">
            <dt>Clubs live</dt>
            <dd>{{ overview.clubs.active }}</dd>
            <dt>Waiting for approval</dt>
            <dd>{{ overview.clubs.pending }}</dd>
            <dt>From the old site, not claimed</dt>
            <dd>{{ overview.clubs.unclaimed }}</dd>
            <dt>Suspended</dt>
            <dd>{{ overview.clubs.suspended }}</dd>
            <dt>Accounts</dt>
            <dd>{{ overview.accounts.total }} ({{ overview.accounts.confirmed }} confirmed)</dd>
            <dt>Old-site accounts not taken back</dt>
            <dd>{{ overview.accounts.oldSiteWaiting }}</dd>
            <dt>Site admins</dt>
            <dd>{{ overview.accounts.siteAdmins }}</dd>
            <dt>Disabled accounts</dt>
            <dd>{{ overview.accounts.disabled }}</dd>
            <dt>Events</dt>
            <dd>{{ overview.data.events }}</dd>
            <dt>Cloud backups</dt>
            <dd>{{ formatBytes(overview.data.backupBytes) }}</dd>
            <dt>Photos</dt>
            <dd>{{ formatBytes(overview.data.photoBytes) }}</dd>
            <dt>Photo backups</dt>
            <dd>{{ formatBytes(overview.data.photoBackupBytes) }}</dd>
          </dl>
        </section>

        <section class="card stack" aria-labelledby="server-h">
          <h2 id="server-h">Server</h2>
          <dl class="facts" data-testid="site-server">
            <dt>Version</dt>
            <dd>RM Live {{ overview.server.version }} on Node {{ overview.server.node }}</dd>
            <template v-if="commit">
              <dt>Published commit</dt>
              <dd>
                <a :href="commit.commitUrl" rel="noopener" data-testid="published-commit">{{ commit.sha }}</a>
                ·
                <a :href="commit.compareUrl" rel="noopener" data-testid="compare-main">Compare with main</a>
              </dd>
            </template>
            <dt>Running for</dt>
            <dd>{{ formatUptime(overview.server.uptimeSec) }}</dd>
            <dt>Database</dt>
            <dd>
              {{ formatBytes(overview.server.dbBytes) }}
              <template v-if="overview.server.walBytes">+ {{ formatBytes(overview.server.walBytes) }} log</template>
              · schema {{ overview.server.schemaVersion ?? '—' }}
            </dd>
            <dt>Disk free</dt>
            <dd>{{ formatBytes(overview.server.diskFreeBytes) }}</dd>
            <dt>Files</dt>
            <dd>{{ overview.server.storage === 's3' ? 'Bucket' : 'This server’s disk' }}</dd>
            <dt>Photos</dt>
            <dd>{{ overview.server.photos ? 'On' : 'Off' }}</dd>
            <dt>Email</dt>
            <dd>{{ overview.server.mail === 'ses' ? 'Amazon SES' : 'Mail folder only' }}</dd>
            <dt>Nightly jobs</dt>
            <dd>{{ lastNightly }}</dd>
            <template v-if="overview.server.lastCopy">
              <dt>Last database copy</dt>
              <dd>{{ when(overview.server.lastCopy.startedAt) }} ({{ formatBytes(overview.server.lastCopy.copyBytes) }})</dd>
            </template>
          </dl>
        </section>
      </div>
    </template>
  </div>
</template>

<style scoped>
.facts {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: var(--space-1) var(--space-3);
  margin: 0;
}
.facts dt {
  color: var(--color-text-muted);
}
.facts dd {
  margin: 0;
  text-align: end;
}
.urgent {
  color: var(--color-danger);
  font-weight: var(--font-weight-bold);
}
</style>
