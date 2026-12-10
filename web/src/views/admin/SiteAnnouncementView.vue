<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- News to every active club's Admins (L9, Q-12). Each email ends with that person's own link
     to stop them; people who used it are skipped. -->
<script setup>
import { reactive, ref } from 'vue';
import { sendAnnouncement } from '../../api/siteAdmin.js';
import FormField from '../../components/FormField.vue';
import { useForm } from '../../composables/useForm.js';

const form = reactive({ subject: '', text: '' });
const page = useForm();
const done = ref('');

async function send() {
  if (!window.confirm(`Email "${form.subject}" to every club's Admins now?`)) return;
  done.value = '';
  const result = await page.run(() => sendAnnouncement({ ...form }));
  if (!result) return;
  done.value = `Sent to ${result.sent} of ${result.recipients} Admins.`;
  Object.assign(form, { subject: '', text: '' });
}
</script>

<template>
  <section class="stack" aria-labelledby="announce-h" data-testid="site-announcement">
    <h2 id="announce-h">Email every club's Admins</h2>
    <p class="muted">
      Goes to the verified Admins of every active club who haven't turned these off. Each email
      starts "Hi &lt;name&gt;," and ends with a link to stop them.
    </p>
    <p v-if="page.error.value" class="alert" role="alert">{{ page.error.value }}</p>
    <p v-if="done" class="muted" role="status">{{ done }}</p>
    <form class="stack" @submit.prevent="send">
      <FormField v-model="form.subject" label="Subject" :error="page.fields.value.subject" required />
      <div class="field" :class="{ 'field-invalid': page.fields.value.text }">
        <label for="announce-text">Message</label>
        <textarea id="announce-text" v-model="form.text" rows="8" required />
        <p v-if="page.fields.value.text" class="field-error">{{ page.fields.value.text }}</p>
      </div>
      <div class="form-actions">
        <button class="btn btn-primary" type="submit" :disabled="page.busy.value">Send</button>
      </div>
    </form>
  </section>
</template>

<style scoped>
.field {
  display: grid;
  gap: var(--space-1);
}
.field label {
  font-weight: 600;
}
</style>
