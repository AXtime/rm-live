<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- Approve a computer running RM (L13): RM opened this page with its pairing code. The person
     signs in, picks one of the clubs they are an Admin of (or registers one), and approves. RM
     then collects the club key by itself; this page never sees it. -->
<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { approvePairing, cancelPairing, fetchPairing, previewPairing } from '../../api/link.js';
import ConnectSteps from '../../components/ConnectSteps.vue';
import PageHeader from '../../components/PageHeader.vue';
import { useForm } from '../../composables/useForm.js';
import { useAuthStore } from '../../stores/auth.js';

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const code = computed(() => String(route.params.code ?? ''));
const timeZones = ['UTC', ...Intl.supportedValuesOf('timeZone').filter((z) => z !== 'UTC')];

/** @type {import('vue').Ref<import('../../api/link.js').Pairing | null>} */
const pairing = ref(null);
/** For a visitor who isn't logged in yet. */
/** @type {import('vue').Ref<Awaited<ReturnType<typeof previewPairing>> | null>} */
const preview = ref(null);
// Encoded: a typed code may hold a space, which a return path can't.
const back = computed(() => ({ next: `/link/${encodeURIComponent(code.value)}` }));
const form = reactive({ club: '', timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone });
/** @type {import('vue').Ref<{ status: 'linked' | 'review' | 'cancelled', clubName: string, backups: number, claimed: boolean } | null>} */
const done = ref(null);
const page = useForm();
const { busy, error, fields, run } = useForm();
const now = ref(Date.now());
const tick = setInterval(() => {
  now.value = Date.now();
}, 1000);
onBeforeUnmount(() => clearInterval(tick));

/** Statuses of a pairing someone approved: all four steps are then done. */
const APPROVED = ['linked', 'delivered', 'review'];
/**
 * Where this page is in the steps of connecting: confirm email, then club, then connect. Only
 * an approval finishes the steps; a turned-down or expired code leaves Step 4 open.
 */
const step = computed(() => {
  if (!auth.loggedIn) return 1;
  if (done.value) return APPROVED.includes(done.value.status) ? 5 : 4;
  if (auth.user && !auth.user.emailVerified) return 2;
  const p = pairing.value;
  if (p && APPROVED.includes(p.status)) return 5;
  if (p && p.status === 'waiting' && !p.clubs.length && !p.oldClub) return 3;
  return 4;
});
const claiming = computed(() => !!pairing.value?.oldClub && form.club === pairing.value.oldClub.slug);
const left = computed(() => {
  const ms = Math.max(0, (pairing.value?.expiresAt ?? 0) - now.value);
  const m = Math.floor(ms / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  return `${m}:${String(s).padStart(2, '0')}`;
});
const expired = computed(
  () => pairing.value?.status === 'expired' || (pairing.value?.status === 'waiting' && left.value === '0:00'),
);
const registerLink = computed(() => ({ path: '/clubs/new', query: { link: code.value } }));

onMounted(async () => {
  if (!auth.loggedIn) {
    // Most people connecting RM are new to RM Live: start with sign-up (Chris, 2026-12-10),
    // which offers logging in instead and comes back here either way.
    preview.value = await page.run(() => previewPairing(code.value));
    if (preview.value) router.replace({ path: '/signup', query: back.value });
    return;
  }
  const result = await page.run(() => fetchPairing(code.value));
  if (!result) return;
  pairing.value = result;
  form.club = result.oldClub?.slug ?? (result.clubs.length === 1 ? result.clubs[0].slug : '');
});

async function approve() {
  const p = pairing.value;
  if (!p || !form.club) return;
  const result = await run(() =>
    approvePairing(code.value, {
      club: form.club,
      ...(claiming.value ? { timeZone: form.timeZone } : {}),
    }),
  );
  if (result) {
    done.value = {
      status: result.status,
      clubName: result.club.name,
      backups: result.old?.backups ?? 0,
      claimed: result.old?.status === 'claimed',
    };
  }
}

async function notMine() {
  if (await run(async () => {
    await cancelPairing(code.value);
    return true;
  })) {
    done.value = { status: 'cancelled', clubName: '', backups: 0, claimed: false };
  }
}
</script>

<template>
  <section class="stack wizard" data-testid="link-rm">
    <ConnectSteps :current="step" />
    <PageHeader title="Connect RM to your club" :description="`Code ${pairing?.code ?? code}`" />
    <p v-if="page.error.value" class="alert" role="alert">{{ page.error.value }}</p>

    <template v-if="!auth.loggedIn">
      <div v-if="preview" class="card stack">
        <p>
          <strong>{{ preview.install.name }}</strong>
          {{ preview.clubName ? `wants to connect ${preview.clubName} to RM Live.` : 'wants to connect to RM Live.' }}
        </p>
        <p class="muted">Check that RM shows the same code. Log in, or create an account, to connect it.</p>
      </div>
      <p v-else-if="!page.busy.value && !page.error.value" class="muted">Log in, or create an account, to connect RM.</p>
      <div class="form-actions">
        <RouterLink class="btn btn-primary" :to="{ path: '/signup', query: back }">Create an account</RouterLink>
        <RouterLink class="btn" :to="{ path: '/login', query: back }">Log in</RouterLink>
      </div>
    </template>

    <template v-else-if="done">
      <template v-if="done.status === 'linked'">
        <p role="status">
          <strong>Done.</strong> RM is connecting to {{ done.clubName }} now; you can close this page
          and go back to RM.
        </p>
        <p v-if="done.claimed">
          {{ done.clubName }} is back from the old site, and you are its Admin. Its old events and
          results stay hidden until you show them on the club's admin page.
        </p>
        <p v-if="done.backups">
          {{ done.backups }} {{ done.backups === 1 ? 'backup' : 'backups' }} from the old site came
          with it.
        </p>
      </template>
      <p v-else-if="done.status === 'review'" role="status">
        Approved. {{ done.clubName }} is waiting for a quick check before it goes live. RM keeps
        waiting and connects by itself once it is approved (usually within a day).
      </p>
      <p v-else role="status">Turned down. RM was told it wasn't connected.</p>
    </template>

    <template v-else-if="pairing">
      <div class="card stack">
        <p>
          <strong>{{ pairing.install.name }}</strong>
          <span class="muted"><template v-if="pairing.install.rmVersion"> · RM {{ pairing.install.rmVersion }}</template> · started {{ new Date(pairing.startedAt).toLocaleTimeString() }}</span>
        </p>
        <p class="muted">
          Check that this is the computer you are setting up, and that RM shows the same code.
        </p>
      </div>

      <p v-if="expired" class="alert" role="alert">
        This code has expired. Press Connect in RM again to get a new one.
      </p>
      <p v-else-if="pairing.status === 'cancelled'" class="alert" role="status">
        This computer was turned down. Press Connect in RM again to start over.
      </p>
      <p v-else-if="pairing.status !== 'waiting'" role="status">
        This computer was already approved<template v-if="pairing.club"> for {{ pairing.club.name }}</template>.
      </p>

      <template v-else>
        <div v-if="auth.user && !auth.user.emailVerified" class="alert" role="status">
          Confirm your email address first: follow the link we sent you, then come back to this
          page. The code works for {{ left }} more.
        </div>
        <p v-if="error" class="alert" role="alert">{{ error }}</p>

        <form v-if="pairing.clubs.length || pairing.oldClub" class="stack" novalidate @submit.prevent="approve">
          <fieldset class="field clubs">
            <legend>Connect it to</legend>
            <label v-if="pairing.oldClub" class="choice">
              <input v-model="form.club" type="radio" name="club" :value="pairing.oldClub.slug" />
              {{ pairing.oldClub.name }}
              <span class="muted">(from the old live.axti.me: this claims it, as RM had its old cloud key)</span>
            </label>
            <label v-for="c in pairing.clubs" :key="c.slug" class="choice">
              <input v-model="form.club" type="radio" name="club" :value="c.slug" />
              {{ c.name }}
              <span v-if="c.status === 'pending'" class="muted">(waiting for approval)</span>
            </label>
            <p v-if="fields.club" class="field-note field-error">{{ fields.club }}</p>
          </fieldset>
          <div v-if="claiming" class="field" :class="{ 'field-invalid': fields.timeZone }">
            <label for="link-tz">The club's time zone</label>
            <select id="link-tz" v-model="form.timeZone">
              <option v-for="z in timeZones" :key="z" :value="z">{{ z.replaceAll('_', ' ') }}</option>
            </select>
            <p v-if="fields.timeZone" class="field-note field-error">{{ fields.timeZone }}</p>
          </div>
          <p class="muted">
            The club's Admins get an email about it. The code works for {{ left }} more.
          </p>
          <div class="form-actions">
            <button class="btn btn-primary" type="submit" :disabled="busy || !form.club">
              {{ busy ? 'Connecting…' : 'Connect' }}
            </button>
            <button class="btn" type="button" :disabled="busy" @click="notMine">Not my computer</button>
          </div>
          <p class="muted">
            Another club? <RouterLink :to="registerLink">Register it</RouterLink>, then come back here.
          </p>
        </form>

        <template v-else>
          <p>
            You aren't an Admin of a club on RM Live yet. Register your club, then come back here
            to connect RM. If your club is already here, ask one of its Admins to invite you as an
            Admin, or to approve this code.
          </p>
          <p>
            <RouterLink class="btn btn-primary" :to="registerLink">Register a club</RouterLink>
          </p>
          <p class="muted">
            Used the old live.axti.me? <RouterLink to="/clubs/claim">Claim your club</RouterLink>.
          </p>
          <p class="muted">
            Don't know this computer?
            <button class="btn btn-link" type="button" :disabled="busy" @click="notMine">
              Turn it down
            </button>
          </p>
        </template>
      </template>
    </template>
  </section>
</template>

<style scoped>
.clubs {
  border: 0;
  margin: 0;
  padding: 0;
}
.clubs legend {
  font-weight: 600;
  padding: 0;
}
.choice {
  display: block;
}
</style>
