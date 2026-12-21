<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<script setup>
import { ref } from 'vue';
import { requestPasswordReset } from '../../api/auth.js';
import FormField from '../../components/FormField.vue';
import HumanCheck from '../../components/HumanCheck.vue';
import { useForm } from '../../composables/useForm.js';

const email = ref('');
const sent = ref(false);
/** @type {import('vue').Ref<InstanceType<typeof HumanCheck> | null>} */
const human = ref(null);
const { busy, error, fields, run } = useForm();

async function submit() {
  const done = await run(async () => {
    const token = (await human.value?.getToken()) ?? '';
    await requestPasswordReset(email.value, token);
    return true;
  });
  human.value?.reset();
  if (done) sent.value = true;
}
</script>

<template>
  <section class="stack auth-card card">
    <h1>Reset your password</h1>
    <template v-if="sent">
      <p>
        If <strong>{{ email }}</strong> has an RM Live account, a reset link is on its way. It works
        for 1 hour.
      </p>
      <p><RouterLink to="/login">Back to log in</RouterLink></p>
    </template>
    <template v-else>
      <p v-if="error" class="alert" role="alert">{{ error }}</p>
      <form class="form" novalidate @submit.prevent="submit">
        <FormField v-model="email" label="Email" type="email" autocomplete="email" :error="fields.email" required />
        <HumanCheck ref="human" :error="fields.humanCheck" />
        <div class="form-actions">
          <button class="btn btn-primary" type="submit" :disabled="busy">
            {{ busy ? 'Sending…' : 'Send reset link' }}
          </button>
        </div>
      </form>
      <p class="muted">
        Taking back an account from the old live.axti.me?
        <RouterLink to="/claim">Claim it here</RouterLink> to be walked through bringing your club
        back too.
      </p>
    </template>
  </section>
</template>
