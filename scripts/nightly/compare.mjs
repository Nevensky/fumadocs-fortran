// The nightly run's comparisons (SPEC §3.2), pure: nothing is read or printed here, so that test/nightly.test.mjs
// checks them on plain objects, and scripts/nightly/run.mjs does the reading and the printing.
//
// - compare(): a corpus's counts against its baseline (scripts/nightly/baseline.json). A file or a program unit lost
//   (FAIL_ON_LOSS) fails; any other difference, a count new to the baseline, and a corpus without a baseline are
//   reported.
// - compareModules(): stdlib-fypp's module set against the stdlib corpus's, the fpm deployment of the same commit
//   (SPEC §1.7): a module that only one of them has fails.
// - sumLabels(): the labelled doc blocks attached as labelled, summed over the corpora; under LABELS_NEEDED fails.
//
// scripts/nightly/allow.json accepts differences, with a reason each, by corpus:
//
//   {
//     "qe": [{ "field": "units", "to": 1234, "reason": "…" }],
//     "stdlib-fypp": [{ "module": "stdlib_example", "reason": "…" }]
//   }
//
// `{ field, to?, reason }` accepts a change of that count (to `to` only, when it is given, so that a later loss still
// fails); `{ module, reason }` a module that only one side of compareModules has. A key starting with `$` is a note.

/** A run's counts, in the order the baseline and the reports give them. */
export const FIELDS = Object.freeze([
  'files', 'skipped', 'lines', 'units', 'procedures', 'arguments', 'types', 'interfaces', 'entities', 'errors',
  'warnings', 'pages', 'labels',
]);

/** The counts whose fall fails a run: a source file lost, or a program unit. */
export const FAIL_ON_LOSS = Object.freeze(['files', 'units']);

/** PLAN v0.1: at least 38 of the 40 labelled doc blocks attached as labelled, over every corpus. */
export const LABELS_NEEDED = 38;

/**
 * @typedef {object} Difference a count that differs from the baseline
 * @property {string} field
 * @property {number} [from] the baseline's value; none for a count the baseline does not have
 * @property {number} [to] this run's value; none for a count this run does not have
 * @property {string} [reason] allow.json's reason, for an accepted difference
 */

/**
 * The entries of allow.json, checked: an object of corpora, each a list of `{ field, to?, reason }` and
 * `{ module, reason }`. Throws an Error naming the first entry that is neither, so that a mistyped entry does not
 * silently accept nothing.
 * @param {unknown} allow the parsed allow.json
 * @returns {Record<string, Array<{ field?: string, to?: number, module?: string, reason: string }>>}
 */
export function checkAllow(allow) {
  if (!allow || typeof allow !== 'object' || Array.isArray(allow)) {
    throw new Error('allow.json holds an object of corpora, each a list of accepted differences');
  }
  const out = {};
  for (const [corpus, list] of Object.entries(allow)) {
    if (corpus.startsWith('$')) continue;
    if (!Array.isArray(list)) throw new Error(`allow.json: ${corpus} is not a list`);
    list.forEach((entry, i) => {
      const where = `allow.json: ${corpus}[${i}]`;
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) throw new Error(`${where} is not an object`);
      if (typeof entry.reason !== 'string' || !entry.reason.trim()) throw new Error(`${where} has no reason`);
      const field = typeof entry.field === 'string' && entry.field;
      const module = typeof entry.module === 'string' && entry.module;
      if (!field === !module) throw new Error(`${where} names a field or a module, not ${field ? 'both' : 'neither'}`);
      if (entry.to !== undefined && (!field || typeof entry.to !== 'number')) {
        throw new Error(`${where}: to is the number a field changes to`);
      }
      const extra = Object.keys(entry).filter((k) => !['field', 'to', 'module', 'reason'].includes(k));
      if (extra.length) throw new Error(`${where}: unknown ${extra.length === 1 ? 'key' : 'keys'} ${extra.join(', ')}`);
    });
    out[corpus] = list;
  }
  return out;
}

/**
 * A run's counts against its baseline.
 * @param {Record<string, number> | undefined | null} base the baseline's counts for the corpus; none: nothing to
 *   compare with (`baseline` false)
 * @param {Record<string, number>} now this run's counts
 * @param {Array<{ field?: string, to?: number, reason: string }>} [allowed] allow.json's entries for the corpus
 * @returns {{ baseline: boolean, failures: Difference[], changes: Difference[], allowed: Difference[] }} `failures`:
 *   a file or unit count that fell, or that this run lacks; `changes`: every other difference, reported; `allowed`:
 *   the differences allow.json accepts, with their reasons
 */
export function compare(base, now, allowed = []) {
  const out = { baseline: Boolean(base), failures: [], changes: [], allowed: [] };
  if (!base) return out;
  const fields = [...FIELDS, ...Object.keys(base), ...Object.keys(now)].filter((f, i, all) => all.indexOf(f) === i);
  for (const field of fields) {
    const from = base[field];
    const to = now[field];
    if (from === to || (from === undefined && to === undefined)) continue;
    const diff = { field, ...(from === undefined ? {} : { from }), ...(to === undefined ? {} : { to }) };
    const allow = allowed.find((a) => a.field === field && (a.to === undefined || a.to === to));
    if (allow) out.allowed.push({ ...diff, reason: allow.reason });
    else if (FAIL_ON_LOSS.includes(field) && from !== undefined && (to === undefined || to < from)) {
      out.failures.push(diff);
    } else out.changes.push(diff);
  }
  return out;
}

/**
 * Two module sets, as SPEC §1.7 compares stdlib-fypp's with stdlib's: each module that only one of them has, in name
 * order, is a failure, unless allow.json accepts it (`{ module, reason }`). Names are compared in lower case.
 * @param {string[]} mine the run's modules
 * @param {string[]} theirs the modules of the corpus it is compared with
 * @param {Array<{ module?: string, reason: string }>} [allowed] allow.json's entries for the run's corpus
 * @param {{ mine: string, theirs: string }} [names] the two corpora, for `only`
 * @returns {{ mine: number, theirs: number, failures: Array<{ module: string, only: string }>,
 *   allowed: Array<{ module: string, only: string, reason: string }> }}
 */
export function compareModules(mine, theirs, allowed = [], names = { mine: 'stdlib-fypp', theirs: 'stdlib' }) {
  const a = new Set(mine.map((m) => m.toLowerCase()));
  const b = new Set(theirs.map((m) => m.toLowerCase()));
  const only = [...[...a].filter((m) => !b.has(m)).map((module) => ({ module, only: names.mine })),
    ...[...b].filter((m) => !a.has(m)).map((module) => ({ module, only: names.theirs }))]
    .sort((x, y) => (x.module < y.module ? -1 : x.module > y.module ? 1 : 0));
  const out = { mine: a.size, theirs: b.size, failures: [], allowed: [] };
  for (const d of only) {
    const allow = allowed.find((x) => typeof x.module === 'string' && x.module.toLowerCase() === d.module);
    if (allow) out.allowed.push({ ...d, reason: allow.reason });
    else out.failures.push(d);
  }
  return out;
}

/**
 * The labelled doc blocks over the corpora, from each corpus's count as `correct/total`: the nightly's job outputs,
 * `{ "labels-lapack": "8/8", … }` (a key without the `labels-` prefix is the corpus's name; an empty value, a corpus
 * that did not count, is left out). `ok` when at least LABELS_NEEDED are attached as labelled.
 * @param {Record<string, string>} outputs
 * @returns {{ correct: number, total: number, ok: boolean,
 *   corpora: Array<{ corpus: string, correct: number, total: number }> }}
 */
export function sumLabels(outputs) {
  const corpora = [];
  for (const [key, value] of Object.entries(outputs ?? {})) {
    const m = /^\s*(\d+)\s*\/\s*(\d+)\s*$/.exec(String(value ?? ''));
    if (!m) continue;
    corpora.push({ corpus: key.replace(/^labels-/, ''), correct: Number(m[1]), total: Number(m[2]) });
  }
  corpora.sort((x, y) => (x.corpus < y.corpus ? -1 : x.corpus > y.corpus ? 1 : 0));
  const correct = corpora.reduce((n, c) => n + c.correct, 0);
  const total = corpora.reduce((n, c) => n + c.total, 0);
  return { correct, total, ok: correct >= LABELS_NEEDED, corpora };
}

/** A number with thousands separators: 12,345. */
export const number = (n) => (typeof n === 'number' ? n.toLocaleString('en-GB') : String(n));

/**
 * A difference in words: `units: 1,234 → 1,230 (4 fewer)`, `labels: 8 (not in the baseline)`, `pages: 12 → not
 * counted`, with the reason of an accepted one.
 * @param {Difference} d
 */
export function describe(d) {
  let text;
  if (d.from === undefined) text = `${d.field}: ${number(d.to)} (not in the baseline)`;
  else if (d.to === undefined) text = `${d.field}: ${number(d.from)} → not counted`;
  else {
    const by = d.to - d.from;
    text = `${d.field}: ${number(d.from)} → ${number(d.to)} (${number(Math.abs(by))} ${by < 0 ? 'fewer' : 'more'})`;
  }
  return d.reason ? `${text}: ${d.reason}` : text;
}
