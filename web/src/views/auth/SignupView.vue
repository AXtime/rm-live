<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<script setup>
import { reactive, ref } from 'vue';
import { signup } from '../../api/auth.js';
import FormField from '../../components/FormField.vue';
import { useForm } from '../../composables/useForm.js';

const form = reactive({ name: '', email: '', password: '' });
const sentTo = ref('');
const { busy, error, fields, run } = useForm();

async function submit() {
  const done = await run(async () => {
    await signup(form);
    return true;
  });
  if (done) sentTo.value = form.email.trim();
}
</script>

<template>
  <section class="stack auth-card card">
    <template v-if="sentTo">
      <h1>Check your email</h1>
      <p>
        We sent a link to <strong>{{ sentTo }}</strong>. Follow it to confirm your address and finish
        setting up your account. It works for 3 days.
      </p>
      <p class="muted">Nothing there? Check your spam folder, or <RouterLink to="/login">log in</RouterLink> and ask for a new link.</p>
    </template>
    <template v-else>
      <h1>Create an account</h1>
      <p class="muted">For club admins and managers. You don't need an account to watch results.</p>
      <p v-if="error" class="alert" role="alert">{{ error }}</p>
      <form class="form" novalidate @submit.prevent="submit">
        <FormField v-model="form.name" label="Your name" autocomplete="name" :error="fields.name" required />
        <FormField v-model="form.email" label="Email" type="email" autocomplete="email" :error="fields.email" required />
        <FormField
          v-model="form.password"
          label="Password"
          type="password"
          autocomplete="new-password"
          hint="At least 10 characters"
          :error="fields.password"
          required
        />
        <div class="form-actions">
          <button class="btn btn-primary" type="submit" :disabled="busy">
            {{ busy ? 'Creating…' : 'Create account' }}
          </button>
        </div>
      </form>
      <p class="muted">Already have one? <RouterLink to="/login">Log in</RouterLink></p>
    </template>
  </section>
</template>
