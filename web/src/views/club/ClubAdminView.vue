<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- Running a club, on its own address: people and invitations, the club key, and the history.
     The fuller club admin (details, events, reports) comes in L8. -->
<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import { useRouter } from 'vue-router';
import {
  changeRole,
  declineRejoin,
  fetchAudit,
  fetchKey,
  fetchMembership,
  fetchPeople,
  fetchRm2Key,
  invite,
  letRejoin,
  makeKey,
  makeRm2Key,
  removePerson,
  withdrawInvitation,
} from '../../api/clubs.js';
import ClubBackups from '../../components/ClubBackups.vue';
import ClubComputers from '../../components/ClubComputers.vue';
import ClubDetails from '../../components/ClubDetails.vue';
import ClubEventsAdmin from '../../components/ClubEventsAdmin.vue';
import ClubPhotosAdmin from '../../components/ClubPhotosAdmin.vue';
import ClubReportsAdmin from '../../components/ClubReportsAdmin.vue';
import FormField from '../../components/FormField.vue';
import KeyReveal from '../../components/KeyReveal.vue';
import OldResults from '../../components/OldResults.vue';
import PageHeader from '../../components/PageHeader.vue';
import RmSetup from '../../components/RmSetup.vue';
import { useForm } from '../../composables/useForm.js';
import { useAuthStore } from '../../stores/auth.js';
import { useSiteStore } from '../../stores/site.js';

const ROLE = { admin: 'Admin', manager: 'Manager', member: 'Member' };
const ACTIONS = {
  'club.registered': 'registered the club',
  'club.approved': 'approved the club',
  'key.created': 'made the club key',
  'key.rotated': 'made a new club key',
  'rm2key.created': 'made the RM 2.3 key',
  'rm2key.rotated': 'made a new RM 2.3 key',
  'backup.deleted': 'deleted a cloud backup',
  'club.details_changed': 'changed the club’s details',
  'event.hidden': 'hid the event',
  'event.shown': 'showed the event',
  'event.resync': 'asked RM to resend the event',
  'event.deleted': 'deleted the event',
  'report.deleted': 'deleted the posted results for',
  'photo.hidden': 'hid a photo',
  'photo.shown': 'showed a photo again',
  'photo.deleted': 'deleted a photo',
  'photo.report_dismissed': 'kept a reported photo',
  'event.photos_deleted': 'deleted the photos of',
  'backup.claimed': 'brought over the backups from the old site',
  'backup.assigned': 'gave the club backups from the old site',
  'club.claimed': 'claimed the club from the old site',
  'install.approved': 'approved the computer',
  'install.connected': 'connected the computer',
  'install.code_made': 'made a connect code',
  'install.removed': 'removed the computer',
  'install.disconnected': 'disconnected the computer',
  'old_results.shown': 'showed the results from the old site',
  'old_results.hidden': 'hid the results from the old site',
  'invitation.sent': 'invited',
  'invitation.withdrawn': 'withdrew the invitation for',
  'person.joined': 'joined',
  'person.left': 'left',
  'person.removed': 'removed',
  'person.role_changed': 'changed the role of',
  'person.rejoined': 'let rejoin',
  'rejoin.asked': 'asked to rejoin:',
  'rejoin.declined': 'declined the request to rejoin from',
};

const auth = useAuthStore();
const site = useSiteStore();
/** @param {string} text */
const escapeHtml = (text) =>
  text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const clubAddress = window.location.origin;
const embedCode = `<iframe src="${window.location.origin}/embed" title="${escapeHtml(site.club?.name ?? 'Club')} live results" width="100%" height="480" style="border:0" loading="lazy"></iframe>`;
const router = useRouter();
/** @type {import('vue').Ref<{ reload: () => Promise<void> } | null>} */
const eventsAdmin = ref(null);
/** @type {import('vue').Ref<import('../../api/clubs.js').Role | null>} */
const role = ref(null);
const isSiteAdmin = ref(false);
const loaded = ref(false);
const isAdmin = computed(() => role.value === 'admin' || isSiteAdmin.value);
const canSee = computed(() => role.value === 'admin' || role.value === 'manager' || isSiteAdmin.value);

/** @type {import('vue').Ref<import('../../api/clubs.js').Person[]>} */
const people = ref([]);
/** @type {import('vue').Ref<import('../../api/clubs.js').Invitation[]>} */
const invitations = ref([]);
/** @type {import('vue').Ref<import('../../api/clubs.js').RejoinAsk[]>} */
const rejoins = ref([]);
/** The role each person asking to rejoin would get: their old one, unless changed. */
/** @type {Record<number, 'admin' | 'manager'>} */
const rejoinRole = reactive({});
/** @type {import('vue').Ref<{ prefix: string, createdAt: number, lastUsedAt: number | null } | null>} */
const keyInfo = ref(null);
const newKey = ref('');
/** @type {import('vue').Ref<{ prefix: string, createdAt: number, lastUsedAt: number | null } | null>} */
const rm2Info = ref(null);
const newRm2Key = ref('');
/** @type {import('vue').Ref<import('../../api/clubs.js').AuditEntry[]>} */
const entries = ref([]);

const page = useForm();
const act = useForm();
const inviteForm = useForm();
const newInvite = reactive({ email: '', role: /** @type {'admin' | 'manager'} */ ('manager') });
const invited = ref('');

async function loadAll() {
  await page.run(async () => {
    const [p, k, k2] = await Promise.all([fetchPeople(), fetchKey(), fetchRm2Key()]);
    rm2Info.value = k2.key;
    people.value = p.people;
    invitations.value = p.invitations;
    rejoins.value = p.rejoins ?? [];
    for (const r of rejoins.value) {
      rejoinRole[r.userId] ??= r.oldRole === 'admin' ? 'admin' : 'manager';
    }
    keyInfo.value = k.key;
    if (isAdmin.value) entries.value = (await fetchAudit()).entries;
  });
}

/** A claim made the old cloud key the RM 2.3 key, so a key shown here no longer works. */
async function onClaimed() {
  newRm2Key.value = '';
  await loadAll();
}

onMounted(async () => {
  const m = await page.run(fetchMembership);
  loaded.value = true;
  if (!m) return;
  role.value = m.role;
  isSiteAdmin.value = m.isSiteAdmin;
  if (canSee.value) await loadAll();
});

/** @param {number} ms */
const when = (ms) => new Date(ms).toLocaleString();

/** @param {import('../../api/clubs.js').Person} person @param {'admin' | 'manager'} next */
async function setRole(person, next) {
  if (await act.run(async () => {
      await changeRole(person.userId, next);
      return true;
    })) {
    // Changing your own role changes what this page may show.
    if (person.userId === auth.user?.id) role.value = next;
    if (!isAdmin.value) entries.value = [];
    await loadAll();
  }
}

/** @param {import('../../api/clubs.js').Person} person */
async function remove(person) {
  const self = person.userId === auth.user?.id;
  const question = self
    ? `Leave ${site.club?.name}? You'll need a new invitation to come back.`
    : `Remove ${person.name} from ${site.club?.name}?`;
  if (!window.confirm(question)) return;
  if (!(await act.run(async () => {
      await removePerson(person.userId);
      return true;
    }))) return;
  if (self) router.replace('/');
  else await loadAll();
}

async function sendInvite() {
  invited.value = '';
  const result = await inviteForm.run(() => invite({ ...newInvite }));
  if (result) {
    invited.value = result.invitation.email;
    newInvite.email = '';
    await loadAll();
  }
}

/** @param {import('../../api/clubs.js').RejoinAsk} r */
async function letIn(r) {
  if (await act.run(async () => {
      await letRejoin(r.userId, rejoinRole[r.userId] ?? 'manager');
      return true;
    })) await loadAll();
}

/** @param {import('../../api/clubs.js').RejoinAsk} r */
async function decline(r) {
  if (!window.confirm(`Decline ${r.name}? They won't be able to ask again; you can still invite them later.`)) return;
  if (await act.run(async () => {
      await declineRejoin(r.userId);
      return true;
    })) await loadAll();
}

/** @param {number} id */
async function withdraw(id) {
  if (await act.run(async () => {
      await withdrawInvitation(id);
      return true;
    })) await loadAll();
}

async function rotateRm2Key() {
  if (
    rm2Info.value &&
    !window.confirm(
      'Make a new RM 2.3 key? The current one stops working at once, so every laptop running RM 2.3 needs the new one.',
    )
  ) {
    return;
  }
  const result = await act.run(makeRm2Key);
  if (result) {
    newRm2Key.value = result.key;
    await loadAll();
  }
}

async function rotateKey() {
  if (
    keyInfo.value &&
    !window.confirm(
      'Make a new key? The current key stops working at once on every computer, so each one needs to connect again (or get the new key) before it can send results.',
    )
  ) {
    return;
  }
  const result = await act.run(makeKey);
  if (result) {
    newKey.value = result.key;
    await loadAll();
  }
}

/** @param {import('../../api/clubs.js').AuditEntry} e */
function describe(e) {
  const what = ACTIONS[/** @type {keyof typeof ACTIONS} */ (e.action)] ?? e.action;
  const d = e.detail;
  const whom = d.email ?? d.name ?? d.fileName ?? '';
  const asRole = d.role ? ` as ${ROLE[/** @type {keyof typeof ROLE} */ (d.role)] ?? d.role}` : '';
  return `${e.userName ?? 'Someone'} ${what}${whom && !what.endsWith('club') ? ` ${whom}` : ''}${asRole}`;
}
</script>

<template>
  <section class="stack" data-testid="club-admin">
    <PageHeader :title="site.club?.name ?? 'Club'" description="Details, events, people, keys, backups and history" />
    <p v-if="page.error.value" class="alert" role="alert">{{ page.error.value }}</p>

    <p v-if="loaded && !page.error.value && !canSee" class="alert" role="status">
      You don't help run this club. Ask one of its Admins to invite you.
    </p>

    <template v-if="canSee">
      <p v-if="act.error.value" class="alert" role="alert">{{ act.error.value }}</p>

      <div class="panels">
        <ClubDetails :is-admin="isAdmin" @changed="loadAll" />
        <section class="card stack" aria-labelledby="people-h">
          <h2 id="people-h">People</h2>
          <template v-if="isAdmin && rejoins.length">
            <h3>Asking to rejoin</h3>
            <p class="muted">
              They helped run the club on the old live.axti.me and took their account back. Let them
              in if you know them.
            </p>
            <ul class="rows rejoin-list">
              <li v-for="r in rejoins" :key="r.userId" class="row" data-testid="rejoin">
                <div>
                  <strong>{{ r.name }}</strong>
                  <div class="muted">{{ r.email }} · {{ ROLE[r.oldRole] }} on the old site</div>
                </div>
                <div class="row-actions">
                  <select v-model="rejoinRole[r.userId]" :aria-label="`Role for ${r.name}`" :disabled="act.busy.value">
                    <option value="admin">Admin</option>
                    <option value="manager">Manager</option>
                  </select>
                  <button class="btn btn-primary" type="button" :disabled="act.busy.value" @click="letIn(r)">Let in</button>
                  <button class="btn" type="button" :disabled="act.busy.value" @click="decline(r)">Decline</button>
                </div>
              </li>
            </ul>
            <h3>In the club</h3>
          </template>
          <ul class="rows">
            <li v-for="person in people" :key="person.userId" class="row" data-testid="person">
              <div>
                <strong>{{ person.name }}</strong>
                <span v-if="person.userId === auth.user?.id" class="muted"> (you)</span>
                <div class="muted">{{ person.email }}</div>
              </div>
              <div class="row-actions">
                <select
                  v-if="isAdmin"
                  :value="person.role"
                  :aria-label="`Role of ${person.name}`"
                  :disabled="act.busy.value"
                  @change="setRole(person, /** @type {any} */ ($event.target).value)"
                >
                  <option value="admin">Admin</option>
                  <option value="manager">Manager</option>
                </select>
                <span v-else>{{ ROLE[person.role] }}</span>
                <button
                  v-if="isAdmin || person.userId === auth.user?.id"
                  class="btn"
                  type="button"
                  :disabled="act.busy.value"
                  @click="remove(person)"
                >
                  {{ person.userId === auth.user?.id ? 'Leave' : 'Remove' }}
                </button>
              </div>
            </li>
          </ul>
          <p class="muted">
            Admins run everything, including people and the key. Managers run events, results and
            backups.
          </p>

          <template v-if="isAdmin">
            <h3>Invite someone</h3>
            <p v-if="inviteForm.error.value" class="alert" role="alert">{{ inviteForm.error.value }}</p>
            <p v-if="invited" class="muted" role="status">Invitation sent to {{ invited }}.</p>
            <form class="form" novalidate @submit.prevent="sendInvite">
              <FormField v-model="newInvite.email" label="Email" type="email" :error="inviteForm.fields.value.email" required />
              <div class="field">
                <label for="invite-role">Role</label>
                <select id="invite-role" v-model="newInvite.role">
                  <option value="manager">Manager</option>
                  <option value="admin">Admin</option>
                </select>
              </div>
              <div class="form-actions">
                <button class="btn btn-primary" type="submit" :disabled="inviteForm.busy.value">Send invitation</button>
              </div>
            </form>
            <template v-if="invitations.length">
              <h3>Waiting to accept</h3>
              <ul class="rows">
                <li v-for="i in invitations" :key="i.id" class="row">
                  <div>
                    {{ i.email }} <span class="muted">· {{ ROLE[i.role] }} · until {{ when(i.expiresAt) }}</span>
                  </div>
                  <button class="btn" type="button" :disabled="act.busy.value" @click="withdraw(i.id)">Withdraw</button>
                </li>
              </ul>
            </template>
          </template>
        </section>

        <ClubEventsAdmin ref="eventsAdmin" class="panel-wide" :is-admin="isAdmin" />
        <ClubReportsAdmin />
        <ClubPhotosAdmin class="panel-wide" :is-admin="isAdmin" />

        <RmSetup :club-address="clubAddress" />

        <ClubComputers :is-admin="isAdmin" />

        <section class="card stack" aria-labelledby="key-h">
          <h2 id="key-h">Club key</h2>
          <p class="muted">
            RM uses this key to publish results and keep cloud backups here. Connecting RM (above)
            gives it the key by itself; you only need it to paste into RM by hand (under Advanced in
            RM's settings). A new key cuts off every computer until it connects again.
          </p>
          <KeyReveal v-if="newKey" :secret="newKey" />
          <p v-else-if="keyInfo">
            Current key starts <code class="mono">{{ keyInfo.prefix }}…</code>, made {{ when(keyInfo.createdAt) }}<template v-if="keyInfo.lastUsedAt">, last used {{ when(keyInfo.lastUsedAt) }}</template>.
          </p>
          <p v-else>No key yet.</p>
          <button v-if="isAdmin" class="btn" type="button" :disabled="act.busy.value" @click="rotateKey">
            {{ keyInfo ? 'Make a new key' : 'Make a key' }}
          </button>
        </section>

        <section class="card stack" aria-labelledby="rm2-key-h">
          <h2 id="rm2-key-h">RM 2.3 key</h2>
          <p class="muted">
            Only for laptops still running AXti.me RM 2.3: enter it as the Cloud Key in RM 2.3's
            settings. It is a separate key because RM 2.3 sends it without encryption.
          </p>
          <KeyReveal v-if="newRm2Key" :secret="newRm2Key" />
          <p v-else-if="rm2Info">
            Current key starts <code class="mono">{{ rm2Info.prefix }}…</code>, made {{ when(rm2Info.createdAt) }}<template v-if="rm2Info.lastUsedAt">, last used {{ when(rm2Info.lastUsedAt) }}</template>.
          </p>
          <p v-else>No RM 2.3 key.</p>
          <button v-if="isAdmin" class="btn" type="button" :disabled="act.busy.value" @click="rotateRm2Key">
            {{ rm2Info ? 'Make a new RM 2.3 key' : 'Make an RM 2.3 key' }}
          </button>
        </section>

        <OldResults v-if="isAdmin" @changed="eventsAdmin?.reload()" />

        <ClubBackups :is-admin="isAdmin" @claimed="onClaimed" />

        <section class="card stack panel-wide" aria-labelledby="embed-h">
          <h2 id="embed-h">Live results on your website</h2>
          <p class="muted">
            Paste this into a page of your club's website to show your current event's live
            standings. Add <code class="mono">?view=pax</code>, <code class="mono">?class=STR</code>
            or <code class="mono">?limit=25</code> or <code class="mono">?theme=light</code> to the
            address to change what it shows (join several with <code class="mono">&amp;</code>).
            For one event, use Share beside it under Events.
          </p>
          <pre class="mono embed-code" data-testid="embed-code">{{ embedCode }}</pre>
        </section>

        <section v-if="isAdmin" class="card stack panel-wide" aria-labelledby="history-h">
          <h2 id="history-h">History</h2>
          <ul class="rows">
            <li v-for="e in entries" :key="e.id" class="row">
              <span>{{ describe(e) }}</span>
              <span class="muted">{{ when(e.createdAt) }}</span>
            </li>
          </ul>
        </section>
      </div>
    </template>
  </section>
</template>

<style scoped>
.rejoin-list {
  margin-top: var(--space-3);
}
.embed-code {
  white-space: pre-wrap;
  word-break: break-all;
  margin: 0;
}
.field {
  display: grid;
  gap: var(--space-1);
}
.field label {
  font-weight: 600;
}
</style>
