<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- Where the link in the password reset email lands. -->
<script setup>
import { computed, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { confirmPasswordReset } from '../../api/auth.js';
import { linkCodeOf } from '../../api/link.js';
import ClaimSteps from '../../components/ClaimSteps.vue';
import ConnectSteps from '../../components/ConnectSteps.vue';
import FormField from '../../components/FormField.vue';
import { useForm } from '../../composables/useForm.js';
import { safeNext } from '../../router.js';
import { useAuthStore } from '../../stores/auth.js';

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const token = ref('');
/** Where the person was going (a "finish setting up" link from sign-up keeps it). */
const next = ref('/account');
const password = ref('');
const { busy, error, fields, run } = useForm();
/** Came from "Claim your old account" (L11): step 2 of claiming. */
const claiming = computed(() => next.value === '/claim' || next.value.startsWith('/claim?'));

onMounted(() => {
  token.value = typeof route.query.token === 'string' ? route.query.token : '';
  next.value = safeNext(route.query.next);
  // Take the token out of the address bar and history.
  router.replace({ query: {} });
});

async function submit() {
  const me = await run(() => confirmPasswordReset({ token: token.value, password: password.value }));
  if (me) {
    auth.set(me);
    router.replace(next.value);
  }
}
</script>

<template>
  <ConnectSteps v-if="linkCodeOf(next)" :current="2" centered />
  <ClaimSteps v-else-if="claiming" :current="2" centered />
  <section class="stack auth-card card">
    <h1>{{ claiming ? 'Choose a password' : 'Choose a new password' }}</h1>
    <p v-if="claiming">
      Your email address is confirmed. Choose a password for the new RM Live: the old site's
      password isn't used. Next, you'll bring back your club.
    </p>
    <p v-if="error || fields.token" class="alert" role="alert">
      {{ error || fields.token }}
      <RouterLink :to="claiming ? '/claim' : '/forgot-password'">Get a new link</RouterLink>
    </p>
    <form class="form" novalidate @submit.prevent="submit">
      <FormField
        v-model="password"
        label="New password"
        type="password"
        autocomplete="new-password"
        hint="At least 10 characters. Every device logged in to your account is logged out."
        :error="fields.password"
        required
      />
      <div class="form-actions">
        <button class="btn btn-primary" type="submit" :disabled="busy || !token">
          {{ busy ? 'Saving…' : claiming ? 'Save and continue' : 'Save password' }}
        </button>
      </div>
    </form>
  </section>
</template>
