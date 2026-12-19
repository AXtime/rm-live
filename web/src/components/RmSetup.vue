<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- How to connect RM to this club (L8): RM 3 with the club key, RM 2.3 with its own key. -->
<script setup>
const props = defineProps({ clubAddress: { type: String, required: true } });
</script>

<template>
  <section class="card stack" aria-labelledby="rm-setup-h" data-testid="rm-setup">
    <h2 id="rm-setup-h">Connecting RM</h2>
    <h3>AXti.me RM 3</h3>
    <ol>
      <li>In RM, open the club's settings and press <em>Connect to RM Live</em>. RM shows a code and opens this site.</li>
      <li>Sign in as one of the club's Admins, check the code, and press Connect. RM gets the club key by itself. No internet at the computer? Use a connect code (below).</li>
      <li>On an event's home page, turn on <em>Live results online</em>. Results appear at {{ props.clubAddress }} as runs finish.</li>
      <li>Cloud backups use the same key, from RM's backup page.</li>
    </ol>
    <h3>AXti.me RM 2.3</h3>
    <ol>
      <li>Make an RM 2.3 key below, or bring over your old cloud key under Cloud backups.</li>
      <li>In RM 2.3's settings, enter it as the Cloud Key. Live results and cloud backups then work as before. Turn on Online Live Results in each event's settings; Post Results then gives the event's live link instead of posting a page.</li>
    </ol>
  </section>
</template>
