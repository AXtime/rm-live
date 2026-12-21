<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- Claim your old account and club (L11): one place for everyone who used the old
     live.axti.me. Logged out, it offers the two ways in: the email of an old account (a
     password-reset link that comes back here), or the club's RM 2.3 cloud key (with an account
     of your own). Logged in, it walks through the rest one step at a time: pick the club, choose
     its address, decide about its old results, then look around. Nothing is claimed, renamed or
     shown until the last step's button. -->
<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { requestAccountClaim, resendVerification } from '../../api/auth.js';
import {
  askToRejoin,
  checkClaim,
  checkSlug,
  claimClub,
  fetchMyClubs,
  fetchRejoins,
  startHandoff,
} from '../../api/clubs.js';
import ClaimSteps from '../../components/ClaimSteps.vue';
import FormField from '../../components/FormField.vue';
import HumanCheck from '../../components/HumanCheck.vue';
import KeyReveal from '../../components/KeyReveal.vue';
import PageHeader from '../../components/PageHeader.vue';
import { useForm } from '../../composables/useForm.js';
import { useAuthStore } from '../../stores/auth.js';

const route = useRoute();
const auth = useAuthStore();
const timeZones = ['UTC', ...Intl.supportedValuesOf('timeZone').filter((z) => z !== 'UTC')];
/** Where sign-up and log in come back to, ready for the cloud key. */
const back = { next: '/claim?with=key' };

// --- Logged out: the two ways in ---

const email = ref('');
const sent = ref(false);
const mail = useForm();
/** @type {import('vue').Ref<InstanceType<typeof HumanCheck> | null>} */
const human = ref(null);
async function sendLink() {
  const ok = await mail.run(async () => {
    const token = (await human.value?.getToken()) ?? '';
    await requestAccountClaim(email.value, token);
    return true;
  });
  human.value?.reset();
  if (ok) sent.value = true;
}

// --- Logged in, email not confirmed yet ---

const resend = useForm();
const resent = ref(false);
async function resendLink() {
  if (await resend.run(async () => (await resendVerification(), true))) resent.value = true;
}

// --- Logged in and confirmed: the steps ---

/** The clubs from the old site this person ran, waiting for them. */
/** @type {import('vue').Ref<import('../../api/clubs.js').MyClub[] | null>} */
const waiting = ref(null);
const form = reactive({
  /** A waiting club's slug, or '' for "I have a cloud key". */
  club: '',
  key: '',
  timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  address: '',
  show: /** @type {'' | 'show' | 'hide'} */ (''),
});
/** Clubs this person ran that someone else already brought back: they ask to rejoin. */
/** @type {import('vue').Ref<import('../../api/clubs.js').RejoinClub[]>} */
const alreadyBack = ref([]);
const asking = useForm();
/** @param {import('../../api/clubs.js').RejoinClub} c */
async function ask(c) {
  if (await asking.run(async () => (await askToRejoin(c.slug), true))) c.asked = true;
}
/** 3 pick, 4 address, 5 old results, 6 done: a look around. */
const step = ref(3);
/** @type {import('vue').Ref<import('../../api/clubs.js').ClaimCheck | null>} */
const found = ref(null);
/** @type {import('vue').Ref<{ club: import('../../api/clubs.js').MyClub, key: string, oldResultsShown: boolean } | null>} */
const done = ref(null);
const page = useForm();
const { busy, error, fields, run } = useForm();
const heading = ref(/** @type {HTMLElement | null} */ (null));

const which = computed(() => (form.club ? { slug: form.club } : { key: form.key }));

onMounted(async () => {
  if (!auth.user?.emailVerified) return;
  const result = await page.run(async () => {
    const [mine, rejoin] = await Promise.all([fetchMyClubs(), fetchRejoins()]);
    alreadyBack.value = rejoin.clubs;
    return mine;
  });
  if (!result) return;
  waiting.value = result.clubs.filter((c) => c.unclaimed && c.role === 'admin');
  const asked = typeof route.query.slug === 'string' ? route.query.slug : '';
  const pick = route.query.with === 'key' ? null : waiting.value.find((c) => c.slug === asked);
  form.club = pick?.slug ?? (route.query.with === 'key' ? '' : (waiting.value[0]?.slug ?? ''));
});

/** Move to a step and put the screen reader and keyboard at its heading. @param {number} n */
function go(n) {
  step.value = n;
  requestAnimationFrame(() => heading.value?.focus());
}

async function checkClub() {
  const result = await run(() => checkClaim(which.value));
  if (!result) return;
  // A different club than last time starts its choices again.
  if (found.value?.club.slug !== result.club.slug) {
    form.address = result.club.slug;
    form.show = '';
  }
  found.value = result;
  go(4);
}

// The address: checked as it is typed. The club's own (the import's guess) is free for it.
/** @type {import('vue').Ref<import('../../api/clubs.js').SlugCheck | null>} */
const slugCheck = ref(null);
/** @type {AbortController | null} */
let pending = null;
/** @type {ReturnType<typeof setTimeout> | undefined} */
let timer;
watch(
  () => form.address,
  (slug) => {
    clearTimeout(timer);
    slugCheck.value = null;
    // A refused address's error goes once it is changed, so Next works again.
    if (fields.value.address) {
      const { address: _gone, ...rest } = fields.value;
      fields.value = rest;
    }
    if (!slug || slug === found.value?.club.slug) return;
    timer = setTimeout(async () => {
      pending?.abort();
      pending = new AbortController();
      try {
        slugCheck.value = await checkSlug({ slug }, pending.signal);
      } catch {
        // Aborted or offline: the server checks again when claiming.
      }
    }, 300);
  },
);
onBeforeUnmount(() => {
  clearTimeout(timer);
  pending?.abort();
});
const addressNote = computed(() => {
  if (fields.value.address) return fields.value.address;
  if (form.address && form.address === found.value?.club.slug) return 'Free for your club';
  if (slugCheck.value && slugCheck.value.slug === form.address) {
    return slugCheck.value.available ? 'Free' : (slugCheck.value.reason ?? '');
  }
  return 'Lower-case letters, digits and hyphens.';
});
const addressTaken = computed(
  () =>
    !!fields.value.address ||
    (!!slugCheck.value && slugCheck.value.slug === form.address && !slugCheck.value.available),
);
/** The part after the address, from the club's link: `.axti.me` on the live site. */
const domain = computed(() => {
  if (!found.value) return '';
  const host = new URL(found.value.club.url).host;
  return host.slice(host.indexOf('.'));
});
const hasHistory = computed(() => !!found.value && found.value.events + found.value.reports > 0);

async function claim() {
  const result = await run(() =>
    claimClub({
      ...which.value,
      timeZone: form.timeZone,
      address: form.address.trim().toLowerCase(),
      showOldResults: form.show === 'show',
    }),
  );
  if (result) {
    done.value = result;
    waiting.value = waiting.value?.filter((c) => c.slug !== form.club) ?? null;
    go(6);
    return;
  }
  // Back to the step whose answer was refused.
  if (fields.value.address) go(4);
  else if (fields.value.key || fields.value.timeZone) go(3);
}

/** Start again for the next club waiting for this person. */
function claimNext() {
  done.value = null;
  found.value = null;
  form.club = waiting.value?.[0]?.slug ?? '';
  form.key = '';
  go(3);
}

const going = useForm();
async function openAdmin() {
  const slug = done.value?.club.slug;
  if (!slug) return;
  const result = await going.run(() => startHandoff(slug));
  if (result) window.location.assign(result.url);
}

/** @param {number} n @param {string} one @param {string} many */
const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;

const current = computed(() => {
  if (!auth.user) return 1;
  if (!auth.user.emailVerified) return 1;
  return step.value;
});
</script>

<template>
  <section class="stack wizard" data-testid="claim">
    <ClaimSteps :current="current" />

    <!-- Logged out: the two ways in. -->
    <template v-if="!auth.user">
      <PageHeader
        title="Claim your old account and club"
        description="Used the old live.axti.me? Your account, your club, and its events, results and RM 2.3 backups from the old site are waiting here. Nothing is public until you say so."
      />
      <div class="ways">
        <section class="card stack" aria-labelledby="by-email-h" data-testid="claim-by-email">
          <h2 id="by-email-h"><span class="way">Option 1</span> I had an account</h2>
          <template v-if="sent">
            <p role="status">
              <strong>Check your email.</strong> If <strong>{{ email }}</strong> had an account on
              the old site, a link to claim it is on its way. It works for 1 hour.
            </p>
            <p class="muted">
              Nothing after a few minutes? Check your spam folder, try another address you may have
              used, or use your club's cloud key.
            </p>
            <p>
              <button class="btn btn-link" type="button" @click="sent = false">Try another address</button>
            </p>
          </template>
          <form v-else class="form" novalidate @submit.prevent="sendLink">
            <p>
              Enter the email you used on the old site. We'll send a link to choose a new password:
              that proves the address is yours. Your old password isn't used.
            </p>
            <p v-if="mail.error.value" class="alert" role="alert">{{ mail.error.value }}</p>
            <FormField
              v-model="email"
              label="Email on the old site"
              type="email"
              autocomplete="email"
              :error="mail.fields.value.email"
              required
            />
            <HumanCheck ref="human" :error="mail.fields.value.humanCheck" />
            <div class="form-actions">
              <button class="btn btn-primary" type="submit" :disabled="mail.busy.value">
                {{ mail.busy.value ? 'Sending…' : 'Send my link' }}
              </button>
            </div>
          </form>
        </section>

        <section class="card stack" aria-labelledby="by-key-h" data-testid="claim-by-key">
          <h2 id="by-key-h"><span class="way">Option 2</span> I have the club's cloud key</h2>
          <p>
            The cloud key from RM 2.3 (Settings, Cloud) brings your club back, even if nobody's
            account came over. Create an account or log in first; this page comes back for the key.
          </p>
          <div class="form-actions">
            <RouterLink class="btn btn-primary" :to="{ path: '/signup', query: back }">Create an account</RouterLink>
            <RouterLink class="btn" :to="{ path: '/login', query: back }">Log in</RouterLink>
          </div>
        </section>
      </div>
      <p class="muted">
        Already chose a password from your link?
        <RouterLink :to="{ path: '/login', query: { next: '/claim' } }">Log in</RouterLink> to carry
        on. New club? <RouterLink to="/clubs/new">Register it</RouterLink> instead.
      </p>
    </template>

    <!-- Logged in, address not confirmed. -->
    <section v-else-if="!auth.user.emailVerified" class="card stack">
      <h1>Confirm your email</h1>
      <p>
        Follow the link we sent to <strong>{{ auth.user.email }}</strong>, then come back here.
      </p>
      <p v-if="resent" role="status">A new link is on its way.</p>
      <p v-if="resend.error.value" class="alert" role="alert">{{ resend.error.value }}</p>
      <p v-if="!resent">
        <button class="btn" type="button" :disabled="resend.busy.value" @click="resendLink">
          Send the link again
        </button>
      </p>
    </section>

    <p v-else-if="page.error.value" class="alert" role="alert">{{ page.error.value }}</p>

    <template v-else-if="waiting">
      <p v-if="error" class="alert" role="alert">{{ error }}</p>

      <!-- Step 3, first: clubs someone else already brought back. Their Admins decide. -->
      <section v-if="step === 3 && alreadyBack.length" class="card stack" aria-labelledby="back-h" data-testid="claim-rejoin">
        <h2 id="back-h">Already back</h2>
        <p>
          Someone else brought {{ alreadyBack.length === 1 ? 'this club' : 'these clubs' }} back, so
          {{ alreadyBack.length === 1 ? 'its' : 'their' }} Admins now decide who helps run
          {{ alreadyBack.length === 1 ? 'it' : 'them' }}. Ask to rejoin, and they'll get an email to let
          you in.
        </p>
        <p v-if="asking.error.value" class="alert" role="alert">{{ asking.error.value }}</p>
        <ul class="rows back-list">
          <li v-for="c in alreadyBack" :key="c.slug" class="row" data-testid="rejoin-club">
            <div>
              <strong>{{ c.name }}</strong>
              <div class="muted">You were {{ c.role === 'admin' ? 'an Admin' : 'a Manager' }} on the old site</div>
            </div>
            <p v-if="c.asked" class="muted" role="status">Asked. Waiting for its Admins.</p>
            <button v-else class="btn btn-primary" type="button" :disabled="asking.busy.value" @click="ask(c)">
              Ask to rejoin
            </button>
          </li>
        </ul>
      </section>

      <!-- Step 3: which club. -->
      <form v-if="step === 3" class="card stack" novalidate data-testid="claim-pick" @submit.prevent="checkClub">
        <h1 ref="heading" tabindex="-1">Pick your club</h1>
        <p v-if="waiting.length">
          Your email and password are set. These clubs you ran on the old site are waiting for you.
        </p>
        <p v-else-if="alreadyBack.length">
          No other club you ran on the old site is waiting to come back. To bring back another
          club, enter its RM 2.3 cloud key.
        </p>
        <p v-else>
          None of the clubs you ran on the old site are waiting here: they may be back already, or
          your account wasn't one of their Admins. Your club's RM 2.3 cloud key brings it back.
        </p>
        <fieldset v-if="waiting.length" class="choices">
          <legend class="visually-hidden">Club</legend>
          <label v-for="c in waiting" :key="c.slug" class="check">
            <input v-model="form.club" type="radio" name="club" :value="c.slug" />
            {{ c.name }}
          </label>
          <label class="check">
            <input v-model="form.club" type="radio" name="club" value="" />
            Another club: I have its cloud key
          </label>
        </fieldset>
        <FormField
          v-if="!form.club"
          v-model="form.key"
          label="RM 2.3 cloud key"
          hint="In RM 2.3: Settings, Cloud."
          autocomplete="off"
          :error="fields.key"
          required
        />
        <div class="field" :class="{ 'field-invalid': fields.timeZone }">
          <label for="claim-tz">The club's time zone</label>
          <select id="claim-tz" v-model="form.timeZone">
            <option v-for="z in timeZones" :key="z" :value="z">{{ z.replaceAll('_', ' ') }}</option>
          </select>
          <p class="field-note" :class="{ 'field-error': fields.timeZone }">
            {{ fields.timeZone || 'For the dates and times on your club’s pages.' }}
          </p>
        </div>
        <div class="form-actions">
          <button class="btn btn-primary" type="submit" :disabled="busy || (!form.club && !form.key.trim())">
            {{ busy ? 'Looking…' : 'Next' }}
          </button>
        </div>
      </form>

      <!-- Step 4: its address. -->
      <form v-else-if="step === 4 && found" class="card stack" novalidate data-testid="claim-address" @submit.prevent="go(5)">
        <h1 ref="heading" tabindex="-1">Choose its address</h1>
        <p>
          <strong>{{ found.club.name }}</strong> gets its own web address for its live results,
          posted results and standings. There is nothing to set up: it works as soon as the club is
          back. Choose it with care, as it stays once the club is back.
        </p>
        <div class="field" :class="{ 'field-invalid': addressTaken }">
          <label for="claim-address">Web address</label>
          <div class="slug-row">
            <input
              id="claim-address"
              v-model.trim="form.address"
              autocomplete="off"
              spellcheck="false"
              required
              aria-describedby="claim-address-note"
              :aria-invalid="addressTaken ? 'true' : undefined"
            />
            <span class="muted">{{ domain }}</span>
          </div>
          <p id="claim-address-note" class="field-note" :class="{ 'field-error': addressTaken }" aria-live="polite">
            {{ addressNote }}
          </p>
        </div>
        <div class="form-actions">
          <button class="btn" type="button" @click="go(3)">Back</button>
          <button class="btn btn-primary" type="submit" :disabled="!form.address || addressTaken">Next</button>
        </div>
      </form>

      <!-- Step 5: its old results, and the claim. -->
      <form v-else-if="step === 5 && found" class="card stack" novalidate data-testid="claim-results" @submit.prevent="claim">
        <h1 ref="heading" tabindex="-1">Old results</h1>
        <template v-if="hasHistory">
          <p>
            {{ found.club.name }} had {{ count(found.events, 'event', 'events') }} and
            {{ count(found.reports, 'posted results sheet', 'posted results sheets') }} on the old
            site. Should drivers see them on {{ form.address }}{{ domain }}?
          </p>
          <fieldset class="choices">
            <legend class="visually-hidden">Old results</legend>
            <label class="check check-top">
              <input v-model="form.show" type="radio" name="show" value="show" />
              <span>Show them now <span class="muted">· old live.axti.me links to them work again</span></span>
            </label>
            <label class="check check-top">
              <input v-model="form.show" type="radio" name="show" value="hide" />
              <span>Keep them hidden for now <span class="muted">· show them later from your club's admin page</span></span>
            </label>
          </fieldset>
        </template>
        <p v-else>{{ found.club.name }} has no events or results from the old site, so there is nothing to show.</p>
        <p v-if="found.backups" class="muted">
          {{ count(found.backups, 'RM 2.3 backup', 'RM 2.3 backups') }} from the old site come with
          it. Only the club's Admins can see them.
        </p>
        <p class="muted">
          You become the club's Admin, and it gets a new key for RM 3. Laptops still set up with the
          old cloud key keep working with RM 2.3.
        </p>
        <div class="form-actions">
          <button class="btn" type="button" :disabled="busy" @click="go(4)">Back</button>
          <button class="btn btn-primary" type="submit" :disabled="busy || (hasHistory && !form.show)">
            {{ busy ? 'Bringing it back…' : `Bring back ${found.club.name}` }}
          </button>
        </div>
      </form>

      <!-- Done: step 6, a look around. -->
      <section v-else-if="done" class="card stack" data-testid="claim-done">
        <h1 ref="heading" tabindex="-1">{{ done.club.name }} is back</h1>
        <ul class="done-list">
          <li>You are its Admin.</li>
          <li>Its address is <a :href="done.club.url">{{ done.club.url.replace(/^https?:\/\//, '').replace(/\/$/, '') }}</a>.</li>
          <li v-if="hasHistory && done.oldResultsShown">Its old events and results are on its pages.</li>
          <li v-else-if="hasHistory">Its old events and results are kept, hidden until you show them.</li>
          <li v-if="found?.backups">Its RM 2.3 backups are under Cloud backups on its admin page.</li>
        </ul>
        <h2>Explore your club</h2>
        <p>
          Its admin page has everything from the old site and more: its events and posted results
          (show or hide them), cloud backups, the people who help run it, and connecting RM.
        </p>
        <div class="form-actions">
          <button class="btn btn-primary" type="button" :disabled="going.busy.value" @click="openAdmin">
            Open your club's admin page
          </button>
          <a class="btn" :href="done.club.url">See your club's page</a>
        </div>
        <p v-if="going.error.value" class="alert" role="alert">{{ going.error.value }}</p>
        <details class="stack">
          <summary>The club's new RM 3 key</summary>
          <p class="muted">
            You only need it to paste into RM 3 by hand. RM 3 usually connects with a short code
            instead: see Connecting RM on your club's admin page.
          </p>
          <KeyReveal :secret="done.key" />
        </details>
        <p v-if="waiting.length" class="muted">
          Another club is waiting for you.
          <button class="btn btn-link" type="button" @click="claimNext">
            Claim it next
          </button>
        </p>
      </section>
    </template>

    <p v-else class="muted">Loading…</p>
  </section>
</template>

<style scoped>
.ways {
  display: grid;
  gap: var(--space-4);
  align-items: start;
}
@media (min-width: 48rem) {
  .ways {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
.ways h2 {
  display: grid;
  margin: 0;
}
.way {
  font-size: var(--font-size-0);
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--color-accent);
}
h1:focus {
  outline: none;
}
.choices {
  border: 0;
  margin: 0;
  padding: 0;
}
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
  min-width: 0;
}
.field-note {
  font-size: var(--font-size-1);
  color: var(--color-text-muted);
}
.field-error {
  color: var(--color-danger);
}
.back-list {
  margin-top: var(--space-4);
}
.row p {
  margin: 0;
}
.done-list {
  display: grid;
  gap: var(--space-1);
  padding-left: var(--space-5);
}
summary {
  cursor: pointer;
  font-weight: 600;
}
</style>
