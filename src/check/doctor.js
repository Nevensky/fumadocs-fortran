// doctor's report (SPEC §2.12): how much of what the pages show is documented, and what a run did not use: the doc
// comments attached to nothing (by reason, from the record extract keeps with `explain: true`, SPEC §2.13), the links
// that do not resolve, the names several files define, the files skipped, the includes missing and the external
// projects that cannot be reached.
// doctorReport() builds it from a model extracted with `explain: true` and the run's diagnostics; doctorText() lays it
// out for the terminal; `doctor --json` prints the report itself.
//
// The figures, so that they can be recounted from dump's JSON:
// - The shown entities are those the pages give a section or a row: every unit (module, submodule, program, block
//   data) and every external procedure; in a unit, its types, interfaces, procedures and variables whose access is in
//   `display` (default public and protected), every enum, and every internal procedure of a program; the components and
//   type-bound procedures of a shown type, by their access; the procedures an abstract or explicit interface block
//   declares, by their access (the block itself has no section); every procedure of a shown generic interface. A
//   separate module procedure has the access of the interface body that declares it. Nothing inside a procedure is
//   shown but a program's internal procedures.
// - An entity is documented when it has a doc comment with text (a line that is not blank); a separate module
//   procedure also when the interface body that declares it has one, and a procedure that an abstract or explicit
//   interface block declares when the block has one (its section shows that doc).
// - The arguments counted are those of the shown procedures, but an alternate return (`*`); a separate module
//   procedure that does not list them has its interface body's. An argument is documented when it has a doc comment
//   with text, when (for a separate module procedure) its interface body's argument of that name has, or when the
//   procedure's doc, or its interface body's, documents it with \param (Doxygen and LAPACK).

import { renderDoc } from '../docs/index.js';
import { UNATTACHED_REASONS } from '../parse/parser.js';

/** The entity kinds in the order of the report. */
const KINDS = ['module', 'submodule', 'program', 'blockdata', 'procedure', 'interface', 'type', 'component', 'binding',
  'variable', 'enum'];

/**
 * The diagnostic codes that have a section of their own: unresolved links, names defined in several files, missing
 * includes, unreachable projects.
 */
export const DOCTOR_CODES = Object.freeze({
  links: 'link-unresolved', duplicates: 'duplicate-name', includes: 'include-missing', external: 'external-unreachable',
});

/** The codes of the diagnostics that say why a file was skipped (the file's `skipped`). */
const SKIP_CODES = new Set(['fypp', 'fypp-failed', 'cpp-failed', 'preprocessor-missing']);

/** How many rows each list of the text shows: the files, and each other list. */
export const DOCTOR_LIMITS = Object.freeze({ files: 20, rows: 50 });

/** Whether a doc has a line of text. */
const hasText = (doc) => !!doc?.blocks?.some((b) => b.lines.some((l) => l.trim()));

/**
 * The report of a run.
 * @param {import('../../types/model.js').FortranIR} ir extracted with `explain: true` (without it, no doc comment
 *   counts as not used)
 * @param {import('../../types/model.js').Diagnostic[]} [diagnostics] the run's: the model's, and the pages' (link
 *   resolution, external projects)
 * @param {{ display?: string[] }} [options] the access levels the pages show (output.display)
 */
export function doctorReport(ir, diagnostics = ir.diagnostics, { display = ['public', 'protected'] } = {}) {
  const E = ir.entities;
  const levels = new Set(display);
  const children = (e) => (e.children ?? []).map((id) => E[id]).filter(Boolean);
  // the interface bodies of separate module procedures by lower-case name, as the pages find them
  let separate = null;
  const interfaceOf = (e) => {
    if (!separate) {
      separate = new Map();
      for (const x of Object.values(E)) {
        if (x.kind !== 'procedure' || x.scope !== 'interface' || !x.separate) continue;
        const k = x.name.toLowerCase();
        if (!separate.has(k)) separate.set(k, []);
        separate.get(k).push(x);
      }
    }
    // the body in the submodule's ancestor module, or in a module, in that module itself (a module several files
    // define has an ID of its own in each)
    const ancestor = E[e.parent]?.ancestor?.toLowerCase();
    const unit = (x) => E[E[x.parent]?.parent];
    return (separate.get(String(e.name ?? '').toLowerCase()) ?? [])
      .find((x) => (ancestor ? unit(x)?.kind === 'module' && unit(x).name.toLowerCase() === ancestor
        : unit(x) === E[e.parent])) ?? null;
  };
  const accessOf = (e) => e.access ?? (e.scope === 'separate' ? interfaceOf(e)?.access : undefined);
  // an entity's own access against display; an internal procedure is shown where its host is
  const shown = (e) => {
    const host = e.kind === 'procedure' && e.scope === 'internal' ? E[e.parent] : null;
    if (host?.kind === 'procedure') return shown(host);
    const a = accessOf(e);
    return !a || levels.has(a);
  };

  // ---- the shown entities
  const on = new Set();
  for (const u of Object.values(E)) {
    if (u.parent) continue;
    on.add(u.id);
    if (u.kind === 'procedure') continue;
    for (const c of children(u)) {
      if (c.kind === 'type') {
        if (!shown(c)) continue;
        on.add(c.id);
        for (const m of children(c)) if ((m.kind === 'component' || m.kind === 'binding') && shown(m)) on.add(m.id);
      } else if (c.kind === 'interface') {
        const bodies = children(c).filter((b) => b.kind === 'procedure');
        if (c.ikind === 'abstract' || c.ikind === 'explicit') {
          for (const b of bodies) if (shown(b)) on.add(b.id);
        } else if (shown(c)) {
          on.add(c.id);
          for (const b of bodies) on.add(b.id);
        }
      } else if (c.kind === 'procedure') {
        if (c.scope === 'internal' || shown(c)) on.add(c.id);
      } else if (c.kind === 'variable') {
        if (shown(c)) on.add(c.id);
      } else if (c.kind === 'enum') on.add(c.id);
    }
  }
  const entities = Object.values(E).filter((e) => on.has(e.id));

  const documented = (e) => {
    if (hasText(e.doc)) return true;
    if (e.kind !== 'procedure') return false;
    if (e.scope === 'separate' && hasText(interfaceOf(e)?.doc)) return true;
    const block = E[e.parent];
    return block?.kind === 'interface' && (block.ikind === 'abstract' || block.ikind === 'explicit') && hasText(block.doc);
  };
  // a readable name: its unit's and its host's names before it (`::`), its type's (`%`); interface blocks left out
  const refOf = (e) => {
    let p = e.parent ? E[e.parent] : null;
    while (p?.kind === 'interface') p = p.parent ? E[p.parent] : null;
    const name = e.name || `(${e.kind === 'program' ? 'main program' : e.kind})`;
    return p ? `${refOf(p)}${p.kind === 'type' ? '%' : '::'}${name}` : name;
  };

  // ---- coverage by kind and by file, and the undocumented entities
  const tally = () => ({ documented: 0, total: 0 });
  const byKind = new Map();
  const byFile = new Map();
  const all = tally();
  const undocumented = [];
  for (const e of entities) {
    const yes = documented(e);
    for (const t of [all, getOr(byKind, e.kind, tally), getOr(byFile, e.file, tally)]) {
      t.total++;
      if (yes) t.documented++;
    }
    if (!yes) undocumented.push({ id: e.id, kind: e.kind, name: e.name, ref: refOf(e), file: e.file, line: e.line });
  }

  // ---- the arguments of the shown procedures
  const args = tally();
  const undocumentedArguments = [];
  for (const e of entities) {
    if (e.kind !== 'procedure') continue;
    const iface = e.scope === 'separate' ? interfaceOf(e) : null;
    const list = (e.args ?? iface?.args ?? []).filter((a) => a.name !== '*');
    // \param docs, read only when an argument has no doc of its own
    let params = null;
    const param = (key) => {
      params ??= { ...(iface ? renderDoc(iface.doc?.blocks, { name: iface.name }).params : {}),
        ...renderDoc(e.doc?.blocks, { name: e.name }).params };
      return !!params[key];
    };
    for (const a of list) {
      const key = a.name.toLowerCase();
      const yes = hasText(a.doc) || hasText(iface?.args?.find((x) => x.name.toLowerCase() === key)?.doc) || param(key);
      args.total++;
      if (yes) args.documented++;
      else undocumentedArguments.push({ name: a.name, procedure: e.id, ref: refOf(e), file: e.file, line: e.line });
    }
  }

  // ---- the doc comments attached to nothing, by reason
  const list = ir.unattached ?? [];
  const reasons = new Map();
  for (const u of list) {
    const r = getOr(reasons, u.reason, () => ({ reason: u.reason, blocks: 0, lines: 0, marks: new Set() }));
    r.blocks++;
    r.lines += u.lines.length;
    r.marks.add(u.mark);
  }
  const order = Object.keys(UNATTACHED_REASONS);
  const rank = (r) => (order.includes(r) ? order.indexOf(r) : order.length);

  // ---- the diagnostics: those with a section of their own, those of the skipped files, and the others
  const skippedFiles = ir.files.filter((f) => f.skipped).map((f) => {
    const d = diagnostics.find((x) => SKIP_CODES.has(x.code) && x.file === f.path);
    return { file: f.path, reason: f.skipped, ...(d ? { message: d.message } : {}) };
  });
  const skippedPaths = new Set(skippedFiles.map((f) => f.file));
  const codes = new Set(Object.values(DOCTOR_CODES));
  const byCode = (code) => diagnostics.filter((d) => d.code === code);

  return {
    sources: ir.files.length,
    coverage: {
      entities: all,
      arguments: args,
      kinds: [...byKind].sort(([a], [b]) => KINDS.indexOf(a) - KINDS.indexOf(b)).map(([kind, t]) => ({ kind, ...t })),
      files: [...byFile].map(([file, t]) => ({ file, ...t })).sort(worstFirst),
    },
    undocumented,
    undocumentedArguments,
    unattached: {
      blocks: list.length,
      lines: list.reduce((n, u) => n + u.lines.length, 0),
      reasons: [...reasons.values()].sort((a, b) => rank(a.reason) - rank(b.reason))
        .map((r) => ({ ...r, marks: [...r.marks].sort() })),
      list,
    },
    unresolvedLinks: byCode(DOCTOR_CODES.links),
    duplicateNames: byCode(DOCTOR_CODES.duplicates),
    skippedFiles,
    missingIncludes: byCode(DOCTOR_CODES.includes),
    unreachableExternals: byCode(DOCTOR_CODES.external),
    otherDiagnostics: diagnostics.filter((d) => !codes.has(d.code) && !(SKIP_CODES.has(d.code) && skippedPaths.has(d.file))),
  };
}

/** A map's value for a key, made by `make` the first time. */
function getOr(map, key, make) {
  if (!map.has(key)) map.set(key, make());
  return map.get(key);
}

/** The least documented first: by the share documented, then by the number undocumented, then by path. */
function worstFirst(a, b) {
  return a.documented / a.total - b.documented / b.total || (b.total - b.documented) - (a.total - a.documented)
    || (a.file < b.file ? -1 : a.file > b.file ? 1 : 0);
}

/** A share in whole percent, rounded down, so that 100% means all. */
const percent = (t) => `${t.total ? Math.floor((100 * t.documented) / t.total) : 100}%`;

/** Rows of `[name, { documented, total }]`: `  name   3 of 10   30%`, the columns aligned. */
function table(rows) {
  if (!rows.length) return [];
  const w = (f) => Math.max(...rows.map((r) => String(f(r)).length));
  const [name, done, total] = [w((r) => r[0]), w((r) => r[1].documented), w((r) => r[1].total)];
  return rows.map(([n, t]) => `  ${n.padEnd(name)}  ${String(t.documented).padStart(done)} of `
    + `${String(t.total).padEnd(total)}  ${percent(t).padStart(4)}`);
}

/** Rows of cells, every column but the last padded to its widest cell. */
function aligned(rows) {
  if (!rows.length) return [];
  const width = rows[0].map((_, i) => Math.max(...rows.map((r) => r[i].length)));
  return rows.map((r) => `  ${r.map((x, i) => (i < r.length - 1 ? x.padEnd(width[i]) : x)).join('  ')}`);
}

/** Where a diagnostic is: `FILE:LINE`, or `FILE` for one of a whole path (line 0). */
const at = (d) => `${d.file}${d.line ? `:${d.line}` : ''}`;

/**
 * The report as text: the coverage, by kind and by file (the 20 least documented files), the undocumented entities and
 * arguments, the doc comments not used, by reason, then the unresolved links, the names defined in several files, the
 * skipped files, the missing includes, the unreachable external projects and the other diagnostics; each list shows
 * its first 50.
 * @param {ReturnType<typeof doctorReport>} report
 * @param {{ files: number, rows: number }} [limits]
 * @returns {string}
 */
export function doctorText(report, limits = DOCTOR_LIMITS) {
  const out = [];
  const { coverage: c } = report;
  const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
  const list = (title, items, cells) => {
    out.push('', `${title}: ${items.length || 'none'}`, ...aligned(items.slice(0, limits.rows).map(cells)));
    if (items.length > limits.rows) out.push(`  … and ${items.length - limits.rows} more (--json lists them all)`);
  };
  out.push(`Doc coverage of what the pages show, from ${count(report.sources, 'source file')}: `
    + `${c.entities.documented} of ${count(c.entities.total, 'entity', 'entities')} (${percent(c.entities)}) and `
    + `${c.arguments.documented} of ${count(c.arguments.total, 'argument')} (${percent(c.arguments)}) documented`);
  if (c.kinds.length) out.push('', 'By kind:', ...table(c.kinds.map((k) => [k.kind, k])));
  if (c.files.length) {
    const n = Math.min(c.files.length, limits.files);
    out.push('', c.files.length > n ? `By file, the ${n} least documented of ${c.files.length}:`
      : 'By file, the least documented first:', ...table(c.files.slice(0, n).map((f) => [f.file, f])));
  }
  list('Undocumented entities', report.undocumented, (e) => [`${e.file}:${e.line}`, e.kind, e.ref]);
  list('Arguments without docs', report.undocumentedArguments, (a) => [`${a.file}:${a.line}`, a.ref, a.name]);
  const u = report.unattached;
  out.push('', `Doc comments not used: ${u.blocks ? `${u.blocks} (${count(u.lines, 'line')})` : 'none'}`);
  out.push(...aligned(u.reasons.map((r) => [r.reason, `${r.blocks} (${count(r.lines, 'line')}; ${r.marks.join(' ')})`,
    UNATTACHED_REASONS[r.reason] ?? ''])));
  if (u.list.length) {
    out.push(...aligned(u.list.slice(0, limits.rows).map((x) => [`${x.file}:${x.line}${x.end ? `-${x.end}` : ''}`, x.mark,
      x.reason])));
    if (u.list.length > limits.rows) out.push(`  … and ${u.list.length - limits.rows} more (--json lists them all)`);
  }
  list('Unresolved links', report.unresolvedLinks, (d) => [`${at(d)}: ${d.message}`]);
  list('Names defined in several files', report.duplicateNames, (d) => [`${at(d)}: ${d.message}`]);
  list('Skipped files', report.skippedFiles, (f) => [`${f.file}: ${f.reason}${f.message ? ` (${f.message})` : ''}`]);
  list('Missing includes', report.missingIncludes, (d) => [`${at(d)}: ${d.message}`]);
  list('Unreachable external projects', report.unreachableExternals, (d) => [`${at(d)}: ${d.message}`]);
  list('Other diagnostics', report.otherDiagnostics, (d) => [`${at(d)}: ${d.severity}: ${d.message} [${d.code}]`]);
  return `${out.join('\n')}\n`;
}
