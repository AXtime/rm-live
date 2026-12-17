<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- How mail goes out (L27): SES's status (sandbox or production, the day's quota, sending on
     or paused) and what went out in the last 90 days, by kind, with no addresses. -->
<script setup>
import { onMounted, ref } from 'vue';
import { fetchSiteMail } from '../../api/siteAdmin.js';
import { useForm } from '../../composables/useForm.js';

/** @type {import('vue').Ref<import('../../api/siteAdmin.js').SiteMail | null>} */
const data = ref(null);
const page = useForm();

onMounted(async () => {
  const result = await page.run(fetchSiteMail);
  if (result) data.value = result;
});

/** @param {number} ms */
const when = (ms) => new Date(ms).toLocaleString();

/** Template names in words; others as they are. @type {Record<string, string>} */
const KINDS = {
  verifyEmail: 'Confirm your email',
  alreadyRegistered: 'Already registered',
  finishSignup: 'Finish signing up',
  resetPassword: 'Password reset',
  claimAccount: 'Claim your old account',
  rejoinAsked: 'Asked to rejoin',
  rejoinAnswered: 'Rejoin answered',
  passwordChanged: 'Password changed',
  emailChanged: 'New email address asked for',
  invitation: 'Club invitation',
  clubChanged: 'Club changed (to Admins)',
  clubApproved: 'Club approved',
  clubRejected: 'Club not approved',
  approvalNeeded: 'Club waiting for approval',
  announcement: 'News to club Admins',
  clubStatusChanged: 'Club suspended or back',
  photoReported: 'Photo reported',
  nightlyProblems: 'Nightly checks need a look',
};
</script>

<template>
  <section class="stack" aria-labelledby="mail-h" data-testid="site-mail">
    <h2 id="mail-h">How mail goes out</h2>
    <p v-if="page.error.value" class="alert" role="alert">{{ page.error.value }}</p>
    <template v-if="data">
      <p v-if="data.transport !== 'ses'" class="muted">
        Mail isn't sent on this server: it's written to the data folder (development).
      </p>
      <template v-else-if="data.ses">
        <p v-if="data.ses.error" class="alert" role="alert">{{ data.ses.error }}</p>
        <template v-if="data.ses.account">
          <p v-if="!data.ses.account.productionAccess" class="alert" role="alert">
            Amazon SES is in the sandbox: only verified addresses get mail, so sign-ups and claims
            from real clubs won't arrive.
          </p>
          <p v-if="!data.ses.account.sendingEnabled" class="alert" role="alert">
            Sending is paused for this SES account.
          </p>
          <p>
            Amazon SES, {{ data.ses.account.productionAccess ? 'production access' : 'sandbox' }} ·
            {{ data.ses.account.sentLast24Hours ?? '?' }} of {{ data.ses.account.max24HourSend ?? '?' }}
            sent in the last 24 hours · up to {{ data.ses.account.maxSendRate ?? '?' }} a second
            <template v-if="data.ses.account.enforcementStatus">
              · {{ data.ses.account.enforcementStatus.toLowerCase() }}</template>
          </p>
        </template>
      </template>

      <h3>Sent in the last {{ data.keepDays }} days</h3>
      <p v-if="!data.byKind.length" class="muted">Nothing yet.</p>
      <ul class="rows">
        <li v-for="k in data.byKind" :key="k.kind">
          <strong>{{ KINDS[k.kind] ?? k.kind }}</strong>: {{ k.sent }} sent<template v-if="k.failed">,
            <strong>{{ k.failed }} failed</strong> (last: {{ k.lastError }})</template>
          <span class="muted"> · last {{ when(k.lastAt) }}</span>
        </li>
      </ul>
      <template v-if="data.byDay.length">
        <h3>Last two weeks</h3>
        <ul class="rows">
          <li v-for="d in data.byDay" :key="d.day">
            {{ d.day }}: {{ d.sent }} sent<template v-if="d.failed">, <strong>{{ d.failed }} failed</strong></template>
          </li>
        </ul>
      </template>
    </template>
  </section>
</template>
