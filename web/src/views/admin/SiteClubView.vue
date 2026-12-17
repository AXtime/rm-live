<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- One club for the site admin (L25): what it is, its people, RM computers, keys, events and
     space, its history, a new web address, and the old-results switch. People, keys and
     computers change on the club's own admin page. -->
<script setup>
import { onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import { changeClubAddress, fetchSiteClub, setClubOldResults } from '../../api/siteAdmin.js';
import FormField from '../../components/FormField.vue';
import { useForm } from '../../composables/useForm.js';
import { clubState } from '../../domain/siteClubs.js';
import { formatBytes } from '../../domain/siteOverview.js';

const props = defineProps({ slug: { type: String, required: true } });

const router = useRouter();
/** @type {import('vue').Ref<import('../../api/siteAdmin.js').SiteClubDetail | null>} */
const data = ref(null);
const page = useForm();
const done = ref('');
const moving = ref(false);
const newSlug = ref('');

async function load() {
  const result = await page.run(() => fetchSiteClub(props.slug));
  if (result) data.value = result;
}
onMounted(load);

/** @param {number | null | undefined} ms */
const when = (ms) => (ms ? new Date(ms).toLocaleString() : 'never');

async function move() {
  const result = await page.run(() => changeClubAddress(props.slug, newSlug.value));
  if (!result) return;
  moving.value = false;
  // The page's own address follows the club; the new one is shown once it loads.
  router.replace(`/admin/clubs/${result.club.slug}`);
}

/** @param {boolean} shown */
async function setOld(shown) {
  done.value = '';
  if (await page.run(() => setClubOldResults(props.slug, shown))) {
    done.value = shown ? 'Its old results are shown.' : 'Its old results are hidden.';
    await load();
  }
}
</script>

<template>
  <section class="stack" aria-labelledby="club-h" data-testid="site-club">
    <p><RouterLink to="/admin/clubs">← All clubs</RouterLink></p>
    <p v-if="page.error.value" class="alert" role="alert">{{ page.error.value }}</p>
    <p v-if="done" class="muted" role="status">{{ done }}</p>

    <template v-if="data">
      <div class="card stack">
        <h2 id="club-h">{{ data.club.name }}</h2>
        <dl class="facts">
          <dt>Address</dt>
          <dd>
            {{ data.club.slug }}
            <template v-if="data.oldSlugs.length">
              <span class="muted"> · before: {{ data.oldSlugs.join(', ') }} (they redirect here)</span>
            </template>
          </dd>
          <dt>Short name</dt>
          <dd>{{ data.club.shortName }}</dd>
          <dt>State</dt>
          <dd>{{ clubState(data.club) }}</dd>
          <dt>Website</dt>
          <dd>{{ data.club.website || '—' }}</dd>
          <dt>Time zone</dt>
          <dd>{{ data.club.timeZone }}</dd>
          <dt>Created</dt>
          <dd>
            {{ when(data.club.createdAt) }}
            <template v-if="data.createdByName"> by {{ data.createdByName }}</template>
            <template v-if="data.oldSite"> · came from the old site</template>
          </dd>
          <dt>RM</dt>
          <dd>{{ data.rmVersion ?? '—' }}, last sent {{ when(data.rmSeenAt) }}</dd>
          <dt>Events</dt>
          <dd>
            {{ data.events }}<template v-if="data.importedEvents"> ({{ data.importedEvents }} from the old site)</template>
            <template v-if="data.lastEvent"> · last: {{ data.lastEvent.name }}, {{ data.lastEvent.date }}</template>
          </dd>
          <dt>Space</dt>
          <dd>
            Backups {{ formatBytes(data.backupBytes) }} ({{ data.backups }}) · photos
            {{ formatBytes(data.photoBytes) }} · photo backups {{ formatBytes(data.photoBackupBytes) }}
          </dd>
        </dl>
        <div class="row-actions">
          <a v-if="data.club.status === 'active'" class="btn" :href="data.adminUrl">Open its admin page</a>
          <button
            v-if="!data.club.unclaimed"
            class="btn"
            type="button"
            :disabled="page.busy.value"
            @click="moving = !moving"
          >
            Change web address
          </button>
        </div>
        <form v-if="moving" class="stack" @submit.prevent="move">
          <p class="muted">
            The old address keeps sending people to the new one and stays this club's. RM keeps
            working without a change. The club's Admins are emailed.
          </p>
          <FormField
            v-model="newSlug"
            label="New address"
            hint="3 to 30 letters, digits and single hyphens"
            autocomplete="off"
            :error="page.fields.value.slug"
            required
          />
          <div class="form-actions">
            <button class="btn btn-primary" type="submit" :disabled="page.busy.value">Move</button>
            <button class="btn" type="button" @click="moving = false">Cancel</button>
          </div>
        </form>
      </div>

      <section v-if="data.importedEvents && !data.club.unclaimed" class="card stack" aria-labelledby="old-h">
        <h3 id="old-h">Results from the old site</h3>
        <p class="muted">
          {{ data.club.oldResultsShown ? 'Shown on its pages.' : 'Hidden.' }} Its Admins can change
          this too.
        </p>
        <div class="row-actions">
          <button class="btn" type="button" :disabled="page.busy.value" @click="setOld(!data.club.oldResultsShown)">
            {{ data.club.oldResultsShown ? 'Hide them' : 'Show them' }}
          </button>
        </div>
      </section>

      <section class="card stack" aria-labelledby="people-h">
        <h3 id="people-h">People</h3>
        <p v-if="!data.people.length" class="muted">Nobody runs this club on RM Live.</p>
        <ul class="rows">
          <li v-for="p in data.people" :key="p.userId">
            <RouterLink :to="`/admin/accounts/${p.userId}`">{{ p.name }}</RouterLink>
            <span class="muted"> {{ p.email }}</span> · {{ p.role }}
          </li>
        </ul>
      </section>

      <section class="card stack" aria-labelledby="rm-h">
        <h3 id="rm-h">RM computers and keys</h3>
        <p v-if="!data.computers.length" class="muted">No computer connected.</p>
        <ul class="rows">
          <li v-for="c in data.computers" :key="c.id">
            {{ c.name }} <span class="muted">· RM {{ c.rmVersion }} · last seen {{ when(c.lastSeenAt) }}</span>
          </li>
        </ul>
        <ul class="rows">
          <li v-for="k in data.keys" :key="k.id">
            {{ k.kind === 'rm3' ? 'RM 3 key' : 'RM 2.3 cloud key' }} {{ k.prefix }}…
            <span class="muted">· made {{ when(k.createdAt) }} · last used {{ when(k.lastUsedAt) }}</span>
          </li>
        </ul>
      </section>

      <section class="card stack" aria-labelledby="club-history-h">
        <h3 id="club-history-h">History</h3>
        <p v-if="!data.history.length" class="muted">Nothing yet.</p>
        <ul class="rows">
          <li v-for="e in data.history" :key="e.id">
            <span class="muted">{{ new Date(e.createdAt).toLocaleString() }} ·</span>
            {{ e.action }} · {{ e.userName ?? 'RM or the system' }}
          </li>
        </ul>
      </section>
    </template>
  </section>
</template>

<style scoped>
.facts {
  display: grid;
  grid-template-columns: max-content 1fr;
  gap: var(--space-1) var(--space-3);
  margin: 0;
}
.facts dt {
  font-weight: 600;
}
.facts dd {
  margin: 0;
}
</style>
