<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- RM 2.3 backups from the old site that no club has claimed (L7, NR-12). Clubs claim theirs
     with the old cloud key; for a club that lost it, or zips with no key inside, the site admin
     gives an old club's backups to a club after checking who they are. -->
<script setup>
import { onMounted, reactive, ref } from 'vue';
import { assignOldBackups, fetchOldBackups } from '../../api/backups.js';
import { useForm } from '../../composables/useForm.js';

/** @type {import('vue').Ref<import('../../api/backups.js').OldBackupGroup[] | null>} */
const groups = ref(null);
/** @type {Record<string, string>} The club address typed for each old club. */
const slugs = reactive({});
const page = useForm();
const given = ref('');

async function load() {
  const result = await page.run(fetchOldBackups);
  if (result) groups.value = result.groups;
}
onMounted(load);

/** @param {import('../../api/backups.js').OldBackupGroup} g */
async function give(g) {
  const slug = (slugs[g.oldClubId] ?? '').trim().toLowerCase();
  if (!slug) return;
  const what = `${g.count} backups${g.clubName ? ` of ${g.clubName}` : ''}`;
  if (!window.confirm(`Give ${what} to the club at ${slug}? Its Admins and Managers can then download them.`)) {
    return;
  }
  given.value = '';
  const result = await page.run(() => assignOldBackups(g.oldClubId, slug));
  if (!result) return;
  given.value = `${result.added} backups given to ${slug}.`;
  await load();
}

/** @param {number} bytes */
const size = (bytes) => `${(bytes / 1024 ** 2).toFixed(1)} MB`;
/** @param {number} ms */
const year = (ms) => new Date(ms).getUTCFullYear();
</script>

<template>
  <section class="stack" aria-labelledby="old-backups-h" data-testid="old-backups">
    <h2 id="old-backups-h">Unclaimed backups from the old site</h2>
    <p class="muted">
      A club claims its own by entering its old RM 2.3 cloud key on its backups page. Only give
      backups to a club here once you know it's theirs: they hold members' contact details.
    </p>
    <p v-if="page.error.value" class="alert" role="alert">{{ page.error.value }}</p>
    <p v-if="given" class="muted" role="status">{{ given }}</p>
    <p v-if="groups && groups.length === 0" class="muted">Every old backup has been claimed.</p>
    <ul v-else-if="groups" class="rows">
      <li v-for="g in groups" :key="g.oldClubId" class="row">
        <span>
          <strong>{{ g.clubName || 'Unnamed club' }}</strong>
          <span class="muted">
            · {{ g.count }} backups, {{ size(g.bytes) }} · {{ year(g.firstMadeAt) }}–{{ year(g.lastMadeAt) }}
            · {{ g.hasKey ? 'claimable with its key' : 'no key inside' }}
            <template v-if="g.oldClubId"> · old id {{ g.oldClubId }}</template>
          </span>
        </span>
        <form class="row-actions" @submit.prevent="give(g)">
          <label class="visually-hidden" :for="`give-${g.oldClubId}`">Club address for {{ g.clubName || g.oldClubId }}</label>
          <input :id="`give-${g.oldClubId}`" v-model="slugs[g.oldClubId]" placeholder="club address, e.g. nwr" autocomplete="off" />
          <button class="btn" type="submit" :disabled="page.busy.value || !(slugs[g.oldClubId] ?? '').trim()">Give</button>
        </form>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.row-actions {
  display: flex;
  gap: var(--space-2);
}
</style>
