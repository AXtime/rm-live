<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- The steps of a flow, shown above each of its pages: by default connecting RM to a club (L13):
     account, confirm email, club, connect. Claiming an old club passes its own (ClaimSteps).
     Steps before `current` show as done. -->
<script setup>
import { computed } from 'vue';

const props = defineProps({
  /** 1 to the number of steps; one more when everything is done. */
  current: { type: Number, required: true },
  /** Centred above a small card (the account pages). */
  centered: { type: Boolean, default: false },
  /** The steps' names. */
  labels: {
    type: Array,
    default: () => ['Your account', 'Confirm your email', 'Your club', 'Connect RM'],
  },
  /** What the steps are of, for screen readers. */
  name: { type: String, default: 'Connecting RM' },
});

const steps = computed(() =>
  /** @type {string[]} */ (props.labels).map((label, i) => ({
    n: i + 1,
    label,
    state: i + 1 < props.current ? 'done' : i + 1 === props.current ? 'current' : 'next',
  })),
);
const currentStep = computed(() => steps.value.find((s) => s.state === 'current') ?? null);
</script>

<template>
  <nav class="connect-steps" :class="{ centered: props.centered }" :aria-label="props.name" data-testid="connect-steps">
    <ol :style="{ '--steps': steps.length }">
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
    <p v-if="currentStep" class="steps-caption" aria-hidden="true">
      Step {{ currentStep.n }} of {{ steps.length }}: <strong>{{ currentStep.label }}</strong>
    </p>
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
  grid-template-columns: repeat(var(--steps), minmax(0, 1fr));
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
/* A phone shows the steps as numbers and ticks, and names the current one on a line below (the
   steps keep their text for screen readers: visually hidden, not removed). */
.steps-caption {
  display: none;
}
@media (max-width: 40rem) {
  .steps-caption {
    display: block;
    margin: var(--space-2) 0 0;
    font-size: var(--font-size-1);
  }
  .step-text {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
    white-space: nowrap;
  }
}
</style>
