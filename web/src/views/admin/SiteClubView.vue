<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- One club for the site admin (L25): what it is, its people, RM computers, keys, events and
     space, its history, a new web address, and the old-results switch. L25b: add an Admin by
     email, remove someone, stop a leaked key working. -->
<script setup>
import { onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import {
  addClubAdmin,
  changeClubAddress,
  fetchSiteClub,
  removeClubPerson,
  revokeClubKey,
  setClubOldResults,
} from '../../api/siteAdmin.js';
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
const adding = ref(false);
const adminEmail = ref('');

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

/** @param {() => Promise<unknown>} action @param {string} message */
async function act(action, message) {
  done.value = '';
  if ((await page.run(action)) === undefined) return;
  done.value = message;
  await load();
}

function addAdmin() {
  const email = adminEmail.value.trim().toLowerCase();
  act(
    () => addClubAdmin(props.slug, email),
    `An Admin invitation went to ${email}. They become an Admin when they follow its link; the club's Admins were told.`,
  ).then(() => {
    if (!page.error.value && !Object.keys(page.fields.value).length) {
      adding.value = false;
      adminEmail.value = '';
    }
  });
}

/** @param {{ userId: number, name: string, role: string }} p */
function remove(p) {
  if (!data.value) return;
  const last = p.role === 'admin' && data.value.people.filter((x) => x.role === 'admin').length === 1;
  const question = last
    ? `${p.name} is the club's last Admin. Remove them anyway? Nobody can run the club until you add an Admin.`
    : `Remove ${p.name} from ${data.value.club.name}? They and the club's Admins are told.`;
  if (!window.confirm(question)) return;
  act(() => removeClubPerson(props.slug, p.userId, last), `${p.name} was removed.`);
}

/** @param {{ kind: string, prefix: string }} k */
function revoke(k) {
  if (!window.confirm(`Stop key ${k.prefix}… working now? RM can't send until the club makes a new key and connects again.`)) return;
  act(() => revokeClubKey(props.slug, k.kind), `Key ${k.prefix}… no longer works.`);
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
          <li v-for="p in data.people" :key="p.userId" class="row">
            <span>
              <RouterLink :to="`/admin/accounts/${p.userId}`">{{ p.name }}</RouterLink>
              <span class="muted"> {{ p.email }}</span> · {{ p.role }}
            </span>
            <button class="btn" type="button" :disabled="page.busy.value" @click="remove(p)">Remove</button>
          </li>
        </ul>
        <div v-if="data.club.status === 'active' && !adding" class="form-actions">
          <button class="btn" type="button" @click="adding = true">Add an Admin…</button>
        </div>
        <form v-if="adding" class="stack" @submit.prevent="addAdmin">
          <p class="muted">
            For a club whose Admins are gone, or a handover you've checked. They get an Admin
            invitation and become an Admin only when they follow its link, which proves the
            address is theirs. The club's Admins are told.
          </p>
          <FormField
            v-model="adminEmail"
            label="Their email address"
            type="email"
            autocomplete="off"
            :error="page.fields.value.email"
            required
          />
          <div class="form-actions">
            <button class="btn btn-primary" type="submit" :disabled="page.busy.value">Send the invitation</button>
            <button class="btn" type="button" @click="adding = false">Cancel</button>
          </div>
        </form>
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
          <li v-for="k in data.keys" :key="k.id" class="row">
            <span>
              {{ k.kind === 'rm3' ? 'RM 3 key' : 'RM 2.3 cloud key' }} {{ k.prefix }}…
              <span class="muted">· made {{ when(k.createdAt) }} · last used {{ when(k.lastUsedAt) }}</span>
            </span>
            <button class="btn" type="button" :disabled="page.busy.value" @click="revoke(k)">Stop it working</button>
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
