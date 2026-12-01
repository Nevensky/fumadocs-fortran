// The labelled doc blocks of the nightly runs (SPEC §3.2, PLAN §13). labels.json, beside this file, holds 40 doc
// blocks from the five pinned corpora of scripts/fetch-corpus.sh (json-fortran, lapack, stdlib, qe and wannier90),
// eight from each, with the entity each documents, labelled by reading the code; checkLabels() counts how many of a
// corpus's labels a model attaches as labelled. A corpus's nightly job calls it on the corpus's model, its correct
// count joins the baseline, and a last job checks that at least 38 of the 40 are correct.
//
// A label is { corpus, file, line, expect, why }. file is relative to the corpus folder, and line falls in a doc block.
// expect is the ID of the entity whose doc holds that block, or null for a block that documents nothing; an argument, a
// function result, a type parameter or an enumerator is its entity's ID, `#` and its name in lower case
// (module:linalg/procedure:solve#n). why names the rule and says what the block is.

import fs from 'node:fs';

const FILE = JSON.parse(fs.readFileSync(new URL('./labels.json', import.meta.url), 'utf8'));

/** The labels of labels.json, in its order. */
export const LABELS = Object.freeze(FILE.labels.map((l) => Object.freeze({ ...l })));

/**
 * How many of a corpus's labels a model attaches as labelled. A label is correct when the doc of the entity it
 * expects holds the doc block its line falls in, and a null label when no entity's doc holds that block. The block is
 * the narrowest doc comment covering the line. In a model made with the explain option, a comment attached to nothing
 * (a banner, a commented-out directive) counts as its own block even inside an attached one; without explain such a
 * line counts as part of the block around it. A label whose file the model did not read, or skipped, is a miss.
 *
 * The model may be read from a folder other than the corpus folder: a label's file matches a path of the model that is
 * the same, that ends with it or that it ends with (at a `/`), the longest such path.
 * @param {string} corpus a corpus name of scripts/fetch-corpus.sh; a corpus with no labels gives a total of 0
 * @param {object} ir the corpus's model (FortranIR), as extract() or `dump` gives it
 * @param {ReadonlyArray<{ corpus: string, file: string, line: number, expect: string | null }>} [labels] LABELS when
 *   left out
 * @returns {{ total: number, correct: number, misses: Array<{ file: string, line: number, expect: string | null,
 *   got: string | null, also?: string[], note?: string }> }} total and correct count the corpus's labels. A miss's
 *   got is the ID whose doc holds the block (null: none), also the other IDs whose doc holds it (one declaration of
 *   several names), and note why the label could not be checked: `not read`, or `skipped (…)` with the file's reason.
 */
export function checkLabels(corpus, ir, labels = LABELS) {
  if (!ir || typeof ir !== 'object') throw new TypeError('checkLabels: the model is not an object');
  const mine = labels.filter((l) => l.corpus === corpus);
  const comments = commentsByFile(ir);
  const read = filesRead(ir, comments);
  const paths = [...read.keys()];
  const misses = [];
  let correct = 0;
  for (const l of mine) {
    const miss = (got, more) => misses.push({ file: l.file, line: l.line, expect: l.expect, got, ...more });
    const file = matchFile(l.file, paths);
    if (file === null) {
      miss(null, { note: 'not read' });
      continue;
    }
    if (read.get(file)) {
      miss(null, { note: `skipped (${read.get(file)})` });
      continue;
    }
    const ids = holders(comments.get(file) ?? [], l.line);
    if (l.expect === null ? ids.length === 0 : ids.includes(l.expect)) correct++;
    else miss(ids[0] ?? null, ids.length > 1 ? { also: ids.slice(1) } : {});
  }
  return { total: mine.length, correct, misses };
}

/**
 * The doc comments of a model, by file: each attached block once, with the IDs whose doc holds it (an entity's, or
 * `id#name` for its argument, result, type parameter or enumerator), and each comment attached to nothing (explain's
 * `unattached`), with none.
 * @returns {Map<string, Array<{ line: number, end: number, ids: string[], unattached?: true }>>}
 */
function commentsByFile(ir) {
  const files = new Map();
  const hold = (b, owner, id) => {
    const file = b.file ?? owner.file;
    const end = b.end ?? b.line;
    let blocks = files.get(file);
    if (!blocks) files.set(file, (blocks = new Map()));
    // one block documenting several names is in the doc of each
    const key = `${b.line}-${end}${b.inline ? ' inline' : ''}`;
    let c = blocks.get(key);
    if (!c) blocks.set(key, (c = { line: b.line, end, ids: [] }));
    if (!c.ids.includes(id)) c.ids.push(id);
  };
  for (const [key, e] of Object.entries(ir.entities ?? {})) {
    const id = e.id ?? key;
    for (const b of e.doc?.blocks ?? []) hold(b, e, id);
    const items = [...(e.args ?? []), ...(e.result ? [e.result] : []), ...(e.params ?? []), ...(e.enumerators ?? [])];
    for (const x of items) for (const b of x.doc?.blocks ?? []) hold(b, e, `${id}#${String(x.name).toLowerCase()}`);
  }
  const out = new Map([...files].map(([file, blocks]) => [file, [...blocks.values()]]));
  for (const u of ir.unattached ?? []) {
    if (!out.has(u.file)) out.set(u.file, []);
    out.get(u.file).push({ line: u.line, end: u.end ?? u.line, ids: [], unattached: true });
  }
  return out;
}

/**
 * The files a model read, each with why it was skipped ('' when it was parsed): its sources, the files they include and
 * any other file a doc comment is in.
 * @returns {Map<string, string>}
 */
function filesRead(ir, comments) {
  const read = new Map();
  for (const f of ir.files ?? []) {
    read.set(f.path, f.skipped ?? '');
    for (const inc of f.includes ?? []) if (!read.has(inc)) read.set(inc, '');
  }
  for (const file of comments.keys()) if (!read.has(file)) read.set(file, '');
  return read;
}

/** The model's path for a label's file: the same path, else the longest that ends with it or that it ends with. */
function matchFile(file, paths) {
  if (paths.includes(file)) return file;
  const near = paths.filter((p) => p.endsWith(`/${file}`) || file.endsWith(`/${p}`));
  return near.length ? near.reduce((a, b) => (b.length > a.length ? b : a)) : null;
}

/**
 * The IDs whose doc holds the narrowest doc comment covering a line, none for a comment attached to nothing; of two as
 * narrow, the attached one.
 */
function holders(comments, line) {
  let best = null;
  for (const c of comments) {
    if (line < c.line || line > c.end) continue;
    const span = c.end - c.line;
    const bestSpan = best ? best.end - best.line : Infinity;
    if (span < bestSpan || (span === bestSpan && best.unattached && !c.unattached)) best = c;
  }
  return best ? best.ids : [];
}
