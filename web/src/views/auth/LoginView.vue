<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<script setup>
import { computed, onMounted, reactive } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { linkCodeOf, previewPairing } from '../../api/link.js';
import ConnectSteps from '../../components/ConnectSteps.vue';
import FormField from '../../components/FormField.vue';
import { useForm } from '../../composables/useForm.js';
import { safeNext } from '../../router.js';
import { useAuthStore } from '../../stores/auth.js';

const auth = useAuthStore();
const route = useRoute();
const router = useRouter();
const form = reactive({ email: '', password: '' });
const { busy, error, fields, run } = useForm();
// Sign-up keeps where the person was going (connecting RM, L13).
const signupLink = computed(() =>
  route.query.next ? { path: '/signup', query: { next: safeNext(route.query.next) } } : '/signup',
);

onMounted(async () => {
  const code = linkCodeOf(route.query.next);
  if (!code) return;
  try {
    const { contact } = await previewPairing(code);
    if (!form.email) form.email = contact.email;
  } catch {
    // An expired code: log in as usual.
  }
});

async function submit() {
  const done = await run(async () => {
    await auth.login(form);
    return true;
  });
  if (done) router.replace(safeNext(route.query.next));
}
</script>

<template>
  <ConnectSteps v-if="linkCodeOf(route.query.next)" :current="1" centered />
  <section class="stack auth-card card">
    <h1>Log in</h1>
    <p v-if="error" class="alert" role="alert">{{ error }}</p>
    <form class="form" novalidate @submit.prevent="submit">
      <FormField v-model="form.email" label="Email" type="email" autocomplete="email" :error="fields.email" required />
      <FormField
        v-model="form.password"
        label="Password"
        type="password"
        autocomplete="current-password"
        :error="fields.password"
        required
      />
      <div class="form-actions">
        <RouterLink to="/forgot-password">Forgot your password?</RouterLink>
        <button class="btn btn-primary" type="submit" :disabled="busy">
          {{ busy ? 'Logging in…' : 'Log in' }}
        </button>
      </div>
    </form>
    <p class="muted">New to RM Live? <RouterLink :to="signupLink">Create an account</RouterLink></p>
    <p class="muted">
      Had an account on the old live.axti.me?
      <RouterLink to="/claim">Claim your old account and club</RouterLink>
    </p>
  </section>
</template>
