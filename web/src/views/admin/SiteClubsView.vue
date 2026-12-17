<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- Every club (L9): status, the RM version that last sent to it, counts; suspend, reactivate,
     merge a duplicate into another club, and delete a suspended one. Tabs by state and a page
     per club (L25). -->
<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue';
import {
  deleteClub,
  fetchMergePreview,
  fetchSiteClubs,
  mergeClub,
  setClubStatus,
} from '../../api/siteAdmin.js';
import { useForm } from '../../composables/useForm.js';
import { CLUB_FILTERS, clubState, countClubs, filterClubs } from '../../domain/siteClubs.js';

/** @type {import('vue').Ref<import('../../api/siteAdmin.js').SiteClub[]>} */
const clubs = ref([]);
const page = useForm();
const filter = ref('');
const note = ref('');
/** The club being merged or deleted, and what was typed to confirm it. */
const pending = reactive({ slug: '', action: /** @type {'' | 'merge' | 'delete'} */ (''), into: '', confirm: '' });

/** @type {import('vue').Ref<import('../../domain/siteClubs.js').ClubFilter>} */
const kind = ref('active');
const shown = computed(() => filterClubs(clubs.value, kind.value, filter.value));
const counts = computed(() => countClubs(clubs.value));

/** Both sides of the merge being set up (L25b), so it's clear what moves where. */
/** @type {import('vue').Ref<{ from: import('../../api/siteAdmin.js').MergeSide, into: import('../../api/siteAdmin.js').MergeSide } | null>} */
const preview = ref(null);
watch(
  () => [pending.action, pending.slug, pending.into],
  async () => {
    preview.value = null;
    if (pending.action !== 'merge' || !pending.into) return;
    const from = pending.slug;
    const want = pending.into;
    const result = await fetchMergePreview(from, want).catch(() => null);
    // A slower answer for an earlier pair must not land on the merge set up now.
    if (pending.action === 'merge' && pending.slug === from && pending.into === want) {
      preview.value = result;
    }
  },
);
/** @param {number} bytes */
const size = (bytes) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;

async function load() {
  const result = await page.run(fetchSiteClubs);
  if (result) clubs.value = result.clubs;
}
onMounted(load);

/** @param {number | null} ms */
const when = (ms) => (ms ? new Date(ms).toLocaleDateString() : 'never');
/** @param {number} bytes */
const mb = (bytes) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;

/** @param {import('../../api/siteAdmin.js').SiteClub} c */
async function toggle(c) {
  const next = c.status === 'suspended' ? 'active' : 'suspended';
  if (next === 'suspended' && !window.confirm(`Suspend ${c.name}? Its pages go offline and RM can't send to it. Its Admins are emailed.`)) return;
  note.value = '';
  if (await page.run(() => setClubStatus(c.slug, next))) await load();
}

/** @param {string} slug @param {'merge' | 'delete'} action */
function start(slug, action) {
  Object.assign(pending, { slug, action, into: '', confirm: '' });
  note.value = '';
  page.fields.value = {};
}

async function finish() {
  const { slug, action, into, confirm } = pending;
  const result = await page.run(() =>
    action === 'merge' ? mergeClub(slug, into, confirm) : deleteClub(slug, confirm),
  );
  // A delete answers 204, which arrives as null; only undefined means it failed.
  if (result === undefined) return;
  note.value =
    action === 'merge' && result
      ? `Merged ${slug} into ${into}: ${result.people} people, ${result.events} events, ${result.reports} posted results and ${result.backups} backups moved; ${result.dropped} duplicates dropped.`
      : `Deleted ${slug}.`;
  pending.action = '';
  await load();
}
</script>

<template>
  <section class="stack" aria-labelledby="site-clubs-h" data-testid="site-clubs">
    <h2 id="site-clubs-h">Clubs</h2>
    <p v-if="page.error.value" class="alert" role="alert">{{ page.error.value }}</p>
    <p v-if="note" class="muted" role="status">{{ note }}</p>
    <div class="filters">
      <button
        v-for="f in CLUB_FILTERS"
        :key="f.id"
        class="btn"
        :class="{ 'btn-primary': kind === f.id }"
        type="button"
        :aria-pressed="kind === f.id"
        @click="kind = f.id"
      >
        {{ f.label }} ({{ counts[f.id] }})
      </button>
    </div>
    <div class="field">
      <label for="club-filter">Find a club</label>
      <input id="club-filter" v-model="filter" type="search" autocomplete="off" />
    </div>
    <p v-if="clubs.length && !shown.length" class="muted">No club here.</p>
    <ul class="rows">
      <li v-for="c in shown" :key="c.slug" class="stack">
        <div class="row">
          <span>
            <RouterLink :to="`/admin/clubs/${c.slug}`"><strong>{{ c.name }}</strong></RouterLink>
            <span class="muted">({{ c.slug }})</span>
            <template v-if="c.status !== 'active'"> · <strong>{{ clubState(c) }}</strong></template>
            <br />
            <span class="muted">
              RM {{ c.rmVersion ?? '—' }}, last sent {{ when(c.rmSeenAt) }} · {{ c.people }} people ·
              {{ c.events }} events · {{ c.reports }} posted · {{ c.backups }} backups ({{ mb(c.backupBytes) }})
            </span>
          </span>
          <span class="row-actions">
            <a v-if="c.status === 'active'" class="btn" :href="c.adminUrl">Open</a>
            <button v-if="c.status !== 'pending'" class="btn" type="button" :disabled="page.busy.value" @click="toggle(c)">
              {{ c.status === 'suspended' ? 'Reactivate' : 'Suspend' }}
            </button>
            <button class="btn" type="button" :disabled="page.busy.value" @click="start(c.slug, 'merge')">Merge…</button>
            <button v-if="c.status === 'suspended' || c.unclaimed" class="btn" type="button" :disabled="page.busy.value" @click="start(c.slug, 'delete')">Delete…</button>
          </span>
        </div>
        <form v-if="pending.slug === c.slug && pending.action" class="card stack" @submit.prevent="finish">
          <template v-if="pending.action === 'merge'">
            <p>
              Merge {{ c.name }} into another club. Its people, events, posted results, backups and
              history move there; where both have the same one, the other club's copy is kept.
              {{ c.slug }} is then deleted, and its address can't be registered again.
            </p>
            <div class="field" :class="{ 'field-invalid': page.fields.value.into }">
              <label :for="`into-${c.slug}`">Merge into</label>
              <select :id="`into-${c.slug}`" v-model="pending.into" required>
                <option value="" disabled>Choose a club</option>
                <option v-for="o in clubs.filter((x) => x.slug !== c.slug)" :key="o.slug" :value="o.slug">{{ o.name }} ({{ o.slug }})</option>
              </select>
              <p v-if="page.fields.value.into" class="field-error">{{ page.fields.value.into }}</p>
            </div>
            <table v-if="preview" class="preview">
              <caption class="muted">What each club has now</caption>
              <thead>
                <tr><th scope="col"></th><th scope="col">{{ preview.from.slug }} (goes)</th><th scope="col">{{ preview.into.slug }} (kept)</th></tr>
              </thead>
              <tbody>
                <tr><th scope="row">People</th><td>{{ preview.from.people }}</td><td>{{ preview.into.people }}</td></tr>
                <tr><th scope="row">Events</th><td>{{ preview.from.events }}</td><td>{{ preview.into.events }}</td></tr>
                <tr><th scope="row">Posted results</th><td>{{ preview.from.reports }}</td><td>{{ preview.into.reports }}</td></tr>
                <tr><th scope="row">Backups</th><td>{{ preview.from.backups }} ({{ size(preview.from.backupBytes) }})</td><td>{{ preview.into.backups }} ({{ size(preview.into.backupBytes) }})</td></tr>
                <tr><th scope="row">Photos</th><td>{{ size(preview.from.photoBytes) }}</td><td>{{ size(preview.into.photoBytes) }}</td></tr>
              </tbody>
            </table>
          </template>
          <p v-else>
            Delete {{ c.name }} and everything it has: people's roles, events, posted results,
            backups and keys. This can't be undone.
          </p>
          <div class="field" :class="{ 'field-invalid': page.fields.value.confirm }">
            <label :for="`confirm-${c.slug}`">Type {{ c.slug }} to confirm</label>
            <input :id="`confirm-${c.slug}`" v-model="pending.confirm" autocomplete="off" required />
            <p v-if="page.fields.value.confirm" class="field-error">{{ page.fields.value.confirm }}</p>
          </div>
          <div class="form-actions">
            <button class="btn btn-primary" type="submit" :disabled="page.busy.value || pending.confirm !== c.slug">
              {{ pending.action === 'merge' ? 'Merge' : 'Delete' }}
            </button>
            <button class="btn" type="button" @click="pending.action = ''">Cancel</button>
          </div>
        </form>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.preview {
  border-collapse: collapse;
}
.preview th,
.preview td {
  padding: var(--space-1) var(--space-2);
  text-align: left;
}
.filters {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}
.field {
  display: grid;
  gap: var(--space-1);
}
.field label {
  font-weight: 600;
}
</style>
