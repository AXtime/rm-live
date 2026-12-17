<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- The whole history (L9): every club's changes and the site admin's, newest first. A deleted
     account's entries show "deleted account" as who did it (L24). Filters by club, account, kind
     of action and dates, and links to the club and account pages (L27). -->
<script setup>
import { onMounted, reactive, ref } from 'vue';
import { fetchSiteAudit } from '../../api/siteAdmin.js';
import { useForm } from '../../composables/useForm.js';

/** @type {import('vue').Ref<import('../../api/siteAdmin.js').SiteAuditEntry[]>} */
const entries = ref([]);
const more = ref(false);
const page = useForm();
const filter = reactive({ club: '', account: '', group: '', from: '', to: '' });

const GROUPS = [
  { id: '', label: 'Everything' },
  { id: 'clubs', label: 'Clubs' },
  { id: 'people', label: 'People and invitations' },
  { id: 'accounts', label: 'Accounts' },
  { id: 'keys', label: 'Keys and computers' },
  { id: 'data', label: 'Events, results, photos, backups' },
  { id: 'mail', label: 'News emails' },
];

/** @returns {import('../../api/siteAdmin.js').AuditFilter} */
function current() {
  return {
    club: filter.club.trim().toLowerCase() || undefined,
    account: filter.account ? Number(filter.account) : undefined,
    group: filter.group || undefined,
    from: filter.from || undefined,
    to: filter.to || undefined,
  };
}

/** @param {number} [before] */
async function load(before) {
  const result = await page.run(() => fetchSiteAudit(before, current()));
  if (!result) return;
  entries.value = before ? [...entries.value, ...result.entries] : result.entries;
  more.value = result.entries.length === 100;
}
onMounted(() => load());

/** @param {{ club?: string, account?: number }} only */
function narrow(only) {
  if (only.club) filter.club = only.club;
  if (only.account) filter.account = String(only.account);
  load();
}

function clear() {
  Object.assign(filter, { club: '', account: '', group: '', from: '', to: '' });
  load();
}

/** @param {Record<string, any>} d */
function detail(d) {
  return Object.entries(d)
    .filter(([k, v]) => k !== 'actor' && v !== null && v !== '' && typeof v !== 'object')
    .map(([k, v]) => `${k}: ${v}`)
    .join(' · ');
}
</script>

<template>
  <section class="stack" aria-labelledby="site-history-h" data-testid="site-history">
    <h2 id="site-history-h">History</h2>
    <form class="filters" @submit.prevent="load()">
      <div class="field">
        <label for="h-club">Club address</label>
        <input id="h-club" v-model="filter.club" autocomplete="off" />
      </div>
      <div class="field">
        <label for="h-account">Account number</label>
        <input id="h-account" v-model="filter.account" inputmode="numeric" autocomplete="off" />
      </div>
      <div class="field">
        <label for="h-group">What</label>
        <select id="h-group" v-model="filter.group">
          <option v-for="g in GROUPS" :key="g.id" :value="g.id">{{ g.label }}</option>
        </select>
      </div>
      <div class="field">
        <label for="h-from">From</label>
        <input id="h-from" v-model="filter.from" type="date" />
      </div>
      <div class="field">
        <label for="h-to">To</label>
        <input id="h-to" v-model="filter.to" type="date" />
      </div>
      <div class="form-actions">
        <button class="btn btn-primary" type="submit" :disabled="page.busy.value">Show</button>
        <button class="btn" type="button" :disabled="page.busy.value" @click="clear">Clear</button>
      </div>
    </form>
    <p v-if="page.error.value" class="alert" role="alert">{{ page.error.value }}</p>
    <p v-if="!page.busy.value && !entries.length" class="muted">Nothing matches.</p>
    <ul class="rows">
      <li v-for="e in entries" :key="e.id">
        <span class="muted">{{ new Date(e.createdAt).toLocaleString() }} ·</span>
        <strong>{{ e.action }}</strong>
        <template v-if="e.clubSlug">
          ·
          <RouterLink :to="`/admin/clubs/${e.clubSlug}`">{{ e.clubSlug }}</RouterLink>
          <button class="btn-link" type="button" @click="narrow({ club: e.clubSlug })">only this club</button>
        </template>
        ·
        <template v-if="e.userId">
          <RouterLink :to="`/admin/accounts/${e.userId}`">{{ e.userName }}</RouterLink>
          <button class="btn-link" type="button" @click="narrow({ account: e.userId })">only this account</button>
        </template>
        <template v-else>{{ e.userName ?? 'RM or the system' }}</template>
        <template v-if="e.ip"> · {{ e.ip }}</template>
        <br />
        <span class="muted">{{ detail(e.detail) }}</span>
      </li>
    </ul>
    <button v-if="more" class="btn" type="button" :disabled="page.busy.value" @click="load(entries.at(-1)?.id)">Older</button>
  </section>
</template>

<style scoped>
.filters {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-3);
  align-items: flex-end;
}
.field {
  display: grid;
  gap: var(--space-1);
}
.field label {
  font-weight: 600;
}
</style>
