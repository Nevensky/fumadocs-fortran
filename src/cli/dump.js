// dump: reads Fortran sources and prints their model as JSON, or a table of counts per file (--summary), or where the
// doc comment on one line went, and by which rule (--explain FILE:LINE, SPEC §2.13).

import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { extract } from '../extract.js';
import { discover, toPosix } from '../source/files.js';
import { preprocessors } from '../source/command.js';
import { DOC_RULES, UNATTACHED_REASONS } from '../parse/parser.js';
import { sourceDiagnostics, OutputError } from '../emit/generate.js';
import { READING, CONFIG, UsageError, and } from './args.js';
import { resolveOptions } from './config.js';
import { count, diagnosticLine, failed, printWarnings, processIO, setupErrors } from './report.js';

/** `--explain FILE:LINE`: the file and the line (split at the last colon, so that a path may hold one). */
function fileLine(text) {
  const m = /^(.+):(\d+)$/.exec(text);
  if (!m || Number(m[2]) < 1) throw new Error(`--explain takes FILE:LINE, such as src/solver.f90:42, not ${text}`);
  return { file: m[1], line: Number(m[2]) };
}

const dump = {
  name: 'dump',
  summary: 'parse Fortran sources and print the intermediate model (JSON)',
  usage: 'dump [paths…]',
  paths: true,
  options: [
    { flag: '--summary', summary: 'print counts per file instead of JSON' },
    // not output.dir: dump writes one file
    { flag: '--out', alias: '-o', value: 'FILE', summary: 'write the JSON to FILE' },
    {
      flag: '--explain', value: 'FILE:LINE', parse: fileLine, summary: 'instead of the model, print the doc comment on '
        + 'that line: what it documents and by which rule, or why it documents nothing',
    },
    ...READING,
    ...CONFIG,
  ],
  notes: ['With --explain, the paths given are read; without them, FILE alone when it is one of the sources, else the '
    + 'sources (FILE may be a file they include). It exits 1 when no doc comment covers the line, and names the nearest.'],
  /**
   * Exit 0: the model printed; 1: with --strict, a warning; 2: a setup error (the only error diagnostic). With
   * --explain: 0 when a doc comment covers the line, 1 when none does, 2 on a usage or setup error.
   * @param {Record<string, unknown> & { _: string[] }} flags
   * @param {{ cwd: string, stdout: { write(s: string): unknown }, stderr: { write(s: string): unknown } }} [io]
   */
  async run(flags, io = processIO()) {
    const t0 = performance.now();
    if (flags.explain && (flags.summary || flags.out)) {
      throw new UsageError(`--explain prints one doc comment, not the model: it takes no ${flags.summary ? '--summary'
        : '--out'}`);
    }
    if (flags.summary && flags.out) throw new UsageError('--summary prints counts, not the model: it takes no --out');
    const config = await resolveOptions(dump, flags, io);
    printWarnings(io, config);
    if (flags.explain) return explainLine(/** @type {{ file: string, line: number }} */ (flags.explain), flags, config, io);
    const read = await readModel(config.generate, io);
    if (!read.ir) return 2;
    const { ir, diagnostics } = read;
    const ms = performance.now() - t0;
    if (flags.summary) io.stdout.write(summary(ir, ms));
    else {
      const json = `${JSON.stringify(ir, null, 1)}\n`;
      if (flags.out) {
        const file = path.resolve(io.cwd, String(flags.out));
        try {
          fs.writeFileSync(file, json);
        } catch (e) {
          throw new OutputError(file, e);
        }
      } else io.stdout.write(json);
    }
    return failed(diagnostics, { errors: true, strict: config.strict, warnings: config.warnings }) ? 1 : 0;
  },
};

export default dump;

/**
 * Reads the model. A setup error is printed and gives no model; the paths given that are missing or hold no Fortran
 * file are printed on standard error (they are not the model's).
 * @returns {Promise<{ ir: object|null, diagnostics: object[] }>}
 */
async function readModel(options, io) {
  const ir = await extract(options);
  const paths = sourceDiagnostics(ir, options);
  const diagnostics = [...paths, ...ir.diagnostics];
  const setup = setupErrors(diagnostics);
  if (setup.length) {
    for (const d of setup) io.stderr.write(`${diagnosticLine(d)}\n`);
    return { ir: null, diagnostics };
  }
  for (const d of paths) io.stderr.write(`${diagnosticLine(d)}\n`);
  return { ir, diagnostics };
}

/** The table of --summary: a row per file, then the totals. */
function summary(ir, ms) {
  const per = new Map(ir.files.map((f) => [f.path, { units: 0, procs: 0, types: 0, ifaces: 0, args: 0 }]));
  for (const e of Object.values(ir.entities)) {
    const c = per.get(e.file);
    if (!c) continue;
    if (!e.parent) c.units++;
    if (e.kind === 'procedure') {
      c.procs++;
      c.args += e.args?.length ?? 0;
    }
    if (e.kind === 'type') c.types++;
    if (e.kind === 'interface') c.ifaces++;
  }
  const rows = [['file', 'form', 'lines', 'units', 'procedures', 'arguments', 'types', 'interfaces']];
  let lines = 0;
  for (const f of ir.files) {
    const c = per.get(f.path);
    lines += f.lines ?? 0;
    rows.push([f.path, f.skipped ? `skipped (${f.skipped})` : formOf(f), f.lines ?? '', c.units, c.procs, c.args, c.types,
      c.ifaces]);
  }
  const width = rows[0].map((_, i) => Math.max(...rows.map((r) => String(r[i]).length)));
  const fmt = (r) => r.map((x, i) => (i === 0 ? String(x).padEnd(width[i]) : String(x).padStart(width[i]))).join('  ');
  const entities = Object.keys(ir.entities).length;
  const total = [count(ir.files.length, 'file'), count(lines, 'line'), count(entities, 'entity', 'entities'),
    count(ir.diagnostics.length, 'diagnostic'), `${ms.toFixed(0)} ms`];
  return `${rows.map(fmt).join('\n')}\n\n${total.join(', ')}\n`;
}

/**
 * A file's form and how it was preprocessed: `free`, `fixed+cpp` (the built-in cpp), `free+fypp` (fypp.command, with
 * `+cpp` when its output had cpp directives), `free+command` (cpp.command).
 */
function formOf(f) {
  if (f.preprocessor === 'command') return `${f.form}+command`;
  return `${f.form}${f.preprocessor ? `+${f.preprocessor}` : ''}${f.cpp ? '+cpp' : ''}`;
}

// ---------------------------------------------------------------- --explain FILE:LINE

/**
 * Prints the doc comment covering a line, read with extract's explain: its lines, mark and direction, what it documents
 * and the rule in a sentence, or, attached to nothing, why. FILE is read alone when it is one of the sources (a file's
 * doc comments are read the same in the whole project), else the sources are read (FILE may be a file they include),
 * and FILE alone after them when they do not hold it; paths given are read as they are.
 * @returns {Promise<number>} 0 a doc comment covers the line; 1 none does (the nearest is named); 2 a setup error
 */
async function explainLine({ file, line }, flags, config, io) {
  const options = { ...config.generate, explain: true };
  const root = path.resolve(io.cwd, options.root ?? '.');
  const abs = path.resolve(io.cwd, file);
  const want = toPosix(path.relative(root, abs));
  try {
    if (!fs.statSync(abs).isFile()) throw new Error('not a file');
  } catch {
    throw new UsageError(`cannot explain ${file}:${line}: no such file`);
  }
  const alone = { ...options, sources: [abs] };
  const given = flags._.length > 0;
  let read;
  if (!given && isSource(abs, options, root)) read = await readModel(alone, io);
  else {
    read = await readModel(options, io);
    if (read.ir && !given && !holds(read.ir, want)) read = await readModel(alone, io);
  }
  if (!read.ir) return 2;
  const { ir } = read;
  if (!holds(ir, want)) {
    throw new UsageError(`cannot explain ${file}:${line}: the file is not among those read; give it, or a file that `
      + 'includes it, as a path');
  }
  const comments = commentsIn(ir, want);
  if (!comments.length) {
    const skipped = ir.files.find((f) => f.path === want)?.skipped;
    io.stdout.write(`no doc comment in ${want}${skipped ? `: the file was skipped (${skipped})` : ''}\n`);
    return 1;
  }
  const covering = comments.filter((c) => c.line <= line && line <= c.end);
  if (!covering.length) {
    const away = (c) => (line < c.line ? c.line - line : line - c.end);
    const near = comments.reduce((a, b) => (away(b) < away(a) || (away(b) === away(a) && b.line < a.line) ? b : a));
    const d = away(near);
    io.stdout.write(`no doc comment covers ${want}:${line}; the nearest is the ${near.block.mark} ${shape(near)} at `
      + `${where(want, near)}, ${count(d, 'line')} ${line < near.line ? 'below' : 'above'}\n`);
    return 1;
  }
  // the narrowest: a banner line inside a doc block is the line's own
  const c = covering.reduce((a, b) => {
    const span = (x) => x.end - x.line;
    return span(b) < span(a) || (span(b) === span(a) && a.unattached && !b.unattached) ? b : a;
  });
  io.stdout.write(describe(want, c));
  return 0;
}

/** Whether a file is one of the sources the options name (as extract discovers them). */
function isSource(abs, options, root) {
  const fypp = preprocessors(options)?.fypp ? options.fypp : undefined;
  return discover(options.sources ?? ['.'], { root, exclude: options.exclude, extensions: options.extensions, fypp })
    .includes(abs);
}

/** Whether the model read a file (a source, or a file a source includes), by its path relative to the root. */
const holds = (ir, rel) => ir.files.some((f) => f.path === rel || f.includes?.includes(rel));

/**
 * The doc comments of a file: each attached block once, with what it documents (one block may document several
 * names), and each one attached to nothing.
 */
function commentsIn(ir, file) {
  const groups = new Map();
  const attach = (b, owner, item) => {
    if ((b.file ?? owner.file) !== file) return;
    const key = `${b.line}:${b.end ?? b.line}:${b.inline ? 'inline' : ''}`;
    if (!groups.has(key)) groups.set(key, { line: b.line, end: b.end ?? b.line, block: b, targets: [] });
    groups.get(key).targets.push({ owner, item });
  };
  for (const e of Object.values(ir.entities)) {
    for (const b of e.doc?.blocks ?? []) attach(b, e, null);
    for (const a of e.args ?? []) for (const b of a.doc?.blocks ?? []) attach(b, e, { what: 'argument', name: a.name });
    if (e.result) for (const b of e.result.doc?.blocks ?? []) attach(b, e, { what: 'result', name: e.result.name });
    for (const p of e.params ?? []) for (const b of p.doc?.blocks ?? []) attach(b, e, { what: 'type parameter', name: p.name });
    for (const x of e.enumerators ?? []) for (const b of x.doc?.blocks ?? []) attach(b, e, { what: 'enumerator', name: x.name });
  }
  const out = [...groups.values()];
  for (const u of ir.unattached ?? []) if (u.file === file) out.push({ line: u.line, end: u.end ?? u.line, block: u, unattached: true });
  return out;
}

/** `block`, `line` or `comment` (one trailing a statement). */
const shape = (c) => (c.block.inline ? 'comment' : c.end > c.line ? 'block' : 'line');
const where = (file, c) => `${file}:${c.line}${c.end > c.line ? `-${c.end}` : ''}`;

/** An entity as a sentence names it: `the subroutine solve (module:linalg/procedure:solve, src/a.f90:15)`. */
function entityText(e) {
  const word = e.kind === 'procedure' ? e.proc ?? 'procedure'
    : e.kind === 'interface' ? ({ generic: 'generic interface', operator: 'operator interface', assignment:
      'assignment interface', dtio: 'defined I/O interface' }[e.ikind] ?? 'interface block')
      : e.kind === 'blockdata' ? 'block data' : e.kind === 'binding' ? 'type-bound procedure'
        : e.kind === 'variable' && e.parameter ? 'parameter' : e.kind;
  return `the ${word}${e.name ? ` ${e.name}` : ''} (${e.id}, ${e.file}:${e.line})`;
}

/** The doc comment's account: where, its mark and direction, its lines, then what it documents and the rule, or why not. */
function describe(file, c) {
  const b = c.block;
  const lines = b.lines.length;
  const toward = b.dir === 'before' ? ', for the item after it' : b.dir === 'after' ? ', for the item before it' : '';
  const head = `${where(file, c)}: a ${b.mark} ${shape(c)}${b.inline ? ' trailing a statement' : ''}${toward}`
    + `${lines > 1 ? ` (${count(lines, 'line')})` : ''}`;
  const out = [head, ...b.lines.map((l) => `  |${l}`)];
  if (c.unattached) {
    out.push(`Not attached (${b.reason}): ${UNATTACHED_REASONS[b.reason] ?? b.reason}.`);
  } else {
    const what = c.targets.map(({ owner, item }) => (item ? `the ${item.what} ${item.name} of ${entityText(owner)}`
      : entityText(owner)));
    out.push(`Documents ${and(what)}.`);
    if (b.rule) out.push(`Rule ${b.rule}: ${DOC_RULES[b.rule] ?? ''}.`);
  }
  return `${out.join('\n')}\n`;
}
