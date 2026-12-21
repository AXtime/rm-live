<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<script setup>
// Cloudflare Turnstile: the check that a form is sent by a person, on the forms that send email
// or try passwords. Most people never see it; Cloudflare shows a box to tick only when it isn't
// sure. With no site key from /site (development, a server without Turnstile) it draws nothing
// and every answer is ''.
//
// The parent asks for an answer with `getToken()` just before sending, and calls `reset()` after
// each try, because an answer works once.
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { useSiteStore } from '../stores/site.js';

defineProps({
  /** The server's message when it refused the answer (the `humanCheck` field of a 403). */
  error: { type: String, default: '' },
});

const SCRIPT_URL = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
/** How long `getToken()` waits for Cloudflare before sending the form anyway. */
const WAIT_MS = 15_000;

const site = useSiteStore();
const box = ref(/** @type {HTMLElement | null} */ (null));
const token = ref('');
/** Cloudflare's script didn't load or the check broke: the form can't pass, so say why. */
const failed = ref(false);
/** @type {string | null} */
let widgetId = null;
/** @type {((value: string) => void)[]} */
let waiting = [];

/** @type {Promise<any> | null} */
let scriptLoad = null;
/** Load Cloudflare's script once per page. @returns {Promise<any>} */
function loadScript() {
  const w = /** @type {any} */ (window);
  if (w.turnstile) return Promise.resolve(w.turnstile);
  scriptLoad ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = SCRIPT_URL;
    script.async = true;
    script.onload = () => resolve(w.turnstile);
    script.onerror = () => {
      scriptLoad = null;
      reject(new Error('Turnstile did not load'));
    };
    document.head.append(script);
  });
  return scriptLoad;
}

/** The check can't run in this browser: stop waiting for it. */
function fail() {
  failed.value = true;
  token.value = '';
  for (const resolve of waiting) resolve('');
  waiting = [];
}

/** @param {string} value */
function settle(value) {
  token.value = value;
  if (!value) return;
  for (const resolve of waiting) resolve(value);
  waiting = [];
}

onMounted(async () => {
  if (!site.humanCheckSiteKey || !box.value) return;
  try {
    const turnstile = await loadScript();
    if (!box.value) return;
    widgetId = turnstile.render(box.value, {
      sitekey: site.humanCheckSiteKey,
      appearance: 'interaction-only',
      theme: 'auto',
      callback: settle,
      'expired-callback': () => settle(''),
      'error-callback': fail,
    });
  } catch {
    // Blocked (a privacy extension, a filter) or offline.
    fail();
  }
});

onBeforeUnmount(() => {
  const w = /** @type {any} */ (window);
  if (widgetId !== null) w.turnstile?.remove(widgetId);
  for (const resolve of waiting) resolve('');
  waiting = [];
});

/** The current answer, waiting a little for Cloudflare if it isn't ready yet. @returns {Promise<string>} */
function getToken() {
  if (!site.humanCheckSiteKey || token.value || failed.value) return Promise.resolve(token.value);
  return new Promise((resolve) => {
    waiting.push(resolve);
    setTimeout(() => {
      waiting = waiting.filter((r) => r !== resolve);
      resolve('');
    }, WAIT_MS);
  });
}

/** Start a fresh check: an answer works once. */
function reset() {
  token.value = '';
  if (failed.value && widgetId === null) return;
  failed.value = false;
  const w = /** @type {any} */ (window);
  if (widgetId !== null) w.turnstile?.reset(widgetId);
}

defineExpose({ getToken, reset });
</script>

<template>
  <div v-if="site.humanCheckSiteKey" class="human-check">
    <div ref="box"></div>
    <p v-if="failed" class="field-error" role="alert">
      Your browser couldn't run Cloudflare's check that a person is sending this form. Allow
      challenges.cloudflare.com (a privacy extension or filter may block it), or try another
      browser.
    </p>
    <p v-else-if="error" class="field-error" role="alert">{{ error }}</p>
  </div>
</template>

<style scoped>
.human-check {
  display: grid;
  gap: var(--space-1);
}
.field-error {
  color: var(--color-danger);
  font-size: var(--font-size-1);
}
</style>
