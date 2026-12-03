// From source files to the IR: form, cpp, includes, the reader and the parser, file by file. extract() first runs the
// preprocessor commands (fypp.command, cpp.command) that the options set, and those files are read from their output.

import fs from 'node:fs';
import path from 'node:path';
import { resolveForm } from './source/form.js';
import { CondTable, macroTable, preprocess } from './source/cpp.js';
import { readEvents, expandIncludes } from './source/reader.js';
import { discover, readText, toPosix } from './source/files.js';
import {
  CPP_DIRECTIVE, HAS_CPP, IS_FYPP, commandArgs, definesOpenMP, lineCount, preprocessors, runPreprocessors,
} from './source/command.js';
import { parseEvents } from './parse/parser.js';
import { buildIR } from './model/ir.js';

const VERSION = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;

const HAS_INCLUDE = /^[ \t]*include[ \t]*['"]/im;

/**
 * @typedef {object} ExtractOptions
 * @property {string} [root] the project folder; paths in the IR are relative to it
 * @property {string[]} [sources] files and folders to read (default: the root)
 * @property {string[]} [exclude] globs relative to the root
 * @property {string[]} [extensions] file extensions to read, without dots
 * @property {{ macros?: Record<string, string|number|boolean>, includeDirs?: string[], keepAllBranches?: boolean,
 *   command?: string[]|string }} [cpp] command: run instead of the built-in cpp on the files with directives (extract()
 *   only)
 * @property {{ command: string[]|string, extensions?: string[] }} [fypp] run on the fypp sources (extract() only)
 * @property {'free'|'fixed'} [form] force one source form for every file
 * @property {string[]} [fixedExtensions] extensions read as fixed form
 * @property {string[]} [freeExtensions] extensions read as free form
 * @property {number} [fixedLength] fixed-form line length: 72 (default), 132, or 0 for no limit
 * @property {object} [marks] doc-comment marks: docmark, predocmark, docmarkAlt, predocmarkAlt, postmark
 * @property {boolean} [explain] record why each doc comment went where it did: each doc block's `rule` and `mark`, and
 *   the comments attached to nothing, with their reason, in the model's `unattached` (SPEC §2.13; for dump --explain
 *   and doctor). Without it, the model is unchanged.
 */

/**
 * Reads every source and returns the IR. The preprocessor commands the options set run first, in parallel, on the files
 * that need them (fypp.command on the fypp sources, which are then found in folders too; cpp.command on the other files
 * with directives); the files are then read from their output.
 */
export async function extract(options = {}) {
  const root = path.resolve(options.root ?? '.');
  const files = sourceFiles(options);
  const outputs = await runPreprocessors(files, { ...options, root });
  return extractFiles(files, options, outputs.size ? (abs) => outputs.get(abs) ?? readText(abs) : readText);
}

/**
 * The sources extract() reads, as absolute paths, in discovery's order: those under `sources` (default: the root) with
 * the extensions read, but those `exclude` matches; with fypp.command set, the fypp sources too. generate --watch
 * searches for them with the same call (src/watch.js).
 * @param {ExtractOptions} [options]
 * @returns {string[]}
 */
export function sourceFiles(options = {}) {
  const fypp = preprocessors(options)?.fypp ? options.fypp : undefined;
  return discover(options.sources ?? ['.'], {
    root: path.resolve(options.root ?? '.'), exclude: options.exclude, extensions: options.extensions, fypp,
  });
}

/**
 * Reads the given files (absolute or relative to `root`) and returns the IR. It runs no command: `read` gives each
 * file's text, or, for a file a preprocessor command ran on (as extract() serves them), `{ preprocessor, text, lines }`
 * with the command's output and the file's own number of lines (and `omp`, `diagnostic`, as runPreprocessors gives
 * them), or `{ preprocessor, skipped, diagnostic? }` when the command failed or could not be started.
 */
export function extractFiles(files, options = {}, read = readText) {
  const ctx = createContext(options, read);
  const units = files.map((f) => parseOne(path.resolve(ctx.root, f), ctx));
  return buildIR(units, ctx);
}

/** Parses one in-memory source. `options.path` names it (default `input.f90`) and decides its form. */
export function parseSource(text, options = {}) {
  const name = options.path ?? 'input.f90';
  const root = path.resolve(options.root ?? '.');
  const abs = path.resolve(root, name);
  return extractFiles([abs], { ...options, root }, (f) => (f === abs ? text : readText(f)));
}

function createContext(options, read) {
  const root = path.resolve(options.root ?? '.');
  const files = [];
  const index = new Map();
  const fileIndex = (abs) => {
    let i = index.get(abs);
    if (i === undefined) {
      i = files.length;
      files.push(abs);
      index.set(abs, i);
    }
    return i;
  };
  const includeDirs = (options.cpp?.includeDirs ?? []).map((d) => path.resolve(root, d));
  const cache = new Map();
  // an included file is read as it is written, even one a preprocessor command ran on as a source of its own
  const readCached = (abs) => {
    if (!cache.has(abs)) {
      const got = read(abs);
      cache.set(abs, typeof got === 'string' ? got : readText(abs));
    }
    return cache.get(abs);
  };
  const exists = (abs) => {
    try {
      return fs.statSync(abs).isFile();
    } catch {
      return false;
    }
  };
  return {
    root,
    read,
    fileIndex,
    rel: (i) => toPosix(path.relative(root, files[i])),
    diagnostics: [],
    macros: macroTable(options.cpp?.macros),
    keepAll: !!options.cpp?.keepAllBranches,
    // cpp.command defines _OPENMP for the whole run, the files it does not run on (those without directives) too
    commandOmp: definesOpenMP(commandArgs(options.cpp?.command)),
    form: options.form,
    formOpts: { form: options.form, fixedExtensions: options.fixedExtensions, freeExtensions: options.freeExtensions },
    fixedLength: options.fixedLength ?? 72,
    marks: options.marks,
    explain: !!options.explain,
    generator: { name: 'fumadocs-fortran', version: VERSION },
    options: {
      ...(options.cpp?.macros && Object.keys(options.cpp.macros).length ? { macros: options.cpp.macros } : {}),
      ...(options.cpp?.keepAllBranches ? { keepAllBranches: true } : {}),
    },
    readInclude(name, from, angle, record) {
      const dirs = angle ? [...includeDirs, path.dirname(files[from])] : [path.dirname(files[from]), ...includeDirs];
      for (const d of dirs) {
        const abs = path.resolve(d, name);
        if (exists(abs)) {
          record?.(abs);
          return { text: readCached(abs), index: fileIndex(abs) };
        }
      }
      return null;
    },
  };
}

function parseOne(abs, ctx) {
  const idx = ctx.fileIndex(abs);
  const got = ctx.read(abs);
  // a file a preprocessor command ran on: its output, or why it is skipped
  const pre = typeof got === 'string' ? null : got;
  const text = pre ? pre.text : got;
  const info = { path: ctx.rel(idx) };
  const conds = new CondTable();
  if (pre) {
    info.preprocessor = pre.preprocessor;
    const d = pre.diagnostic;
    if (d) ctx.diagnostics.push({ code: d.code, severity: d.severity, file: idx, line: d.line, message: d.message });
    if (pre.skipped) {
      info.skipped = pre.skipped;
      return { info, roots: [], conds };
    }
  } else if (/\.fypp$/i.test(abs) || IS_FYPP.test(text)) {
    info.skipped = 'fypp';
    ctx.diagnostics.push({ code: 'fypp', severity: 'warning', file: idx, line: 1, message: 'fypp source skipped: run fypp first, and give fumadocs-fortran the Fortran it writes' });
    return { info, roots: [], conds };
  }
  const form = resolveForm(abs, text, ctx.formOpts);
  info.form = form;
  const includes = new Set();
  const env = {
    // cpp.command expanded the macros already, so its output is not expanded again
    macros: pre?.preprocessor === 'command' ? new Map() : new Map(ctx.macros),
    conds,
    keepAll: ctx.keepAll,
    form,
    diagnostics: ctx.diagnostics,
    readInclude: (name, from, angle) => ctx.readInclude(name, from, angle, (p) => includes.add(p)),
    // line markers (`# 12 "src/a.F90"`) name files relative to where the preprocessor ran: the project root
    fileIndex: (name) => ctx.fileIndex(path.resolve(ctx.root, name)),
  };
  let lines;
  let inactive = 0;
  // the built-in cpp also follows a command's line markers back to the file's lines
  const hasCpp = HAS_CPP.test(text);
  if (hasCpp) {
    const r = preprocess(text, idx, env);
    lines = r.lines;
    inactive = r.inactive.length;
  } else {
    lines = text.split('\n').map((s, i) => ({ s, f: idx, n: i + 1, c: 0 }));
  }
  // the file has cpp directives: cpp.command ran because it has; in fypp's output, those fypp passed on
  if (pre ? pre.preprocessor === 'command' || CPP_DIRECTIVE.test(text) : hasCpp) info.cpp = true;
  if (lines.length && lines[lines.length - 1].s === '' && lines[lines.length - 1].f === idx) lines.pop();
  info.lines = pre ? pre.lines : lineCount(text);
  if (HAS_INCLUDE.test(text) || includes.size) lines = expandIncludes(lines, env);
  // OpenMP's `!$` lines are code when _OPENMP is defined: in cpp.macros, or by cpp.command's flags, in every file
  const omp = ctx.keepAll || ctx.macros.has('_OPENMP') || ctx.commandOmp || !!pre?.omp;
  const events = readEvents(lines, { form, fixedLength: ctx.fixedLength, omp });
  const pctx = { file: idx, diagnostics: ctx.diagnostics, marks: ctx.marks, explain: ctx.explain };
  const roots = parseEvents(events, pctx);
  // what a command included, as its line markers name it
  for (const p of pre?.includes ?? []) includes.add(p);
  if (includes.size) info.includes = [...includes].map((p) => toPosix(path.relative(ctx.root, p)));
  if (inactive) info.inactiveLines = inactive;
  if (pctx.fileDirectives) info.directives = pctx.fileDirectives;
  // explain: the doc comments the parser attached to nothing
  return { info, roots, conds, ...(pctx.unattached ? { unattached: pctx.unattached } : {}) };
}
