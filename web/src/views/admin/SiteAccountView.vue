<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- One account for the site admin (L24): who it is, its clubs and sign-ins, what happened to
     it, and the help a site admin can give. Links go to the account's own address and are never
     shown here, so nobody takes an account over from this page. -->
<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import { useRouter } from 'vue-router';
import {
  changeAccountEmail,
  changeUser,
  deleteAccount,
  fetchSiteAccount,
  resendVerification,
  sendResetLink,
  signOutEverywhere,
} from '../../api/siteAdmin.js';
import FormField from '../../components/FormField.vue';
import { useForm } from '../../composables/useForm.js';
import { actionLabel } from '../../domain/siteAccounts.js';
import { useAuthStore } from '../../stores/auth.js';

const props = defineProps({ accountId: { type: Number, required: true } });

const auth = useAuthStore();
const router = useRouter();
/** @type {import('vue').Ref<import('../../api/siteAdmin.js').SiteAccount | null>} */
const account = ref(null);
const page = useForm();
const done = ref('');
/** Which of the two forms is open, and what was typed in it. */
const open = reactive({ form: /** @type {'' | 'email' | 'delete'} */ (''), email: '', confirm: '' });

const user = computed(() => account.value?.user ?? null);
const own = computed(() => user.value?.id === auth.user?.id);

async function load() {
  const result = await page.run(() => fetchSiteAccount(props.accountId));
  if (result) account.value = result;
}
onMounted(load);

/** @param {number | null | undefined} ms */
const when = (ms) => (ms ? new Date(ms).toLocaleString() : 'never');

/** @param {() => Promise<unknown>} action @param {string} message */
async function act(action, message) {
  done.value = '';
  if ((await page.run(action)) === undefined) return;
  done.value = message;
  Object.assign(open, { form: '', email: '', confirm: '' });
  await load();
}

function reset() {
  const u = /** @type {NonNullable<typeof user.value>} */ (user.value);
  act(() => sendResetLink(u.id), `A password-reset link was sent to ${u.email}. It works for an hour.`);
}
function verify() {
  const u = /** @type {NonNullable<typeof user.value>} */ (user.value);
  act(() => resendVerification(u.id), `A new verification email was sent to ${u.email}.`);
}
function signOut() {
  const u = /** @type {NonNullable<typeof user.value>} */ (user.value);
  if (!window.confirm(`Sign ${u.name} out on every device?`)) return;
  act(() => signOutEverywhere(u.id), `${u.name} is signed out everywhere.`);
}
/** @param {{ disabled?: boolean, siteAdmin?: boolean }} change */
function setFlag(change) {
  const u = /** @type {NonNullable<typeof user.value>} */ (user.value);
  if (change.disabled && !window.confirm(`Disable ${u.name}'s account? They are signed out everywhere.`)) return;
  if (change.siteAdmin && !window.confirm(`Make ${u.name} a site admin? They can change every club and account.`)) return;
  act(() => changeUser(u.id, change), 'Saved.');
}
function changeEmail() {
  const u = /** @type {NonNullable<typeof user.value>} */ (user.value);
  const email = open.email.trim();
  act(
    () => changeAccountEmail(u.id, email),
    `A link was sent to ${email.toLowerCase()}. The address changes when they follow it and enter their password; ${u.email} was told.`,
  );
}
async function remove() {
  const u = /** @type {NonNullable<typeof user.value>} */ (user.value);
  if ((await page.run(() => deleteAccount(u.id, open.confirm))) === undefined) return;
  router.push('/admin/accounts');
}
</script>

<template>
  <section class="stack" aria-labelledby="account-h" data-testid="site-account">
    <p><RouterLink to="/admin/accounts">← All accounts</RouterLink></p>
    <p v-if="page.error.value" class="alert" role="alert">{{ page.error.value }}</p>
    <p v-if="done" class="muted" role="status">{{ done }}</p>

    <template v-if="account && user">
      <div class="card stack">
        <h2 id="account-h">{{ user.name }}</h2>
        <dl class="facts">
          <dt>Email</dt>
          <dd>
            {{ user.email }}
            <template v-if="user.emailVerifiedAt"> · confirmed {{ when(user.emailVerifiedAt) }}</template>
            <strong v-else-if="user.oldSite"> · from the old site, not back yet</strong>
            <strong v-else> · not confirmed</strong>
            <template v-if="account.pendingEmail">
              <br /><span class="muted">Moving to {{ account.pendingEmail }} once they confirm it.</span>
            </template>
          </dd>
          <dt>State</dt>
          <dd>
            {{ user.disabled ? 'Disabled' : 'Enabled' }}<template v-if="user.isSiteAdmin"> · site admin</template>
          </dd>
          <dt>Since</dt>
          <dd>{{ when(user.createdAt) }}</dd>
          <dt>Last login</dt>
          <dd>{{ when(user.lastLoginAt) }}</dd>
          <dt>Signed in on</dt>
          <dd>
            {{ account.sessions.count }} {{ account.sessions.count === 1 ? 'device' : 'devices' }}
            <template v-if="account.sessions.lastSeenAt"> · last seen {{ when(account.sessions.lastSeenAt) }}</template>
          </dd>
          <dt>Clubs</dt>
          <dd>
            <template v-if="user.clubs.length">
              <template v-for="(c, i) in user.clubs" :key="c.slug">
                <template v-if="i">, </template>{{ c.slug }} ({{ c.role }})
              </template>
            </template>
            <template v-else>none</template>
          </dd>
        </dl>
        <p v-if="account.soleAdminOf.length" class="muted">
          The only Admin of {{ account.soleAdminOf.map((c) => c.name).join(', ') }}.
        </p>
      </div>

      <div v-if="own" class="card">
        <p class="muted">This is your own account. Change it from your account page, or ask another site admin.</p>
      </div>
      <section v-else class="card stack" aria-labelledby="help-h">
        <h3 id="help-h">Help this person</h3>
        <div class="row-actions">
          <button class="btn" type="button" :disabled="page.busy.value || user.disabled" @click="reset">
            Email a password-reset link
          </button>
          <button
            v-if="!user.emailVerifiedAt"
            class="btn"
            type="button"
            :disabled="page.busy.value || user.disabled"
            @click="verify"
          >
            Resend the verification email
          </button>
          <button class="btn" type="button" :disabled="page.busy.value || !account.sessions.count" @click="signOut">
            Sign out everywhere
          </button>
          <button class="btn" type="button" :disabled="page.busy.value" @click="open.form = open.form === 'email' ? '' : 'email'">
            Change email address
          </button>
          <button class="btn" type="button" :disabled="page.busy.value" @click="setFlag({ disabled: !user.disabled })">
            {{ user.disabled ? 'Enable' : 'Disable' }}
          </button>
          <button class="btn" type="button" :disabled="page.busy.value" @click="setFlag({ siteAdmin: !user.isSiteAdmin })">
            {{ user.isSiteAdmin ? 'Not site admin' : 'Make site admin' }}
          </button>
        </div>
        <p class="muted">Links go to the account's own address. Nobody sees them here.</p>

        <form v-if="open.form === 'email'" class="stack" @submit.prevent="changeEmail">
          <p class="muted">
            For someone who lost their old address. A link goes to the new one, and the account
            moves there only when they follow it and enter their password. {{ user.email }} is
            told. If they've forgotten the password too, they can't be moved this way.
          </p>
          <FormField
            v-model="open.email"
            label="New email address"
            type="email"
            autocomplete="off"
            :error="page.fields.value.email"
            required
          />
          <div class="form-actions">
            <button class="btn btn-primary" type="submit" :disabled="page.busy.value">Change address</button>
            <button class="btn" type="button" @click="open.form = ''">Cancel</button>
          </div>
        </form>

        <h3>Delete this account</h3>
        <p class="muted">
          For a privacy request. It can't be undone. The history keeps what was done, with "deleted
          account" in place of their name and address.
        </p>
        <p v-if="account.soleAdminOf.length" class="muted">
          Give {{ account.soleAdminOf.map((c) => c.name).join(', ') }} another Admin first.
        </p>
        <template v-else>
          <button v-if="open.form !== 'delete'" class="btn btn-danger" type="button" @click="open.form = 'delete'">
            Delete account…
          </button>
          <form v-else class="stack" @submit.prevent="remove">
            <div class="field" :class="{ 'field-invalid': page.fields.value.confirm }">
              <label for="delete-confirm">Type {{ user.email }} to confirm</label>
              <input id="delete-confirm" v-model="open.confirm" autocomplete="off" required />
              <p v-if="page.fields.value.confirm" class="field-error">{{ page.fields.value.confirm }}</p>
            </div>
            <div class="form-actions">
              <button
                class="btn btn-danger"
                type="submit"
                :disabled="page.busy.value || open.confirm.trim().toLowerCase() !== user.email"
              >
                Delete for good
              </button>
              <button class="btn" type="button" @click="open.form = ''">Cancel</button>
            </div>
          </form>
        </template>
      </section>

      <section class="card stack" aria-labelledby="account-history-h">
        <h3 id="account-history-h">History</h3>
        <p v-if="!account.history.length" class="muted">Nothing yet.</p>
        <ul class="rows">
          <li v-for="e in account.history" :key="e.id">
            <span class="muted">{{ new Date(e.createdAt).toLocaleString() }} ·</span>
            {{ actionLabel(e.action) }}
            <template v-if="e.clubSlug"> · {{ e.clubSlug }}</template>
            · by {{ e.userId === user.id ? 'them' : (e.userName ?? 'RM or the system') }}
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
.field {
  display: grid;
  gap: var(--space-1);
}
.field label {
  font-weight: 600;
}
</style>
