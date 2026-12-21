<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- What RM Live keeps and why (L10). Keep this in step with the code: every item here is
     something the server or the web app does. -->
<script setup>
import { useSiteStore } from '../stores/site.js';

const site = useSiteStore();
</script>

<template>
  <article class="stack readable" data-testid="privacy">
    <h1>Privacy</h1>
    <p>
      RM Live shows autocross results that clubs publish from AXti.me RM, and keeps club accounts
      and RM's cloud backups. This page says what it keeps and why.
    </p>

    <h2>Results</h2>
    <p>
      A club's RM sends what goes on a results sheet: drivers' names, car, number, class, run
      times, penalties and ranks. Nothing else from RM's registration is sent: no member numbers,
      contact details, notes or payments. What the club announces during the event ("Blue: head to
      grid") comes along too. The club decides which events are published, and its
      Admins and Managers can hide or delete them. If you'd like your name taken off a result, ask
      the club that ran the event.
    </p>

    <h2>Accounts</h2>
    <p>
      If you help run a club, your account keeps your name, email address and a scrambled form of
      your password (never the password itself), which clubs you help run, and when you last
      logged in. Changes to a club (people, keys, details, events) are recorded with who made them
      and the network address they came from, so a club's Admins and the site admin can see what
      happened. A site admin can see every account.
    </p>

    <h2>Backups</h2>
    <p>
      Clubs can keep backups of RM's data here. They hold the club's whole RM database, which can
      include members' contact details, so they are encrypted before they're stored and only the
      club's Admins and Managers can download them.
    </p>

    <h2>Timer recordings</h2>
    <p>
      RM's timer test can send a recording of what a club's timer sent, with the timer's name and
      anything the sender typed (a club name, a note). Nothing else about the sender is kept with
      it. Recordings are encrypted, only RM Live's site admins can see them, and they are never
      published. Senders agree they may be used, anonymized, to test RM's timer support.
    </p>

    <h2>Cookies and your browser</h2>
    <p>
      Logging in sets one cookie that keeps you logged in for up to 30 days. RM Live doesn't use
      advertising or analytics, and nothing on the site tracks you. Your browser also remembers
      your theme, the drivers you chose to watch and the announcements you closed; those stay on your device.
    </p>
    <p>
      The forms to create an account, log in, reset a password, claim an old account and accept an
      invitation use Cloudflare Turnstile to check that a person, not a script, is sending them.
      Cloudflare looks at your browser and connection for that check only, under
      <a href="https://www.cloudflare.com/turnstile-privacy-policy/">its Turnstile privacy policy</a>; it sets
      no tracking cookie, and RM Live keeps nothing from it.
    </p>

    <h2>Notifications</h2>
    <p>
      If you ask to be notified of a driver's runs, which brings the event's announcements too, your browser gives RM Live an address its push
      service delivers to, and RM Live keeps it with the car numbers you follow at that event. No
      name or email goes with them. Each notification goes from RM Live straight to your
      browser's own push service (Google, Apple, Mozilla or Microsoft), encrypted so only your
      browser can read it. Follows are deleted a week after the event, and the browser's address
      30 days after its last follow. Stop notifications on the driver, or block them in your
      browser, to end them sooner.
    </p>

    <h2>Email</h2>
    <p>
      RM Live emails you about your account and the clubs you help run. Club Admins may also get
      occasional news about RM Live, with a link in each to stop it.
    </p>

    <h2>Who handles the data</h2>
    <p>
      Email is sent through Amazon SES. The server's database is copied each night, encrypted, to
      the same file storage as the backups. Server logs keep network addresses for a short time,
      to deal with abuse, and are overwritten as they fill.
    </p>

    <p v-if="site.contact">
      Questions, or want something removed? Write to
      <a :href="`mailto:${site.contact}`">{{ site.contact }}</a>.
    </p>
    <p>
      RM Live is free software; you can read exactly what it does in its
      <a :href="site.source?.url ?? 'https://github.com/AXtime/rm-live'" rel="noopener">source code</a>.
    </p>
  </article>
</template>
