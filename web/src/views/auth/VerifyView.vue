<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- Where the link in the verification email lands. Confirming takes the account's password,
     so only the person who chose it can confirm the address for it. -->
<script setup>
import { onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { verifyEmail } from '../../api/auth.js';
import { linkCodeOf } from '../../api/link.js';
import ConnectSteps from '../../components/ConnectSteps.vue';
import FormField from '../../components/FormField.vue';
import { useForm } from '../../composables/useForm.js';
import { safeNext } from '../../router.js';
import { useAuthStore } from '../../stores/auth.js';

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const token = ref('');
/** Where the person was going when they signed up (connecting RM, L13). */
const next = ref('');
const password = ref('');
const done = ref(false);
const { busy, error, fields, run } = useForm();

onMounted(() => {
  token.value = typeof route.query.token === 'string' ? route.query.token : '';
  next.value = route.query.next ? safeNext(route.query.next) : '';
  // Take the token out of the address bar and history.
  router.replace({ query: {} });
});

async function submit() {
  const me = await run(() => verifyEmail({ token: token.value, password: password.value }));
  if (me) {
    auth.set(me);
    if (next.value) router.replace(next.value);
    else done.value = true;
  }
}
</script>

<template>
  <ConnectSteps v-if="linkCodeOf(next)" :current="2" centered />
  <section class="stack auth-card card" data-testid="verify">
    <template v-if="done">
      <h1>Email confirmed</h1>
      <p>Thanks, {{ auth.user?.name }}. You're logged in.</p>
      <p><RouterLink class="btn btn-primary" to="/account">Go to your account</RouterLink></p>
    </template>
    <template v-else-if="!token || fields.token || (error && !fields.password)">
      <h1>That link didn't work</h1>
      <p class="alert" role="alert">
        {{ fields.token || error || 'The link is incomplete.' }}
      </p>
      <p><RouterLink to="/login">Log in</RouterLink> to get a new link.</p>
    </template>
    <template v-else>
      <h1>Confirm your email</h1>
      <p>Enter the password you chose for your RM Live account.</p>
      <form class="form" novalidate @submit.prevent="submit">
        <FormField
          v-model="password"
          label="Password"
          type="password"
          autocomplete="current-password"
          :error="fields.password"
          required
        />
        <div class="form-actions">
          <RouterLink to="/forgot-password">Forgot your password?</RouterLink>
          <button class="btn btn-primary" type="submit" :disabled="busy">
            {{ busy ? 'Confirming…' : 'Confirm' }}
          </button>
        </div>
      </form>
    </template>
  </section>
</template>
