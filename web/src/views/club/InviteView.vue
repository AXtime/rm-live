<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- Where an invitation link lands, on the club's own address. The token is in the URL
     fragment; it is kept in this tab's session storage while the person logs in. -->
<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import { useRouter } from 'vue-router';
import {
  acceptInvitation,
  acceptInvitationAsNew,
  previewInvitation,
} from '../../api/clubs.js';
import FormField from '../../components/FormField.vue';
import HumanCheck from '../../components/HumanCheck.vue';
import { useForm } from '../../composables/useForm.js';
import { useAuthStore } from '../../stores/auth.js';

const STORE_KEY = 'rml_invite';
const ROLE = { admin: 'Admin', manager: 'Manager', member: 'Member' };

const router = useRouter();
const auth = useAuthStore();
const token = ref('');
/** @type {import('vue').Ref<Awaited<ReturnType<typeof previewInvitation>> | null>} */
const invite = ref(null);
const load = useForm();
const accept = useForm();
const form = reactive({ name: '', password: '' });
/** @type {import('vue').Ref<InstanceType<typeof HumanCheck> | null>} */
const human = ref(null);

const sameAccount = computed(
  () => auth.user !== null && invite.value !== null && auth.user.email === invite.value.email,
);

onMounted(async () => {
  const fromHash = window.location.hash.slice(1);
  if (fromHash) {
    sessionStorage.setItem(STORE_KEY, fromHash);
    history.replaceState(history.state, '', window.location.pathname);
  }
  token.value = fromHash || sessionStorage.getItem(STORE_KEY) || '';
  await auth.ensureLoaded();
  invite.value = (await load.run(() => previewInvitation(token.value))) ?? null;
});

function finish() {
  sessionStorage.removeItem(STORE_KEY);
  router.replace('/admin');
}

async function acceptNow() {
  if (await accept.run(() => acceptInvitation(token.value))) {
    // Accepting proves the address, so the server marked it confirmed.
    await auth.refresh().catch(() => {});
    finish();
  }
}

async function acceptAsNew() {
  const me = await accept.run(async () => {
    const humanToken = (await human.value?.getToken()) ?? '';
    return acceptInvitationAsNew({ token: token.value, ...form }, humanToken);
  });
  human.value?.reset();
  if (me) {
    auth.set(me);
    finish();
  }
}

async function switchAccount() {
  await auth.logout();
}
</script>

<template>
  <section class="stack auth-card card" data-testid="invite">
    <template v-if="load.error.value || load.fields.value.token">
      <h1>That invitation didn't work</h1>
      <p class="alert" role="alert">{{ load.error.value || load.fields.value.token }}</p>
      <p>Ask the club's Admin to send you a new one.</p>
    </template>
    <h1 v-else-if="!invite">Opening your invitation…</h1>
    <template v-else>
      <h1>Join {{ invite.clubName }}</h1>
      <p>
        You're invited as {{ ROLE[invite.role] }} of {{ invite.clubName }} on RM Live, with the
        address <strong>{{ invite.email }}</strong>.
      </p>
      <p v-if="accept.error.value || accept.fields.value.token" class="alert" role="alert">
        {{ accept.fields.value.token || accept.error.value }}
      </p>

      <template v-if="sameAccount">
        <button class="btn btn-primary" type="button" :disabled="accept.busy.value" @click="acceptNow">
          Accept and join
        </button>
      </template>

      <template v-else-if="auth.user">
        <p class="alert" role="status">
          You're logged in as {{ auth.user.email }}, but the invitation is for {{ invite.email }}.
          Log out to accept it with that address.
        </p>
        <button class="btn" type="button" @click="switchAccount">Log out</button>
      </template>

      <template v-else-if="invite.hasAccount">
        <p>That address already has an RM Live account. Log in to accept.</p>
        <RouterLink class="btn btn-primary" :to="{ path: '/login', query: { next: '/invite' } }">
          Log in
        </RouterLink>
      </template>

      <form v-else class="form" novalidate @submit.prevent="acceptAsNew">
        <p class="muted">Create your account to accept.</p>
        <FormField v-model="form.name" label="Your name" autocomplete="name" :error="accept.fields.value.name" required />
        <FormField
          v-model="form.password"
          label="Choose a password"
          type="password"
          autocomplete="new-password"
          hint="At least 10 characters"
          :error="accept.fields.value.password"
          required
        />
        <HumanCheck ref="human" :error="accept.fields.value.humanCheck" />
        <div class="form-actions">
          <button class="btn btn-primary" type="submit" :disabled="accept.busy.value">
            Create account and join
          </button>
        </div>
      </form>
    </template>
  </section>
</template>
