<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- The computers connected to this club (L13), and connect codes for an RM that can't reach
     RM Live while it is being set up. Every computer shares the club key. -->
<script setup>
import { onMounted, ref } from 'vue';
import { fetchInstalls, makeConnectCode, removeInstall } from '../api/link.js';
import { useForm } from '../composables/useForm.js';

const props = defineProps({ isAdmin: { type: Boolean, default: false } });

/** @type {import('vue').Ref<import('../api/link.js').Install[]>} */
const installs = ref([]);
/** @type {import('vue').Ref<{ code: string, expiresAt: number } | null>} */
const made = ref(null);
const page = useForm();
const act = useForm();

async function load() {
  const result = await page.run(fetchInstalls);
  if (result) installs.value = result.installs;
}
onMounted(load);

async function makeCode() {
  const result = await act.run(makeConnectCode);
  if (result) made.value = result;
}

/** @param {import('../api/link.js').Install} install */
async function remove(install) {
  if (
    !window.confirm(
      `Take “${install.name}” off the list? It keeps the club key until you make a new one.`,
    )
  ) {
    return;
  }
  if (await act.run(async () => {
    await removeInstall(install.id);
    return true;
  })) await load();
}

/** @param {number} ms */
const when = (ms) => new Date(ms).toLocaleString();
</script>

<template>
  <section class="card stack" aria-labelledby="computers-h" data-testid="club-computers">
    <h2 id="computers-h">Computers running RM</h2>
    <p class="muted">
      In RM 3, press <em>Connect to RM Live</em> in the club's settings, then approve it on RM Live
      as one of the club's Admins. Every computer gets the same club key, so connecting one never cuts off another.
    </p>
    <p v-if="page.error.value || act.error.value" class="alert" role="alert">
      {{ page.error.value || act.error.value }}
    </p>
    <ul v-if="installs.length" class="rows">
      <li v-for="i in installs" :key="i.id" class="row" data-testid="computer">
        <div>
          <strong>{{ i.name }}</strong>
          <div class="muted">
            Connected {{ when(i.connectedAt) }}<template v-if="i.rmVersion"> · RM {{ i.rmVersion }}</template><template v-if="i.lastSeenAt"> · last heard from {{ when(i.lastSeenAt) }}</template>
          </div>
        </div>
        <button v-if="props.isAdmin" class="btn" type="button" :disabled="act.busy.value" @click="remove(i)">
          Remove
        </button>
      </li>
    </ul>
    <p v-else-if="!page.busy.value">No computers connected yet.</p>

    <template v-if="props.isAdmin">
      <h3>Connect a computer that's offline</h3>
      <p class="muted">
        Make a connect code and type it into RM's Connect screen. RM connects the next time it can
        reach RM Live. A code works once, for 7 days.
      </p>
      <p v-if="made" role="status">
        Connect code: <strong class="mono connect-code" data-testid="connect-code">{{ made.code }}</strong>
        <span class="muted"> · works until {{ when(made.expiresAt) }}</span>
      </p>
      <p>
        <button class="btn" type="button" :disabled="act.busy.value" @click="makeCode">
          {{ made ? 'Make another code' : 'Make a connect code' }}
        </button>
      </p>
    </template>
  </section>
</template>

<style scoped>
.connect-code {
  font-size: var(--font-size-4);
}
</style>
