<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<script setup>
import { reactive } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import FormField from '../../components/FormField.vue';
import { useForm } from '../../composables/useForm.js';
import { safeNext } from '../../router.js';
import { useAuthStore } from '../../stores/auth.js';

const auth = useAuthStore();
const route = useRoute();
const router = useRouter();
const form = reactive({ email: '', password: '' });
const { busy, error, fields, run } = useForm();

async function submit() {
  const done = await run(async () => {
    await auth.login(form);
    return true;
  });
  if (done) router.replace(safeNext(route.query.next));
}
</script>

<template>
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
    <p class="muted">New to RM Live? <RouterLink to="/signup">Create an account</RouterLink></p>
  </section>
</template>
