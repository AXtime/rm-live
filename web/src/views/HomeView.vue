<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- The home page for whichever site this is: a club's events on its address, and today's
     events, recent results and the clubs on the platform. -->
<script setup>
import ClubEvents from '../components/ClubEvents.vue';
import PlatformHome from '../components/PlatformHome.vue';
import { useSiteStore } from '../stores/site.js';

const site = useSiteStore();
</script>

<template>
  <section class="stack" data-testid="home">
    <template v-if="site.kind === 'club' && site.club">
      <h1>{{ site.club.name }}</h1>
      <ClubEvents />
    </template>
    <template v-else-if="site.kind === 'no-club'">
      <h1>No club uses this name yet</h1>
      <p class="readable">Check the address, or register your club on RM Live.</p>
    </template>
    <template v-else-if="site.kind === 'error'">
      <h1>RM Live</h1>
      <p class="alert">RM Live can't be reached right now. Try again in a moment.</p>
    </template>
    <template v-else>
      <h1>RM Live</h1>
      <p class="readable">Live autocross results from clubs using AXti.me RM.</p>
      <PlatformHome />
    </template>
  </section>
</template>
