// Variant groups of a generic interface: its interface bodies that differ only in their arguments' types and shapes,
// such as stdlib's mean over real(sp), real(dp), complex(sp), … and ranks 1 to 4, which a page writes once, with one
// argument table for the group (pages.js, interfaceSections). Pure: no rendering here, only the grouping and the rows'
// merged facts.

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
