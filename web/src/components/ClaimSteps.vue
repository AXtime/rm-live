<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- The steps of taking back an account and club from the old live.axti.me (L11), above each
     page of the flow: the email link, a password, the club, its address, its old results, and
     a look around. -->
<script setup>
import ConnectSteps from './ConnectSteps.vue';

defineProps({
  /** 1 to 6; 7 when everything is done. */
  current: { type: Number, required: true },
  centered: { type: Boolean, default: false },
});

const LABELS = [
  'Confirm your email',
  'Choose a password',
  'Pick your club',
  'Choose its address',
  'Old results',
  'Explore your club',
];
</script>

<template>
  <ConnectSteps :current="current" :centered="centered" :labels="LABELS" name="Claiming your club" />
</template>
