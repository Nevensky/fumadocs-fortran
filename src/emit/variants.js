// Variants, in two senses:
// - the variant groups of a generic interface: its interface bodies that differ only in their arguments' types and
//   shapes, such as stdlib's mean over real(sp), real(dp), complex(sp), … and ranks 1 to 4, which a page writes once,
//   with one argument table for the group (pages.js, interfaceSections);
// - the precision variants of a routine (SPEC §1.8): LAPACK's sgesv, dgesv, cgesv, zgesv, dsgesv and zcgesv, whose
//   letters a group page's FortranVariants strip shows and a "Calls:" card's family line lists (familyOf,
//   orderVariants, familyLine). The families of BLAS and LAPACK come from the HPC registry (registry/lapack.json),
//   read the first time one is asked for; other names make a family when they share all but a one-letter prefix.
// No rendering here, only the grouping, the rows' merged facts, the families and their order.

import { load } from '../../registry/read.mjs';

const lc = (s) => String(s ?? '').toLowerCase();

/**
 * A type as pages.js's prettyType writes it (a blank after each top-level comma, and " (implicit)" for a type the
 * implicit rules give), so that a merged row's types read as a single row's type does. Empty for no type.
 */
function typeText(t) {
  if (!t) return '';
  return t.text.replace(/,(?!\s)/g, ', ') + (t.implicit ? ' (implicit)' : '');
}

/** A variable's shape as a row writes it: its dimensions and codimensions, `(:,:)[*]`; empty for a scalar. */
export function shapeOf(v) {
  return `${v?.dims ? `(${v.dims.join(',')})` : ''}${v?.codims ? `[${v.codims.join(',')}]` : ''}`;
}

/** The values of a list once each, in first-seen order. */
const distinct = (list) => [...new Set(list)];

/** What a variable must share with its counterparts for two bodies to be one group: all but its type and shape. */
const sameness = (v) => [lc(v.name), v.intent ?? '', !!v.optional, !!v.value,
  (v.attrs ?? []).map(lc).sort(), v.cond ?? []];

/**
 * The interface bodies of a generic in groups, in first-seen order: bodies with the same procedure kind (subroutine,
 * function), the same arguments in order (names, intents, `optional` and `value` flags, their other attributes and
 * the cpp conditions they stand under), the same result (its name and attributes; a result named after its function,
 * as without a RESULT clause, counts as the same name for every body) and the same doc, as `docText` gives it (an
 * empty doc counts), are one group. They may differ only in their arguments' and result's types and shapes.
 * @param {Array<import('../../types/model.d.ts').Entity>} bodies
 * @param {(body: import('../../types/model.d.ts').Entity) => string} docText the body's rendered doc, with whatever
 *   else of it a merged table would show once for the whole group (the caller's choice: pages.js adds its arguments'
 *   and its result's docs)
 * @returns {Array<{ key: string, bodies: Array<import('../../types/model.d.ts').Entity> }>}
 */
export function groupBodies(bodies, docText) {
  const groups = new Map();
  for (const b of bodies) {
    // a result named after its function is written '' here, so that the specific procedures' names do not part them
    const result = b.result
      ? [lc(b.result.name) === lc(b.name) ? '' : lc(b.result.name), (b.result.attrs ?? []).map(lc).sort()] : null;
    const key = JSON.stringify([b.proc ?? '', (b.args ?? []).map(sameness), result, docText(b) ?? '']);
    if (!groups.has(key)) groups.set(key, { key, bodies: [] });
    groups.get(key).bodies.push(b);
  }
  return [...groups.values()];
}

/**
 * The rows of a group's table: for each argument (as `argsOf` gives them, by position), its name, intent and flags,
 * other attributes and cpp conditions (those of the first body, which the group shares), the distinct types and
 * shapes of its counterparts in first-seen order (an empty shape is a scalar), the first body's variable (`first`),
 * and every body's at that place (`vars`, in the bodies' order; undefined for a body that has none there, which no
 * body of a group lacks).
 * @param {Array<import('../../types/model.d.ts').Entity>} bodies
 * @param {(body: import('../../types/model.d.ts').Entity) => Array<import('../../types/model.d.ts').Variable>} argsOf
 *   the variables of a body to merge: its arguments, or its result alone
 * @returns {Array<{ name: string, types: string[], shapes: string[], intent?: string, optional: boolean,
 *   value: boolean, attrs: string[], cond?: string[], first: import('../../types/model.d.ts').Variable,
 *   vars: Array<import('../../types/model.d.ts').Variable> }>}
 */
export function mergeArgs(bodies, argsOf) {
  const lists = bodies.map((b) => argsOf(b) ?? []);
  return (lists[0] ?? []).map((first, i) => {
    const vars = lists.map((list) => list[i]);
    const present = vars.filter(Boolean);
    return {
      name: first.name,
      types: distinct(present.map((v) => typeText(v.type)).filter(Boolean)),
      shapes: distinct(present.map(shapeOf)),
      intent: first.intent,
      optional: !!first.optional,
      value: !!first.value,
      attrs: [...(first.attrs ?? [])],
      cond: first.cond,
      first,
      vars,
    };
  });
}

// ------------------------------------------------------------------------------------------------ precision variants

/** The order of precision letters: s, d, c, z, then the mixed precisions ds and zc; any other letters come after. */
const ORDER = ['s', 'd', 'c', 'z', 'ds', 'zc'];

/**
 * A variant's place in the order: [its letters' rank in ORDER (6 for other letters, 7 for none), the rank of its first
 * letter among s, d, c and z (so that BLAS's sc comes before dz, as SCASUM before DZASUM), its letters].
 */
const rankOf = (letters) => {
  const at = ORDER.indexOf(letters);
  if (at >= 0) return [at, 0, letters];
  if (!letters) return [7, 0, ''];
  const first = 'sdcz'.indexOf(letters[0]);
  return [6, first >= 0 ? first : 4, letters];
};
const byRank = (a, b) => {
  const [x, y] = [rankOf(a), rankOf(b)];
  return x[0] - y[0] || x[1] - y[1] || (x[2] < y[2] ? -1 : x[2] > y[2] ? 1 : 0);
};

/** `{he,sy}ev` → ['heev', 'syev']: the names a family's name stands for (at most one pair of braces). */
function spellings(name) {
  const m = /^([^{}]*)\{([^{}]*)\}([^{}]*)$/.exec(name);
  return m ? m[2].split(',').map((x) => `${m[1]}${x.trim()}${m[3]}`) : [name];
}

/**
 * A member's precision letters in a family of the registry, and where they stand in its name: the letters (one to
 * three of s, d, c, z) whose removal leaves one of the family's spellings (dsgesv: ds; isamax: s, after the i), else
 * the precision letters before a spelling the name holds (cdotc: c), else its first letter when that is one (claqsb in
 * laqhb: c); '' when none.
 */
function lettersIn(member, spelt) {
  for (const s of spelt) {
    for (let k = 0; k <= s.length; k++) {
      for (let n = 1; n <= 3; n++) {
        const l = member.slice(k, k + n);
        if (/^[sdcz]+$/.test(l) && l.length === n && s.slice(0, k) + l + s.slice(k) === member) return { letters: l, at: k };
      }
    }
  }
  for (const s of spelt) {
    const i = member.indexOf(s);
    if (i >= 1 && /^[sdcz]+$/.test(member.slice(0, i))) return { letters: member.slice(0, i), at: 0 };
  }
  return /^[sdcz]/.test(member) ? { letters: member[0], at: 0 } : { letters: '', at: 0 };
}

let registry = null;

/**
 * The precision families of BLAS and LAPACK, from registry/lapack.json, by member (lower case): families of one name
 * are one (gesv's sgesv to zgesv with gesv_mixed's dsgesv and zcgesv, whose name is gesv too). Each is `{ id, members }`:
 * `id` the family's name with a `?` where the letters go (`?gesv`, `i?amax`, `?{he,sy}ev`), `members` its routines
 * with their letters, in variant order; a family with fewer than two lettered routines is none. Empty when the
 * registry cannot be read.
 * @returns {Map<string, { id: string, members: Array<{ name: string, precision: string }> }>}
 */
function registryFamilies() {
  if (registry) return registry;
  registry = new Map();
  let reg;
  try {
    reg = load('lapack');
  } catch {
    return registry;
  }
  const byName = new Map();
  for (const [name, e] of Object.entries(reg.entries ?? {})) {
    if (!e?.g) continue;
    const key = reg.groups?.[e.g]?.n ?? e.g;
    if (!byName.has(key)) byName.set(key, []);
    byName.get(key).push(name);
  }
  for (const [key, names] of byName) {
    const spelt = spellings(key);
    const found = names.map((name) => ({ name, ...lettersIn(name, spelt) })).filter((m) => m.letters);
    if (found.length < 2) continue;
    // the letters' place in the name: where most of the members have them (isamax: after the i)
    const counts = new Map();
    for (const m of found) counts.set(m.at, (counts.get(m.at) ?? 0) + 1);
    const at = [...counts].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0];
    const id = at > 0 && !/[{}]/.test(key.slice(0, at)) ? `${key.slice(0, at)}?${key.slice(at)}` : `?${key}`;
    const members = found.sort((a, b) => byRank(a.letters, b.letters) || (a.name < b.name ? -1 : 1))
      .map((m) => ({ name: m.name, precision: m.letters }));
    const family = { id, members };
    for (const m of members) registry.set(m.name, family);
  }
  return registry;
}

/**
 * The precision family of a routine: for a BLAS or LAPACK routine, the registry's (registry/lapack.json, as
 * registry/read.mjs's lookup('lapack', name).family names it, with the families of the same name joined: gesv's and
 * gesv_mixed's); for another name, the names among `names` that share all of it but a one-letter prefix, when there
 * are two or more (strids and dtrids: `?trids`). Null when there is none. `members` are lower case, each with its
 * precision letters, in variant order (orderVariants); `id` is the family's name, with a `?` where the letters go.
 *
 *   familyOf('DGESV') → { id: '?gesv', members: [{ name: 'sgesv', precision: 's' }, … { name: 'zcgesv',
 *     precision: 'zc' }] }
 * @param {string} name
 * @param {string[]} [names] the names the routine stands among (a group page's routines), for a name the registry lacks
 * @returns {{ id: string, members: Array<{ name: string, precision: string }> } | null}
 */
export function familyOf(name, names = []) {
  const key = lc(name);
  const known = registryFamilies().get(key);
  if (known) return { id: known.id, members: known.members.map((m) => ({ ...m })) };
  if (key.length < 2 || !/^[a-z]/.test(key)) return null;
  const rest = key.slice(1);
  const members = [...new Set([key, ...names.map(lc)])]
    .filter((n) => n.length === key.length && /^[a-z]/.test(n) && n.slice(1) === rest && !registryFamilies().has(n));
  if (members.length < 2) return null;
  return {
    id: `?${rest}`,
    members: members.map((n) => ({ name: n, precision: n[0] }))
      .sort((a, b) => byRank(a.precision, b.precision) || (a.name < b.name ? -1 : 1)),
  };
}

/** A name's precision letters among `names` (familyOf's), or '' when it has no family. */
export function precisionOf(name, names = []) {
  const key = lc(name);
  return familyOf(name, names)?.members.find((m) => m.name === key)?.precision ?? '';
}

/**
 * Names in variant order: s, d, c, z, then ds and zc, then other letters (BLAS's sc, dz, cs, zd, by their first
 * letter), then the names without a family, as they were given; names with the same letters keep their order. Each
 * name's letters are precisionOf(name, names).
 * @param {string[]} names
 * @returns {string[]} a new array
 */
export function orderVariants(names) {
  const list = [...names];
  const letters = list.map((n) => precisionOf(n, list));
  return list.map((n, i) => ({ n, i, l: letters[i] })).sort((a, b) => byRank(a.l, b.l) || a.i - b.i).map((x) => x.n);
}

/**
 * A family's line, as a "Calls:" card and the hpc page write it: its id, then its single letters, then after a
 * semicolon its longer ones, each once, the called routine's in brackets: `?gesv: s [d] c z; ds zc`. Empty when the
 * family is null.
 * @param {{ id: string, members: Array<{ name: string, precision: string }> } | null} family
 * @param {string} [called] the routine called, whose letters are bracketed
 */
export function familyLine(family, called) {
  if (!family) return '';
  const key = lc(called);
  const own = family.members.find((m) => m.name === key)?.precision;
  const seen = new Set();
  const [single, multi] = [[], []];
  for (const { precision } of family.members) {
    if (!precision || seen.has(precision)) continue;
    seen.add(precision);
    (precision.length === 1 ? single : multi).push(precision === own ? `[${precision}]` : precision);
  }
  return `${family.id}: ${single.join(' ')}${multi.length ? `${single.length ? '; ' : ''}${multi.join(' ')}` : ''}`;
}
