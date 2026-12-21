<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import { useRoute } from 'vue-router';
import { signup } from '../../api/auth.js';
import { linkCodeOf, previewPairing } from '../../api/link.js';
import ConnectSteps from '../../components/ConnectSteps.vue';
import FormField from '../../components/FormField.vue';
import HumanCheck from '../../components/HumanCheck.vue';
import { useForm } from '../../composables/useForm.js';

const route = useRoute();
const form = reactive({ name: '', email: '', password: '' });
// Where to come back to after confirming the email (connecting RM, L13); it rides in the link.
const next = computed(() =>
  typeof route.query.next === 'string' && route.query.next.startsWith('/') ? route.query.next : '',
);
/** The computer being connected, when sign-up came from connecting RM. */
/** @type {import('vue').Ref<Awaited<ReturnType<typeof previewPairing>> | null>} */
const connecting = ref(null);
const loginLink = computed(() => (next.value ? { path: '/login', query: { next: next.value } } : '/login'));

onMounted(async () => {
  const code = linkCodeOf(next.value);
  if (!code) return;
  try {
    // What RM sent when Connect was pressed.
    connecting.value = await previewPairing(code);
    const { contact } = connecting.value;
    if (!form.name) form.name = contact.name;
    if (!form.email) form.email = contact.email;
  } catch {
    // An expired code: the form works without it.
  }
});
const sentTo = ref('');
/** @type {import('vue').Ref<InstanceType<typeof HumanCheck> | null>} */
const human = ref(null);
const { busy, error, fields, run } = useForm();

async function submit() {
  const done = await run(async () => {
    const token = (await human.value?.getToken()) ?? '';
    await signup(next.value ? { ...form, next: next.value } : form, token);
    return true;
  });
  human.value?.reset();
  if (done) sentTo.value = form.email.trim();
}
</script>

<template>
  <ConnectSteps v-if="linkCodeOf(next)" :current="sentTo ? 2 : 1" centered />
  <section class="stack auth-card card">
    <template v-if="sentTo">
      <h1>Check your email</h1>
      <p>
        We sent a link to <strong>{{ sentTo }}</strong>. Follow it to confirm your address and finish
        setting up your account. It works for 3 days.
      </p>
      <p class="muted">Nothing there? Check your spam folder, or <RouterLink :to="loginLink">log in</RouterLink> and ask for a new link.</p>
    </template>
    <template v-else>
      <h1>Create an account</h1>
      <template v-if="connecting">
        <p>
          To connect <strong>{{ connecting.install.name }}</strong>{{ connecting.clubName ? ` and ${connecting.clubName}` : '' }}
          to RM Live, create your account. We filled in what RM sent.
        </p>
        <p class="muted">Already have an account? <RouterLink :to="loginLink">Log in</RouterLink> instead.</p>
      </template>
      <p v-else class="muted">For club admins and managers. You don't need an account to watch results.</p>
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
        <HumanCheck ref="human" :error="fields.humanCheck" />
        <div class="form-actions">
          <button class="btn btn-primary" type="submit" :disabled="busy">
            {{ busy ? 'Creating…' : 'Create account' }}
          </button>
        </div>
      </form>
      <p v-if="!connecting" class="muted">Already have one? <RouterLink :to="loginLink">Log in</RouterLink></p>
    </template>
  </section>
</template>
