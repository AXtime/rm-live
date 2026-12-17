<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- Register a club on the platform (NR-01). The duplicate check is the server's; this page
     explains its answers. -->
<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { checkSlug, registerClub, startHandoff } from '../../api/clubs.js';
import { approvePairing, fetchPairing } from '../../api/link.js';
import ConnectSteps from '../../components/ConnectSteps.vue';
import FormField from '../../components/FormField.vue';
import KeyReveal from '../../components/KeyReveal.vue';
import PageHeader from '../../components/PageHeader.vue';
import { useForm } from '../../composables/useForm.js';
import { useAuthStore } from '../../stores/auth.js';
import { useSiteStore } from '../../stores/site.js';

const auth = useAuthStore();
const site = useSiteStore();
const route = useRoute();
// Came from connecting RM (L13): fill in what RM sent, and lead back to the pairing page.
const linkCode = computed(() => (typeof route.query.link === 'string' ? route.query.link : ''));
// The browser's list leaves out UTC, which can be its own default (the server accepts it).
const timeZones = ['UTC', ...Intl.supportedValuesOf('timeZone').filter((z) => z !== 'UTC')];
const form = reactive({
  name: '',
  shortName: '',
  slug: '',
  website: '',
  nationalBody: '',
  timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
});
const confirmDifferent = ref(false);
const { busy, error, fields, run } = useForm();
/** @type {import('vue').Ref<{ club: import('../../api/clubs.js').MyClub, key: string | null } | null>} */
const done = ref(null);
/**
 * The waiting pairing RM opened this page with: registering connects RM to the new club in the
 * same press (ticked by default), instead of a second page with its own Connect button.
 * @type {import('vue').Ref<import('../../api/link.js').Pairing | null>}
 */
const pairing = ref(null);
const connectRm = ref(true);
/** RM was approved for the new club: `linked`, or `review` while the club waits for a check. */
/** @type {import('vue').Ref<'linked' | 'review' | null>} */
const connected = ref(null);
const connectError = ref('');
const connecting = ref(false);

// The slug: suggested from the name until the person types their own, checked as they go.
const slugTouched = ref(false);
/** @type {import('vue').Ref<import('../../api/clubs.js').SlugCheck | null>} */
const slugCheck = ref(null);
/** @type {AbortController | null} */
let pending = null;
/** @type {ReturnType<typeof setTimeout> | undefined} */
let timer;

/**
 * Check the address as the person types. After a name change, and until they type their own
 * address, ask for fresh suggestions (without the current one, which the server would leave out)
 * and use the first; setting it then runs an ordinary check of that address.
 * @param {boolean} suggest
 */
function scheduleCheck(suggest) {
  clearTimeout(timer);
  timer = setTimeout(async () => {
    pending?.abort();
    pending = new AbortController();
    const fresh = suggest && !slugTouched.value;
    try {
      const result = await checkSlug(
        { slug: fresh ? '' : form.slug, name: form.name, shortName: form.shortName },
        pending.signal,
      );
      if (fresh) {
        const suggested = result.suggestions[0] ?? form.slug;
        // A new address is checked by the slug watcher; the same one is checked here.
        if (suggested !== form.slug) form.slug = suggested;
        else scheduleCheck(false);
        return;
      }
      slugCheck.value = result;
    } catch {
      // Aborted or offline: the server checks again on submit.
    }
  }, 300);
}
watch(
  () => [form.name, form.shortName],
  () => scheduleCheck(true),
);
watch(
  () => form.slug,
  () => scheduleCheck(false),
);
onMounted(async () => {
  if (!linkCode.value) return;
  try {
    const found = await fetchPairing(linkCode.value);
    const { prefill } = found;
    // Not when RM brought an old club's RM 2.3 key: the pairing page offers to claim that club,
    // so connecting RM here by default could use the pairing up on the wrong club.
    if (found.status === 'waiting' && !found.oldClub) pairing.value = found;
    if (!form.name && prefill.clubName) form.name = prefill.clubName;
    if (!form.shortName && prefill.shortName) form.shortName = prefill.shortName;
  } catch {
    // An expired or mistyped code: the form works without it.
  }
});
onBeforeUnmount(() => {
  clearTimeout(timer);
  pending?.abort();
});

/** @param {string} value */
function setSlug(value) {
  slugTouched.value = true;
  form.slug = value.toLowerCase();
}

/** @param {string} slug */
function pick(slug) {
  slugTouched.value = true;
  form.slug = slug;
}

async function submit() {
  const result = await run(() =>
    registerClub({
      ...form,
      website: form.website || null,
      nationalBody: form.nationalBody || null,
      confirmDifferent: confirmDifferent.value,
    }),
  );
  if (!result) return;
  if (pairing.value && connectRm.value) {
    // Approve before showing the result page, so its Connect RM fallback never shows while the
    // approval is still under way.
    connecting.value = true;
    try {
      const approved = await approvePairing(linkCode.value, { club: result.club.slug });
      connected.value = approved.status;
    } catch (err) {
      // The club is registered either way; the Connect RM page can still approve it.
      connectError.value = err instanceof Error ? err.message : String(err);
    } finally {
      connecting.value = false;
    }
  }
  done.value = result;
}

const going = useForm();
async function goToClub() {
  const slug = done.value?.club.slug;
  if (!slug) return;
  const result = await going.run(() => startHandoff(slug));
  if (result) window.location.assign(result.url);
}
</script>

<template>
  <section class="stack" :class="linkCode ? 'wizard' : 'readable'" data-testid="register-club">
    <ConnectSteps v-if="linkCode" :current="connected ? 5 : done ? 4 : auth.user?.emailVerified ? 3 : 2" />
    <template v-if="done">
      <PageHeader :title="done.club.name" :description="done.club.url" />
      <template v-if="done.club.status === 'active'">
        <p>Your club is live, and you are its Admin.</p>
        <p v-if="connected" role="status" data-testid="register-connected">
          <strong>RM is connecting to {{ done.club.name }} now.</strong> You can close this page and
          go back to RM: it shows the club as connected in a few seconds.
        </p>
        <template v-else-if="linkCode">
          <p v-if="connectError" class="alert" role="alert">{{ connectError }}</p>
          <p>Now connect RM to it: RM gets the club key by itself.</p>
          <p>
            <RouterLink class="btn btn-primary" :to="`/link/${linkCode}`">Connect RM</RouterLink>
          </p>
        </template>
        <KeyReveal v-else-if="done.key" :secret="done.key" />
        <p v-if="going.error.value" class="alert" role="alert">{{ going.error.value }}</p>
        <!-- While connecting RM this leads away from the flow, so it is the quieter button. -->
        <button
          class="btn"
          :class="{ 'btn-primary': !linkCode || connected }"
          type="button"
          :disabled="going.busy.value"
          @click="goToClub"
        >
          Go to your club
        </button>
      </template>
      <template v-else>
        <p>
          Thanks. Your club looks close to one that is already on RM Live, so it is waiting for a
          quick check. We'll email you when it is live, usually within a day.
        </p>
        <p v-if="connected" role="status" data-testid="register-connected">
          RM is approved for it and connects by itself once the club is live.
        </p>
        <template v-else-if="linkCode">
          <p v-if="connectError" class="alert" role="alert">{{ connectError }}</p>
          <p>
            You can still <RouterLink :to="`/link/${linkCode}`">approve RM for it</RouterLink> now;
            RM connects by itself once the club is live.
          </p>
        </template>
        <p><RouterLink to="/account">Back to your account</RouterLink></p>
      </template>
    </template>

    <template v-else-if="site.kind !== 'platform'">
      <h1>Register a club</h1>
      <p>Clubs are registered on RM Live's main site.</p>
    </template>

    <template v-else>
      <PageHeader
        title="Register a club"
        description="Put your club's live results on RM Live. You become its first Admin."
      />
      <div v-if="auth.user && !auth.user.emailVerified" class="alert" role="status">
        Confirm your email address first: follow the link we sent you, or send a new one from
        <RouterLink to="/account">your account</RouterLink>.
      </div>
      <p v-if="error" class="alert" role="alert">{{ error }}</p>
      <form class="form" novalidate @submit.prevent="submit">
        <FormField v-model="form.name" label="Club name" hint="For example: Northwest Region SCCA" :error="fields.name" required />
        <FormField v-model="form.shortName" label="Short name" hint="For example: NWR" :error="fields.shortName" required />
        <div class="field" :class="{ 'field-invalid': fields.slug }">
          <label for="club-slug">Web address</label>
          <div class="slug-row">
            <input
              id="club-slug"
              :value="form.slug"
              autocomplete="off"
              spellcheck="false"
              required
              aria-describedby="club-slug-note"
              :aria-invalid="fields.slug || (slugCheck && slugCheck.slug === form.slug && !slugCheck.available) ? 'true' : undefined"
              @input="setSlug(/** @type {HTMLInputElement} */ ($event.target).value)"
            />
            <span class="muted">.axti.me</span>
          </div>
          <p id="club-slug-note" class="field-note" :class="{ 'field-error': fields.slug }" aria-live="polite">
            <template v-if="fields.slug">{{ fields.slug }}</template>
            <template v-else-if="slugCheck && slugCheck.slug === form.slug && form.slug">
              {{ slugCheck.available ? 'Available' : slugCheck.reason }}
            </template>
            <template v-else>Lower-case letters, digits and hyphens.</template>
          </p>
          <p v-if="slugCheck?.suggestions.length" class="suggestions">
            <span class="muted">Free:</span>
            <button
              v-for="s in slugCheck.suggestions"
              :key="s"
              class="btn btn-link"
              type="button"
              @click="pick(s)"
            >
              {{ s }}
            </button>
          </p>
        </div>
        <FormField v-model="form.website" label="Club website (optional)" type="url" autocomplete="url" :error="fields.website" />
        <FormField v-model="form.nationalBody" label="Sanctioning body (optional)" hint="For example: SCCA, NASA, BMW CCA" :error="fields.nationalBody" />
        <div class="field" :class="{ 'field-invalid': fields.timeZone }">
          <label for="club-tz">Time zone</label>
          <select id="club-tz" v-model="form.timeZone">
            <option v-for="tz in timeZones" :key="tz" :value="tz">{{ tz.replaceAll('_', ' ') }}</option>
          </select>
          <p v-if="fields.timeZone" class="field-note field-error">{{ fields.timeZone }}</p>
        </div>
        <div v-if="fields.confirmDifferent" class="alert stack" role="alert">
          <p>{{ fields.confirmDifferent }}</p>
          <p v-if="fields.claim">
            <RouterLink to="/claim">Claim it instead</RouterLink>: as one of its old Admins, or with its cloud key
          </p>
          <label class="check">
            <input v-model="confirmDifferent" type="checkbox" />
            This is a different club
          </label>
        </div>
        <label v-if="pairing" class="check" data-testid="register-connect-rm">
          <input v-model="connectRm" type="checkbox" />
          <span>
            Also connect <strong>{{ pairing.install.name }}</strong> to this club (RM shows the code
            {{ pairing.code }})
          </span>
        </label>
        <div class="form-actions">
          <button class="btn btn-primary" type="submit" :disabled="busy || connecting || (fields.confirmDifferent && !confirmDifferent)">
            {{ busy || connecting ? 'Registering…' : 'Register club' }}
          </button>
        </div>
      </form>
    </template>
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
.slug-row {
  display: flex;
  gap: var(--space-2);
  align-items: center;
}
.slug-row input {
  flex: 1;
}
.field-note {
  font-size: var(--font-size-1);
  color: var(--color-text-muted);
}
.field-error {
  color: var(--color-danger);
}
.suggestions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
  align-items: center;
}
</style>
