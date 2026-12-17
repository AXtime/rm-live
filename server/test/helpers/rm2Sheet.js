// SPDX-License-Identifier: AGPL-3.0-only

// Makes results sheets laid out like the ones RM 2.3 posts (PR-01), with made-up drivers, for the
// sheet reader's tests. The layout follows the 860 sheets from the old site; none of their data is
// used.

/**
 * @typedef {object} SheetEntry
 * @property {string} name Written as is, unescaped, as RM did.
 * @property {string} number
 * @property {string} car
 * @property {string} className
 * @property {string} [group] The class table's group (a PAX class), when not the class.
 * @property {string} best Raw best (overall).
 * @property {string} [paxBest]
 * @property {string} [classBest] What the class table shows; the raw best by default.
 * @property {[number, string, string]} [overall] Rank, gap, gap to previous; left out = not placed.
 * @property {[number | string, string, string]} [inClass]
 * @property {[number, string, string]} [pax]
 * @property {string} [classNumber] What follows `#` in the class table (later builds add the class).
 * @property {string[]} runs Each run's cell: `45.123`, `45.123 +1`, `DNF`, `OFF`, `46.000 RRN`;
 *   a leading `*` marks the best.
 */

/** @param {string} run */
function runHtml(run) {
  const best = run.startsWith('*');
  const [time, ...flags] = (best ? run.slice(1) : run).split(' ');
  const inner =
    time === 'DNF' || time === 'OFF'
      ? `<span class="pen">${time}</span>`
      : [time, ...flags.map((f) => `<span class="pen">${f}</span>`)].join(' ');
  return `<div class="time${best ? ' best' : ''}">${inner}</div>`;
}

/** @param {SheetEntry} e @param {string} number @param {string} best @param {[number | string, string, string]} place */
const cells = (e, number, best, place) =>
  `<td nowrap>${e.name} #${number}</td><td nowrap>${e.car}</td><td><strong>${best}</strong></td><td>${place[1]}</td><td>${place[2]}</td><td>${e.runs.map(runHtml).join('')}<div style="clear:left"></div></td></tr>`;

/**
 * A whole sheet.
 * @param {{ club?: string, event?: string, date?: string, entries: SheetEntry[] }} sheet
 */
export function rm2Sheet({
  club = 'Test Region',
  event = '2015 Test #1',
  date = '04/24/2015',
  entries,
}) {
  const classRows = [];
  let group = '';
  for (const e of entries.filter((x) => x.inClass)) {
    const g = e.group ?? e.className;
    if (g !== group) {
      classRows.push(`<tr class="divider"><td colspan="7">${g}</td></tr>`);
      group = g;
    }
    const place = /** @type {[number | string, string, string]} */ (e.inClass);
    classRows.push(
      `<tr class="row"><td align="center">${place[0]}</td>${cells(e, e.classNumber ?? e.number, e.classBest ?? e.best, place)}`,
    );
  }
  /** @param {'overall' | 'pax'} key */
  const ranked = (key) =>
    entries
      .filter((e) => e[key])
      .sort((a, b) => Number(a[key]?.[0]) - Number(b[key]?.[0]))
      .map((e) => {
        const place = /** @type {[number, string, string]} */ (e[key]);
        const best = key === 'pax' ? (e.paxBest ?? e.best) : e.best;
        return `<tr class="row"><td>${place[0]}</td><td>${e.className}${cells(e, e.number, best, place)}`;
      })
      .join('');
  const head = (id, title, cols) =>
    `<table id="result-${id}"${id === 'class' ? '' : ' style="display:none;"'}><thead><tr><th colspan="${cols.length}">${title}</th></tr><tr>${cols.map((c) => `<th>${c}</th>`).join('')}</tr></thead><tbody>`;
  const rankedCols = [
    'Rank',
    'Class',
    'Driver',
    'Car',
    'Best',
    'Diff.',
    'Diff. Prev.',
    'Raw Times',
  ];
  return [
    `<html><head><title>AXti.me Event Results:  ${event}</title><style>.time{float:left;}</style></head>`,
    `<body><div style="float:right;">Participants: ${entries.length}<br/>Runs: ${entries.reduce((n, e) => n + e.runs.length, 0)}</div>`,
    `<h1>${club}</h1><h2 style="margin-bottom:4px;">${event}</h2><h4 style="margin-top:0px;">${date}</h4><div class="clearfix"></div>`,
    '<p><button class="btn btn-large btn-info" onclick="showo()">Overall</button></p>',
    head('class', 'Class', [
      'Position',
      'Driver',
      'Car',
      'Best',
      'Diff.',
      'Diff. Prev.',
      'Raw Times',
    ]),
    `${classRows.join('')}</tbody></table>`,
    head('overall', 'Overall', rankedCols),
    `${ranked('overall')}</tbody></table>`,
    head('pax', 'PAX', rankedCols),
    `${ranked('pax')}</tbody></table><div>Created by <a href="http://www.axti.me">AXti.me</a></div>`,
    '<script>function showo(){}</script></body></html>',
  ].join('');
}

/** A small event with every case the reader handles. */
export const SAMPLE_ENTRIES = /** @type {SheetEntry[]} */ ([
  {
    name: 'Ada Lovelace',
    number: '12',
    car: '1999 Mazda Miata',
    className: 'STR',
    group: 'PRO',
    best: '45.5',
    paxBest: '38.948',
    classBest: '38.948',
    overall: [1, '-', '-'],
    inClass: [1, '-', '-'],
    pax: [1, '-', '-'],
    runs: ['47.010', '*43.500 +1', 'DNF', '44.900 +1 RRN'],
  },
  {
    name: 'Grace Hopper',
    number: '7',
    car: 'undefined',
    className: 'SS',
    best: '46.12299999999999',
    paxBest: '39.94',
    overall: [2, '+0.623', '+0.623'],
    inClass: ['1T', '-', '-'],
    classNumber: '7 SS',
    pax: [2, '+0.992', '+0.992'],
    runs: ['OFF', '*46.123', '-1.500'],
  },
  {
    name: 'Tom &amp; Jerry #2',
    number: '99',
    car: '2010 Honda Fit',
    className: 'FUN',
    best: '60.000',
    overall: [3, '+14.5', '+13.877'],
    inClass: [1, '-', '-'],
    runs: ['*60.000'],
  },
]);
