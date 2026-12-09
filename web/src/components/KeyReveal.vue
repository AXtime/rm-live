<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- A new club key, shown once, with a copy button and where to put it in RM. -->
<script setup>
import { Check, Copy } from '@lucide/vue';
import { ref, watch } from 'vue';

const props = defineProps({ secret: { type: String, required: true } });
const copied = ref(false);
// A new key (after another rotation) has not been copied yet.
watch(
  () => props.secret,
  () => {
    copied.value = false;
  },
);

async function copy() {
  try {
    await navigator.clipboard.writeText(props.secret);
    copied.value = true;
  } catch {
    copied.value = false;
  }
}
</script>

<template>
  <div class="key-reveal stack" data-testid="key-reveal">
    <p><strong>Copy this key now.</strong> It is shown only once. If you lose it, make a new one.</p>
    <div class="key-row">
      <code class="mono key-value" data-testid="key-value">{{ secret }}</code>
      <button class="btn" type="button" @click="copy">
        <component :is="copied ? Check : Copy" :size="18" aria-hidden="true" />
        {{ copied ? 'Copied' : 'Copy' }}
      </button>
    </div>
    <p class="muted">
      Paste it into RM's live results settings for this club. RM uses it to publish results and
      keep cloud backups here.
    </p>
  </div>
</template>

<style scoped>
.key-reveal {
  padding: var(--space-4);
  border: var(--border-width) solid var(--color-accent);
  border-radius: var(--radius-2);
  background: var(--color-accent-soft);
}
.key-row {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
  align-items: center;
}
.key-value {
  flex: 1 1 20rem;
  padding: var(--space-2);
  overflow-wrap: anywhere;
  background: var(--color-surface);
  border-radius: var(--radius-1);
}
</style>
