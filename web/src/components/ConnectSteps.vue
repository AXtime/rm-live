<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- The steps of connecting RM to a club (L13), shown above each page of the flow: account,
     confirm email, club, connect. Steps before `current` show as done. -->
<script setup>
import { computed } from 'vue';

const props = defineProps({
  /** 1 to 4; 5 when everything is done. */
  current: { type: Number, required: true },
  /** Centred above a small card (the account pages). */
  centered: { type: Boolean, default: false },
});

const STEPS = ['Your account', 'Confirm your email', 'Your club', 'Connect RM'];
const steps = computed(() =>
  STEPS.map((label, i) => ({
    n: i + 1,
    label,
    state: i + 1 < props.current ? 'done' : i + 1 === props.current ? 'current' : 'next',
  })),
);
</script>

<template>
  <nav class="connect-steps" :class="{ centered: props.centered }" aria-label="Connecting RM" data-testid="connect-steps">
    <ol>
      <li
        v-for="s in steps"
        :key="s.n"
        :class="`step-${s.state}`"
        :aria-current="s.state === 'current' ? 'step' : undefined"
      >
        <span class="step-mark" aria-hidden="true">{{ s.state === 'done' ? '✓' : s.n }}</span>
        <span class="step-text">
          <span class="step-n">Step {{ s.n }}</span>
          <span class="step-label">{{ s.label }}</span>
          <span v-if="s.state === 'done'" class="visually-hidden">(done)</span>
        </span>
      </li>
    </ol>
  </nav>
</template>

<style scoped>
.connect-steps {
  max-width: 48rem;
  margin-bottom: var(--space-5);
}
.centered {
  margin-inline: auto;
}
ol {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: var(--space-2);
  padding: 0;
  margin: 0;
  list-style: none;
}
li {
  display: flex;
  gap: var(--space-2);
  align-items: center;
  padding-top: var(--space-2);
  border-top: var(--focus-width) solid var(--color-border);
  color: var(--color-text-muted);
}
.step-done {
  border-top-color: var(--color-ok);
}
.step-current {
  border-top-color: var(--color-accent);
  color: var(--color-text);
}
.step-mark {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: var(--check-size-lg);
  height: var(--check-size-lg);
  border-radius: var(--radius-pill);
  border: var(--border-width) solid var(--color-border);
  font-size: var(--font-size-1);
  font-weight: 600;
}
.step-done .step-mark {
  border-color: var(--color-ok);
  color: var(--color-ok);
}
.step-current .step-mark {
  border-color: var(--color-accent);
  background: var(--color-accent);
  color: var(--color-accent-text);
}
.step-text {
  display: grid;
  line-height: 1.25;
}
.step-n {
  font-size: var(--font-size-0);
  text-transform: uppercase;
  letter-spacing: 0.04em;
}
.step-label {
  font-weight: 600;
  font-size: var(--font-size-1);
}
/* A phone names only the current step; the others show their number or tick, and keep their
   text for screen readers (visually hidden, not removed). */
@media (max-width: 40rem) {
  .step-next .step-text,
  .step-done .step-text {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
    white-space: nowrap;
  }
}
</style>
