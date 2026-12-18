// SPDX-License-Identifier: AGPL-3.0-only

// What a follower's notification says: a run (A1) or an announcement (L36). Pure: no I/O, no clock.

/**
 * The parts of a run a notification is about. When any of them changes after followers were
 * told, they get a follow-up.
 * @param {Record<string, unknown>} run
 */
export function runState(run) {
  return `${Number(run.rawMs ?? 0)}|${Number(run.cones ?? 0)}|${String(run.penalty ?? '')}`;
}

/**
 * Milliseconds as seconds with three decimals: 48512 → "48.512".
 * @param {number} ms
 */
export function formatMs(ms) {
  const n = Math.max(0, Math.trunc(ms));
  return `${Math.floor(n / 1000)}.${String(n % 1000).padStart(3, '0')}`;
}

/** @param {number} n 1 → "1st", 12 → "12th", 23 → "23rd" */
export function ordinal(n) {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  return `${n}${{ 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] ?? 'th'}`;
}

/**
 * A run's result as a driver reads it: "48.512", "48.512 +1 = 50.512", "48.512 DNF", "rerun".
 * @param {{ rawMs?: number, cones?: number, totalMs?: number, penalty?: string }} run
 */
export function resultText(run) {
  const raw = formatMs(run.rawMs ?? 0);
  switch (run.penalty) {
    case 'rerun':
      return 'rerun';
    case 'dnf':
      return `${raw} DNF`;
    case 'off':
      return `${raw} off course`;
    default:
      return run.cones ? `${raw} +${run.cones} = ${formatMs(run.totalMs ?? 0)}` : raw;
  }
}

/**
 * The notification for a followed driver's run.
 * @param {object} input
 * @param {Record<string, any>} input.participant Results-sheet fields as RM sent them.
 * @param {Record<string, any>} input.run
 * @param {string} input.tag One per run: a follow-up replaces the earlier notification.
 * @param {boolean} input.update A follow-up to a run followers were already told about.
 * @param {string} input.url The event's live results.
 * @returns {{ title: string, body: string, url: string, tag: string }}
 */
export function runMessage({ participant, run, tag, update, url }) {
  const car = String(participant.carNumber ?? '').trim();
  const className = String(participant.className ?? '').trim();
  const name = [participant.firstName, participant.lastName]
    .map((s) => String(s ?? '').trim())
    .filter(Boolean)
    .join(' ');
  const title = [`#${car}${className ? ` ${className}` : ''}`, name].filter(Boolean).join(' · ');
  const number = Number(run.driverRunNumber) || Number(run.runNumber) || 0;
  const result = resultText(run);
  const lead = update ? `Update: run ${number} now ${result}` : `Run ${number}: ${result}`;
  const place = Number(participant.rankClass) || 0;
  // Day 2 or later of a multi-day event (L22): the place that decides the weekend comes too.
  const combined = Number(participant.rankCombinedClass) || 0;
  const places = [
    place && className ? `${ordinal(place)} in ${className}` : '',
    combined && className ? `${ordinal(combined)} combined` : '',
  ].filter(Boolean);
  const where = places.length ? ` · ${places.join(', ')}` : '';
  return {
    title,
    body: `${lead}${run.penalty === 'rerun' ? '' : where}`,
    url,
    tag,
  };
}

/**
 * The notification for something the event announced, in the words its page uses.
 * @param {object} input
 * @param {string} input.eventName
 * @param {string} input.text
 * @param {string} [input.group] The run group it's for; left out when it's for everyone.
 * @param {string} input.tag One per announcement.
 * @param {string} input.url The event's live results.
 * @returns {{ title: string, body: string, url: string, tag: string }}
 */
export function announcementMessage({ eventName, text, group, tag, url }) {
  return { title: eventName, body: group ? `${group}: ${text}` : text, url, tag };
}
