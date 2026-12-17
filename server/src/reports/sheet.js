// SPDX-License-Identifier: AGPL-3.0-only

// Reading the results sheet RM 2.3 posts (PR-01) back into rows, so a posted day can be shown
// like live results: sortable, searchable and with each driver's runs (PB-08). Many old posted
// days have nothing else left: the sheet is their only record.
//
// RM 2.3 writes every sheet from one template (rm `routes/api.js`, generateEventReport): a header,
// then three tables, `result-class`, `result-overall` and `result-pax`, each with a row per placed
// driver and the same run list. Its text is not escaped, and the overall and PAX rows miss a
// `</td>` after the class. The reader matches that template exactly and gives up (null) on
// anything else, so the page falls back to the sheet as it was posted rather than show a guess.

/**
 * A driver, in the shape live results use (web/src/domain/results.js Participant). The sheet has
 * no first/last split, car year or make, so the whole name is `firstName` and the whole car
 * description is `carModel`.
 * @typedef {object} SheetDriver
 * @property {number} id
 * @property {string} firstName
 * @property {string} lastName
 * @property {string} carNumber
 * @property {null} carYear
 * @property {string} carMake
 * @property {string} carModel
 * @property {string} carColor
 * @property {string} className
 * @property {string} paxClass The class group, when the driver was placed in one on PAX time.
 * @property {number} paxIndexE4
 * @property {boolean} isLadies
 * @property {boolean} isFun No PAX place.
 * @property {boolean} isRookie
 * @property {null} runGroupId
 * @property {number} bestMs
 * @property {number} bestPaxMs
 * @property {number} totalRuns
 * @property {number} countedRuns
 * @property {number} totalCones
 * @property {number} rankOverall
 * @property {number} diffOverallMs
 * @property {number} diffPrevOverallMs
 * @property {number} rankPax
 * @property {number} diffPaxMs
 * @property {number} diffPrevPaxMs
 * @property {number} rankClass
 * @property {number} diffClassMs
 * @property {number} diffPrevClassMs
 */

/**
 * A run, in the shape live results use (Run). The sheet has no run order across drivers, places
 * after each run or finish times.
 * @typedef {object} SheetRun
 * @property {number} id
 * @property {number} participantId
 * @property {number} runNumber
 * @property {number} driverRunNumber
 * @property {number} session
 * @property {'F'} status
 * @property {number} rawMs 0 for a DNF or OFF, whose time the sheet leaves out.
 * @property {number} cones
 * @property {'' | 'dnf' | 'off' | 'rerun'} penalty
 * @property {number} totalMs
 * @property {number} paxMs
 * @property {[]} coneHits
 * @property {null} finishedAt
 * @property {number} rankOverall
 * @property {number} rankClass
 * @property {number} rankPax
 * @property {number} rankOverallChange
 * @property {number} rankClassChange
 * @property {number} rankPaxChange
 * @property {number} timeOffBestMs How much this run improved the driver's best total.
 * @property {boolean} best The run the sheet marks as the driver's best.
 */

/**
 * @typedef {object} Sheet
 * @property {string} clubName
 * @property {string} eventName
 * @property {string} date As the sheet shows it (RM 2.3 wrote MM/DD/YYYY).
 * @property {number} conePenaltyMs Worked out from best runs with cones; 2000 when none has.
 * @property {SheetDriver[]} participants
 * @property {SheetRun[]} runs
 */

const HEADER =
  /<body><div style="float:right;">Participants: (\d+)<br\/>Runs: (\d+)<\/div><h1>([\s\S]*?)<\/h1><h2 style="margin-bottom:4px;">([\s\S]*?)<\/h2><h4 style="margin-top:0px;">([\s\S]*?)<\/h4>/;

const TABLE = {
  class:
    /<table id="result-class"><thead><tr><th colspan="7">Class<\/th><\/tr><tr><th>Position<\/th><th>Driver<\/th><th>Car<\/th><th>Best<\/th><th>Diff\.<\/th><th>Diff\. Prev\.<\/th><th>Raw Times<\/th><\/tr><\/thead><tbody>([\s\S]*?)<\/tbody><\/table>/,
  overall:
    /<table id="result-overall" style="display:none;"><thead><tr><th colspan="8">Overall<\/th><\/tr><tr><th>Rank<\/th><th>Class<\/th><th>Driver<\/th><th>Car<\/th><th>Best<\/th><th>Diff\.<\/th><th>Diff\. Prev\.<\/th><th>Raw Times<\/th><\/tr><\/thead><tbody>([\s\S]*?)<\/tbody><\/table>/,
  pax: /<table id="result-pax" style="display:none;"><thead><tr><th colspan="8">PAX<\/th><\/tr><tr><th>Rank<\/th><th>Class<\/th><th>Driver<\/th><th>Car<\/th><th>Best<\/th><th>Diff\.<\/th><th>Diff\. Prev\.<\/th><th>Raw Times<\/th><\/tr><\/thead><tbody>([\s\S]*?)<\/tbody><\/table>/,
};

// The cells after the place (and class): driver, car, best, gap to the leader, gap to the driver
// ahead, runs. The runs part can only match one way (no `[\s\S]*?` inside a repeat), so a broken
// row fails at once instead of backtracking for hours.
const CELLS =
  '<td nowrap>([\\s\\S]*?)</td><td nowrap>([\\s\\S]*?)</td><td><strong>([^<]*)</strong></td><td>([^<]*)</td><td>([^<]*)</td><td>((?:<div class="time(?: best)?">[^<]*(?:<span class="pen">[^<]*</span>[^<]*)*</div>)*)<div style="clear:left"></div></td></tr>';
// Later RM 2.3 builds mark trophy places in the class table with a T (`1T`).
const CLASS_ROW = new RegExp(`^<td align="center">(\\d+)T?</td>${CELLS}$`);
const RANKED_ROW = new RegExp(`^<td>(\\d+)</td><td>([^<]*)${CELLS}$`);
const DIVIDER = /^<td colspan="7">([^<]*)<\/td><\/tr>$/;
const RUN = /<div class="time( best)?">([\s\S]*?)<\/div>/g;
const RUN_TEXT =
  /^(?:(-?\d+\.\d+)(?: <span class="pen">\+(\d+)<\/span>)?( <span class="pen">RRN<\/span>)?|<span class="pen">(DNF|OFF)<\/span>)$/;
const TIME = /^\d+(?:\.\d+)?$/;
const GAP = /^(?:-|\+\d+(?:\.\d+)?)$/;

const ENTITIES = /** @type {Record<string, string>} */ ({
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
});

/**
 * The text a browser shows for a cell: entities decoded, whitespace collapsed. Tags are left as
 * text: RM wrote names unescaped, so a `<` in a cell is part of what someone typed.
 * @param {string} html
 */
function text(html) {
  return html
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name) => {
      if (name[0] !== '#') return ENTITIES[name.toLowerCase()] ?? whole;
      const code =
        name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : Number(name.slice(1));
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
    })
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Seconds as RM printed them (`45.123`, or a float's long tail like `45.12299999`) to whole ms.
 * @param {string} s
 */
const toMs = (s) => Math.round(Number(s) * 1000);

/** A gap cell: `-` for none, `+0.512`. @param {string} s */
const gapMs = (s) => (s === '-' ? 0 : toMs(s.slice(1)));

/**
 * One driver row in one table.
 * @typedef {object} Row
 * @property {string} key What ties the same driver's rows together across the three tables.
 * @property {number} rank
 * @property {string} className The class cell (overall and PAX tables) or the group (class table).
 * @property {string} name
 * @property {string} carNumber
 * @property {string} car
 * @property {number} bestMs
 * @property {number} gapMs
 * @property {number} gapPrevMs
 * @property {string} runsHtml
 */

/**
 * @param {string} body A table's tbody.
 * @param {'class' | 'overall' | 'pax'} table
 * @returns {Row[] | null}
 */
function readRows(body, table) {
  /** @type {Row[]} */
  const rows = [];
  let group = '';
  if (body === '') return rows;
  if (!body.startsWith('<tr class="')) return null;
  for (const chunk of body.slice('<tr class="'.length).split('<tr class="')) {
    if (chunk.startsWith('divider">')) {
      const m = table === 'class' ? DIVIDER.exec(chunk.slice('divider">'.length)) : null;
      if (!m) return null;
      group = text(m[1]);
      continue;
    }
    if (!chunk.startsWith('row">')) return null;
    const cells = chunk.slice('row">'.length);
    const m = table === 'class' ? CLASS_ROW.exec(cells) : RANKED_ROW.exec(cells);
    if (!m) return null;
    const [, rank, ...rest] = m;
    const className = table === 'class' ? group : text(rest.shift() ?? '');
    const [driver, car, best, gap, gapPrev, runsHtml] = rest;
    if (table === 'class' && !group) return null;
    if (!TIME.test(best) || !GAP.test(gap) || !GAP.test(gapPrev)) return null;
    // RM wrote `name #number`; the name may itself hold ` #`, the number is after the last one.
    // Later builds add the driver's class in the class table (`name #12 STR`), so only the
    // number's first word ties the rows together.
    const cut = driver.lastIndexOf(' #');
    if (cut < 0) return null;
    const name = text(driver.slice(0, cut));
    const carNumber = text(driver.slice(cut + 2));
    rows.push({
      key: [name, carNumber.split(' ')[0], car, runsHtml].join('\u0000'),
      rank: Number(rank),
      className,
      name,
      carNumber,
      car: text(car) === 'undefined' ? '' : text(car),
      bestMs: toMs(best),
      gapMs: gapMs(gap),
      gapPrevMs: gapMs(gapPrev),
      runsHtml,
    });
  }
  return rows;
}

/**
 * @param {string} runsHtml
 * @returns {{ rawMs: number, cones: number, penalty: SheetRun['penalty'], best: boolean }[] | null}
 */
function readRuns(runsHtml) {
  const runs = [];
  let end = 0;
  for (const m of runsHtml.matchAll(RUN)) {
    if (m.index !== end) return null;
    end = m.index + m[0].length;
    const t = RUN_TEXT.exec(m[2]);
    if (!t) return null;
    const [, raw, cones, rerun, flag] = t;
    runs.push({
      rawMs: raw ? toMs(raw) : 0,
      cones: cones ? Number(cones) : 0,
      penalty: /** @type {SheetRun['penalty']} */ (
        flag ? flag.toLowerCase() : rerun ? 'rerun' : ''
      ),
      best: m[1] !== undefined,
    });
  }
  return end === runsHtml.length ? runs : null;
}

/**
 * Read a posted RM 2.3 results sheet, or null when it isn't one this reader knows.
 * @param {string} html
 * @returns {Sheet | null}
 */
export function parseSheet(html) {
  const head = HEADER.exec(html);
  if (!head) return null;
  /** @type {Record<'class' | 'overall' | 'pax', Row[]>} */
  const tables = { class: [], overall: [], pax: [] };
  for (const name of /** @type {const} */ (['class', 'overall', 'pax'])) {
    const m = TABLE[name].exec(html);
    const rows = m ? readRows(m[1], name) : null;
    if (!rows) return null;
    tables[name] = rows;
  }

  // One driver per key, in overall order, then any only placed in their class.
  /** @type {Map<string, { overall?: Row, class?: Row, pax?: Row }>} */
  const byKey = new Map();
  for (const name of /** @type {const} */ (['overall', 'class', 'pax'])) {
    for (const row of tables[name]) {
      const entry = byKey.get(row.key) ?? {};
      if (entry[name]) return null; // Two drivers the sheet can't tell apart.
      entry[name] = row;
      byKey.set(row.key, entry);
    }
  }

  /** @type {SheetDriver[]} */
  const participants = [];
  /** @type {(ReturnType<typeof readRuns> & {})[]} */
  const runLists = [];
  for (const entry of byKey.values()) {
    const any = /** @type {Row} */ (entry.overall ?? entry.class ?? entry.pax);
    const runs = readRuns(any.runsHtml);
    if (!runs) return null;
    const className =
      entry.overall?.className || entry.pax?.className || entry.class?.className || '';
    const group = entry.class?.className ?? '';
    const bestMs = entry.overall?.bestMs ?? 0;
    const bestPaxMs = entry.pax?.bestMs ?? 0;
    // A class group other than the class is a PAX class. A group named like the class is one too
    // when its best was the PAX time (RM showed the PAX time for drivers placed on it).
    const onPax =
      group !== '' &&
      (group !== className ||
        (entry.class !== undefined &&
          bestPaxMs > 0 &&
          bestPaxMs !== bestMs &&
          entry.class.bestMs === bestPaxMs));
    participants.push({
      id: participants.length + 1,
      firstName: any.name,
      lastName: '',
      // Only in the class table, the number may have the class after it.
      carNumber: entry.overall || entry.pax ? any.carNumber : any.carNumber.split(' ')[0],
      carYear: null,
      carMake: '',
      carModel: any.car,
      carColor: '',
      className: className || group,
      paxClass: onPax ? group : '',
      paxIndexE4: 0,
      isLadies: false,
      isFun: !entry.pax,
      isRookie: false,
      runGroupId: null,
      bestMs: bestMs || (onPax ? 0 : (entry.class?.bestMs ?? 0)),
      bestPaxMs: bestPaxMs || (onPax ? (entry.class?.bestMs ?? 0) : 0),
      totalRuns: runs.length,
      countedRuns: runs.filter((r) => !r.penalty).length,
      totalCones: runs.reduce((sum, r) => sum + r.cones, 0),
      rankOverall: entry.overall?.rank ?? 0,
      diffOverallMs: entry.overall?.gapMs ?? 0,
      diffPrevOverallMs: entry.overall?.gapPrevMs ?? 0,
      rankPax: entry.pax?.rank ?? 0,
      diffPaxMs: entry.pax?.gapMs ?? 0,
      diffPrevPaxMs: entry.pax?.gapPrevMs ?? 0,
      rankClass: entry.class?.rank ?? 0,
      diffClassMs: entry.class?.gapMs ?? 0,
      diffPrevClassMs: entry.class?.gapPrevMs ?? 0,
    });
    runLists.push(runs);
  }

  // The sheet doesn't say the cone penalty; a best run with cones shows it (best = raw + cones ×
  // penalty). RM printed totals as floats, so each is rounded to a tenth of a second and the most
  // common wins. Without one, the usual 2 seconds.
  /** @type {Map<number, number>} */
  const seen = new Map();
  for (const [i, runs] of runLists.entries()) {
    const best = runs.find((r) => r.best && r.cones > 0 && !r.penalty);
    const total = participants[i].bestMs;
    if (!best || total <= best.rawMs) continue;
    const penalty = Math.round((total - best.rawMs) / best.cones / 100) * 100;
    seen.set(penalty, (seen.get(penalty) ?? 0) + 1);
  }
  let conePenaltyMs = 2000;
  let most = 0;
  for (const [penalty, count] of seen) {
    if (count > most) [conePenaltyMs, most] = [penalty, count];
  }

  /** @type {SheetRun[]} */
  const runs = [];
  for (const [i, list] of runLists.entries()) {
    let bestSoFar = 0;
    for (const [n, r] of list.entries()) {
      const counts = r.penalty === '' && r.rawMs > 0;
      const totalMs = counts ? r.rawMs + r.cones * conePenaltyMs : 0;
      const improvedBy = counts && bestSoFar > 0 && totalMs < bestSoFar ? bestSoFar - totalMs : 0;
      if (counts && (bestSoFar === 0 || totalMs < bestSoFar)) bestSoFar = totalMs;
      runs.push({
        id: runs.length + 1,
        participantId: participants[i].id,
        runNumber: n + 1,
        driverRunNumber: n + 1,
        session: 0,
        status: 'F',
        rawMs: r.rawMs,
        cones: r.cones,
        penalty: r.penalty,
        totalMs,
        paxMs: 0,
        coneHits: [],
        finishedAt: null,
        rankOverall: 0,
        rankClass: 0,
        rankPax: 0,
        rankOverallChange: 0,
        rankClassChange: 0,
        rankPaxChange: 0,
        timeOffBestMs: improvedBy,
        best: r.best,
      });
    }
  }

  return {
    clubName: text(head[3]),
    eventName: text(head[4]),
    date: text(head[5]),
    conePenaltyMs,
    participants,
    runs,
  };
}
