#!/usr/bin/env node
// The nightly whole-repository run (SPEC §3.2): one corpus a run, as .github/workflows/nightly.yml runs each of them.
//
//   node scripts/nightly/run.mjs <corpus> [--update] [--work DIR] [--json FILE] [--summary FILE]
//   node scripts/nightly/run.mjs --labels JSON [--summary FILE]
//   node scripts/nightly/run.mjs --headings DIR
//   node scripts/nightly/run.mjs --sidebar OUT
//
// A corpus run takes a corpus that scripts/fetch-corpus.sh fetched at its pin (in .corpus, or FDF_CORPUS) and runs the
// package's own command line (bin/fumadocs-fortran.js) on it, from the corpus's folder, with its options (CORPORA):
// 1. dump --out: the model, and its counts as dump --summary counts them (files, units, procedures, arguments, types,
//    interfaces), with the files skipped, the lines, the entities and the diagnostics by severity;
// 2. the model against the IR's schema, schema/ir-1.json, with test/lib/schema.mjs's validator;
// 3. the corpus's labelled doc blocks (scripts/nightly/labels.json, through checkLabels of labels.mjs): the number
//    attached as labelled joins the counts;
// 4. generate into a folder of the run (a temporary one, or DIR/<corpus> with --work), and the pages it wrote;
// 5. check --render on that folder: what generate wrote is what the sources give, and each page compiles and renders,
//    with React, react-dom, @mdx-js/mdx, remark-gfm and remark-math from the repository's node_modules (the run's site
//    folder links to it; CI installs them with npm install --no-save, as its test job does);
// 6. for LAPACK, every BLAS and LAPACK routine of the registry (registry/lapack.json, 2,265) has a heading in those
//    pages; for stdlib-fypp, no fypp diagnostic, and its module set is the stdlib corpus's (the fpm deployment of the
//    same commit, SPEC §1.7) when that corpus is fetched too;
// 7. the counts against the corpus's baseline (scripts/nightly/baseline.json), with the differences that
//    scripts/nightly/allow.json accepts (compare.mjs): a file or a unit lost fails; any other change is reported.
// --update then writes the counts as the corpus's baseline, to be committed by hand, unless a check other than the
// comparison failed. --json writes the run's result, --summary appends it in Markdown (the job summary).
//
// Quantum ESPRESSO and Wannier90 are GPL: their runs print counts only, never the commands' own output (a diagnostic
// or a render error can quote code), and the workflow uploads nothing of them.
//
// --labels sums the corpora's labelled blocks from each corpus job's count, as the workflow's last job does with the
// jobs' outputs (`{"labels-lapack": "8/8", …}`), and fails under 38 of them (PLAN v0.1). --headings checks a folder
// of generated pages for the registry's routines (the weekly LAPACK build), and --sidebar the rendered sidebar of each
// page of a static export: fumadocs-ui's aside#nd-sidebar, at most 80,000 bytes (SPEC §1.5).
//
// Exit 0: every check passed; 1: one failed; 2: a mistake on the command line, a corpus not fetched, or what
// check --render needs not installed.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { names as registryNames } from '../../registry/read.mjs';
import {
  FIELDS, LABELS_NEEDED, checkAllow, compare, compareModules, describe, number, sumLabels,
} from './compare.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const BIN = path.join(ROOT, 'bin/fumadocs-fortran.js');
const CORPUS = process.env.FDF_CORPUS ? path.resolve(process.env.FDF_CORPUS) : path.join(ROOT, '.corpus');
const FILES = Object.freeze({
  baseline: path.join(ROOT, 'scripts/nightly/baseline.json'),
  allow: path.join(ROOT, 'scripts/nightly/allow.json'),
  labels: path.join(ROOT, 'scripts/nightly/labels.mjs'),
  schema: path.join(ROOT, 'schema/ir-1.json'),
  validator: path.join(ROOT, 'test/lib/schema.mjs'),
  pins: path.join(ROOT, 'scripts/fetch-corpus.sh'),
  report: path.join(ROOT, 'scripts/scale/export-report.mjs'),
});

/** What check --render renders the pages with, from the repository's node_modules. */
export const RENDER_PACKAGES = Object.freeze(['react', 'react-dom', '@mdx-js/mdx', 'remark-gfm', 'remark-math']);
const INSTALL = 'npm install --no-save --no-package-lock react@19 react-dom@19 @mdx-js/mdx@3 remark-gfm@4 '
  + 'remark-math@6';

/** SPEC §1.5: the most bytes of rendered sidebar (aside#nd-sidebar) a page of the weekly LAPACK build may have. */
export const SIDEBAR_BUDGET = 80000;

/** The most lines of a list (diagnostics, render failures, schema errors) a run prints; the rest are counted. */
const SHOWN = 20;

/** The fypp flags of stdlib's fpm deployment, which scripts/fetch-corpus.sh writes beside stdlib-fypp's sources. */
function fyppFlags(dir) {
  const file = path.join(dir, 'fypp-flags.txt');
  try {
    return fs.readFileSync(file, 'utf8').trim();
  } catch {
    throw new Error(`${shown(file)} is missing (scripts/fetch-corpus.sh stdlib-fypp writes it)`);
  }
}

/**
 * The corpora, by their names in scripts/fetch-corpus.sh. `args(dir)`: the reading options and paths, against the
 * corpus's folder, the root, from which the commands run (a FORD project file or fpm.toml there is read as a user's
 * run reads it); `fetch`: the corpora the run needs (default: its own); `gpl`: counts only; `headings`: the registry's
 * LAPACK and BLAS routines must each have a heading; `forbid`: diagnostic codes that fail the run; `modules`: the
 * corpus whose module set the run's must equal (when it is fetched).
 */
export const CORPORA = Object.freeze({
  lapack: { args: () => ['BLAS/SRC', 'SRC', 'INSTALL'], headings: true },
  scalapack: { args: () => ['SRC', 'PBLAS/SRC', 'TOOLS'] },
  // its FORD project file as it is: sources, preprocessor, display and the overview's introduction (SPEC §2.10)
  'json-fortran': { args: () => ['--ford', 'ford.md'] },
  qe: { args: () => ['-I', 'include', 'PW/src'], gpl: true },
  wannier90: { args: () => ['-I', 'src', 'src'], gpl: true },
  // stdlib's fpm deployment, fypp already run
  stdlib: { args: () => ['-I', 'src', '-I', 'include', 'src'] },
  // the fypp sources of the commit that deployment comes from, through fypp (scripts/fetch-corpus.sh fypp) with the
  // deployment's flags, run from the root (SPEC §1.7)
  'stdlib-fypp': {
    fetch: ['stdlib-fypp', 'fypp'],
    args: (dir) => ['--fypp', `python3 ../fypp/bin/fypp ${fyppFlags(dir)}`, '-I', 'include', 'src'],
    forbid: ['fypp', 'fypp-failed', 'preprocessor-missing'],
    modules: 'stdlib',
  },
  fpm: { args: () => ['src'] },
  miniweather: { args: () => ['fortran'] },
});

// ---------------------------------------------------------------- helpers

class UsageError extends Error {}

/** A path for a message: relative to the repository's top folder when it is under it. */
function shown(p) {
  const rel = path.relative(ROOT, p);
  return rel && !rel.startsWith('..') && !path.isAbsolute(rel) ? rel : p;
}

const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const firstLine = (x) => String(x?.message ?? x ?? '').split('\n')[0].trim();
const plural = (n, one, many = `${one}s`) => `${number(n)} ${n === 1 ? one : many}`;
const and = (xs) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}` : xs.join(''));
const byName = (a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);

/** The pins of scripts/fetch-corpus.sh (`name|repository|ref|commit|folders`), by name. */
export function readPins(text = fs.readFileSync(FILES.pins, 'utf8')) {
  const pins = new Map();
  for (const m of text.matchAll(/^([\w.-]+)\|(https:\/\/[^|\s]+)\|([^|]*)\|([0-9a-f]{40})\|([^|\n]*)$/gm)) {
    pins.set(m[1], { url: m[2], ref: m[3].trim(), commit: m[4], dirs: m[5].trim().split(/\s+/).filter(Boolean) });
  }
  return pins;
}

/**
 * Why a corpus is not there as its pin says (as scripts/fetch-corpus.sh leaves it: fetched at the pin's commit, with
 * each of the pin's folders), or null when it is.
 */
function notFetched(name, pins) {
  const pin = pins.get(name);
  if (!pin) return `scripts/fetch-corpus.sh has no pin named ${name}`;
  const dir = path.join(CORPUS, name);
  let commit = null;
  try {
    commit = fs.readFileSync(path.join(dir, '.fetched'), 'utf8').trim();
  } catch {
    // not fetched
  }
  if (commit !== pin.commit) {
    return `${shown(dir)} is not fetched${commit ? ` at its pin, ${pin.commit.slice(0, 12)}` : ''}`;
  }
  const lacking = pin.dirs.filter((d) => !fs.existsSync(path.join(dir, d)));
  return lacking.length ? `${shown(dir)} lacks ${lacking.join(', ')}` : null;
}

/** Every file under a folder whose name ends with `ext`, in name order (symbolic links are not followed). */
export function filesUnder(dir, ext) {
  const out = [];
  const visit = (d) => {
    let entries;
    try {
      entries = fs.readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries.sort(byName)) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) visit(p);
      else if (e.isFile() && e.name.endsWith(ext)) out.push(p);
    }
  };
  visit(dir);
  return out;
}

/** The folder of node_modules that holds a resolved file, or null. */
function modulesFolder(file) {
  for (let d = path.dirname(file); path.dirname(d) !== d; d = path.dirname(d)) {
    if (path.basename(d) === 'node_modules') return d;
  }
  return null;
}

/** Where a package resolves from a folder (its package.json's place), or null. */
function resolveFrom(dir, spec) {
  try {
    return createRequire(path.join(dir, 'package.json')).resolve(spec);
  } catch {
    return null;
  }
}

/** A command's ending in words: `exited 2`, `was stopped by SIGKILL`, `could not start: …`. */
function ending(r) {
  if (r.error) return `could not start: ${firstLine(r.error)}`;
  if (r.signal) return `was stopped by ${r.signal}`;
  return `exited ${r.status}`;
}

// ---------------------------------------------------------------- what a run measures

/**
 * A model's counts, as dump --summary counts them (units are the entities without a parent; arguments are the
 * procedures'), with the files skipped, the lines, every entity, and the diagnostics by severity.
 * @param {{ files: Array<{ skipped?: string, lines?: number }>, entities: Record<string, any>,
 *   diagnostics?: Array<{ severity?: string }> }} ir
 * @returns {Record<string, number>}
 */
export function countsOf(ir) {
  const c = {
    files: ir.files.length, skipped: 0, lines: 0, units: 0, procedures: 0, arguments: 0, types: 0, interfaces: 0,
    entities: 0, errors: 0, warnings: 0,
  };
  for (const f of ir.files) {
    if (f.skipped) c.skipped++;
    c.lines += f.lines ?? 0;
  }
  for (const e of Object.values(ir.entities)) {
    c.entities++;
    if (!e.parent) c.units++;
    if (e.kind === 'procedure') {
      c.procedures++;
      c.arguments += e.args?.length ?? 0;
    }
    if (e.kind === 'type') c.types++;
    if (e.kind === 'interface') c.interfaces++;
  }
  for (const d of ir.diagnostics ?? []) {
    if (d.severity === 'error') c.errors++;
    else if (d.severity === 'warning') c.warnings++;
  }
  return c;
}

/** A model's diagnostics by code, the most frequent first: [[code, n], …]. */
export function codesOf(ir) {
  const n = new Map();
  for (const d of ir.diagnostics ?? []) n.set(d.code ?? '(none)', (n.get(d.code ?? '(none)') ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
}

/** The names of a model's modules, in lower case and name order. */
export function modulesOf(ir) {
  return [...new Set(Object.values(ir.entities).filter((e) => e.kind === 'module')
    .map((e) => String(e.name).toLowerCase()))].sort();
}

/** Markdown and MDX backslash escapes undone, and the character references the generator writes decoded. */
const plainText = (s) => s.replace(/\\([!-/:-@[-`{-~])/g, '$1')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');

/**
 * The names the generated pages under a folder give their headings with an anchor (`### dgesv [#dgesv]`, as
 * src/emit/pages.js writes an entity's), outside fenced code, in lower case, without the ` · folder` that labels a
 * same-named copy (`### DGEMV · SRC/VARIANTS/x [#dgemv-src-variants-x]`).
 * @param {string} dir
 * @returns {Set<string>}
 */
export function headingNames(dir) {
  const out = new Set();
  for (const file of filesUnder(dir, '.mdx')) {
    let fence = null;
    for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
      const mark = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
      if (fence) {
        if (mark && mark[1][0] === fence[0] && mark[1].length >= fence.length && !mark[2].trim()) fence = null;
        continue;
      }
      if (mark) {
        fence = mark[1];
        continue;
      }
      const m = /^#{2,6}[ \t]+(.+?)[ \t]+\[#[^\]\s]+\][ \t]*$/.exec(line);
      if (m) out.add(plainText(m[1]).replace(/ · .*$/, '').toLowerCase());
    }
  }
  return out;
}

/**
 * The names that have no heading in the generated pages under a folder: by default, the registry's BLAS and LAPACK
 * routines (registry/lapack.json).
 * @param {string} dir
 * @param {string[]} [want]
 */
export function missingHeadings(dir, want = registryNames('lapack')) {
  const have = headingNames(dir);
  return want.filter((n) => !have.has(n.toLowerCase()));
}

/**
 * The model checked against schema/ir-1.json by test/lib/schema.mjs's validator, as `validate(schema, value)`: the
 * errors it gives (none when it returns nothing, true, an empty list, or `{ valid: true }`), or the message it throws.
 * @returns {Promise<string[]>}
 */
export async function schemaErrors(ir, { schemaFile = FILES.schema, validatorFile = FILES.validator } = {}) {
  for (const f of [schemaFile, validatorFile]) if (!fs.existsSync(f)) return [`${shown(f)} is missing`];
  const schema = readJson(schemaFile);
  const lib = await import(pathToFileURL(validatorFile).href);
  const validate = [lib.validate, lib.default].find((f) => typeof f === 'function');
  if (!validate) return [`${shown(validatorFile)} exports no validate function`];
  let r;
  try {
    r = await validate(schema, ir);
  } catch (e) {
    return [firstLine(e)];
  }
  const text = (e) => (typeof e === 'string' ? e : e?.message
    ? `${e.path ?? e.instancePath ?? ''}${e.path ?? e.instancePath ? ': ' : ''}${e.message}` : JSON.stringify(e));
  if (r === undefined || r === null || r === true) return [];
  if (r === false) return ['the model does not validate'];
  if (Array.isArray(r)) return r.map(text);
  if (Array.isArray(r.errors) && r.errors.length) return r.errors.map(text);
  return r.valid === false ? ['the model does not validate'] : [];
}

// ---------------------------------------------------------------- a corpus's run

/**
 * Runs the command line on a corpus, from its folder: its output, its exit status and its time.
 * @returns {{ status: number|null, signal: string|null, error?: Error, stdout: string, stderr: string, ms: number }}
 */
function cli(args, cwd) {
  const t0 = Date.now();
  const r = spawnSync(process.execPath, [BIN, ...args], { cwd, encoding: 'utf8', maxBuffer: 1 << 30 });
  return {
    status: r.status, signal: r.signal, error: r.error, stdout: r.stdout ?? '', stderr: r.stderr ?? '',
    ms: Date.now() - t0,
  };
}

/**
 * The site folder check --render renders from, in the run's folder: the nearest package.json above the output folder,
 * and node_modules linked to the folder of node_modules that the repository resolves React from (RENDER_PACKAGES are
 * checked there first), as a site's own packages are found.
 */
function siteFolder(work) {
  const site = path.join(work, 'site');
  fs.mkdirSync(site, { recursive: true });
  fs.writeFileSync(path.join(site, 'package.json'), '{ "private": true }\n');
  fs.symlinkSync(modulesFolder(resolveFrom(ROOT, 'react')), path.join(site, 'node_modules'), 'junction');
  return site;
}

/**
 * One corpus's run (the header's steps 1 to 7).
 * @param {string} name
 * @param {{ update?: boolean, work?: string|null, json?: string|null, summary?: string|null }} opts
 * @returns {Promise<number>} the exit code
 */
async function runCorpus(name, { update = false, work: workArg = null, json = null, summary = null } = {}) {
  const def = CORPORA[name];
  const gpl = Boolean(def.gpl);
  const say = (line) => console.log(`${name}: ${line}`);
  // a command's own output, for a corpus whose code may be quoted
  const echo = (r) => {
    if (gpl) return;
    if (r.stdout) process.stdout.write(r.stdout.endsWith('\n') ? r.stdout : `${r.stdout}\n`);
    if (r.stderr) process.stderr.write(r.stderr.endsWith('\n') ? r.stderr : `${r.stderr}\n`);
  };
  const list = (lines) => {
    if (gpl) return;
    for (const l of lines.slice(0, SHOWN)) console.log(`  ${l}`);
    if (lines.length > SHOWN) console.log(`  … and ${number(lines.length - SHOWN)} more`);
  };

  const pins = readPins();
  const needs = def.fetch ?? [name];
  const absent = needs.map((n) => notFetched(n, pins)).filter(Boolean);
  if (absent.length) {
    console.error(`run: ${name}: ${absent.join('; ')} (scripts/fetch-corpus.sh ${needs.join(' ')})`);
    return 2;
  }
  let allow;
  try {
    allow = checkAllow(readJson(FILES.allow));
  } catch (e) {
    console.error(`run: ${firstLine(e)}`);
    return 2;
  }
  const dir = path.join(CORPUS, name);
  let args;
  try {
    args = def.args(dir);
  } catch (e) {
    console.error(`run: ${name}: ${firstLine(e)}`);
    return 2;
  }
  const lacking = RENDER_PACKAGES.filter((p) => !resolveFrom(ROOT, p));
  if (lacking.length) {
    console.error(`run: check --render needs ${and(lacking)}, which cannot be found from ${shown(ROOT)}: ${INSTALL}`);
    return 2;
  }
  const work = workArg ? path.resolve(workArg, name) : fs.mkdtempSync(path.join(os.tmpdir(), `fdf-nightly-${name}-`));
  if (workArg) fs.rmSync(work, { recursive: true, force: true });
  fs.mkdirSync(work, { recursive: true });
  const site = siteFolder(work);
  const out = path.join(site, 'content/docs/api');
  const pin = pins.get(name);
  say(`${pin.ref} (${pin.commit.slice(0, 12)}), in ${work}`);

  const failures = []; // every check but the comparison: they keep --update from writing
  const result = {
    corpus: name, ref: pin.ref, commit: pin.commit, gpl, counts: null, baseline: null, checks: {}, ms: {},
  };
  const quote = (a) => (/[\s"']/.test(a) ? JSON.stringify(a) : a);
  const step = (words, extra) => {
    const command = [...words, ...args, ...extra];
    say(`fumadocs-fortran ${command.map(quote).join(' ')}`);
    const r = cli(command, dir);
    result.ms[words[0]] = r.ms;
    echo(r);
    return r;
  };
  const finish = () => finishRun(name, { result, failures, update, json, summary, work, keep: Boolean(workArg), say });

  // 1. the model
  const irFile = path.join(work, 'ir.json');
  const d = step(['dump'], ['--out', irFile]);
  if ((d.status !== 0 && d.status !== 1) || !fs.existsSync(irFile)) {
    failures.push(`dump ${ending(d)}${gpl ? '' : ': see its output above'}`);
    return finish();
  }
  let ir;
  try {
    ir = readJson(irFile);
  } catch (e) {
    // a parse error can quote the text it stopped at: for a GPL corpus, only that it failed
    failures.push(`the model dump wrote cannot be read${gpl ? '' : `: ${firstLine(e)}`}`);
    return finish();
  }
  const counts = countsOf(ir);
  result.counts = counts;
  const codes = codesOf(ir);
  result.checks.diagnostics = Object.fromEntries(codes);
  say(`${plural(counts.files, 'file')} (${number(counts.skipped)} skipped), ${plural(counts.lines, 'line')}; `
    + `${plural(counts.units, 'unit')}, ${plural(counts.procedures, 'procedure')}, `
    + `${plural(counts.arguments, 'argument')}, ${plural(counts.types, 'type')}, `
    + `${plural(counts.interfaces, 'interface')}; ${plural(counts.entities, 'entity', 'entities')}; `
    + `${plural(counts.errors, 'error')}, ${plural(counts.warnings, 'warning')}`
    + `${codes.length ? ` (diagnostics by code: ${codes.map(([c, n]) => `${c} ${number(n)}`).join(', ')})` : ''}`);
  for (const code of def.forbid ?? []) {
    const n = (ir.diagnostics ?? []).filter((x) => x.code === code).length;
    if (n) failures.push(`${plural(n, `${code} diagnostic`)}, which this corpus must not have`);
  }

  // 2. the schema
  const errors = await schemaErrors(ir);
  result.checks.schema = { errors: errors.length, ...(gpl ? {} : { first: errors.slice(0, SHOWN) }) };
  if (errors.length) {
    failures.push(`the model does not validate against schema/ir-1.json: ${plural(errors.length, 'error')}`);
    list(errors);
  } else say('the model validates against schema/ir-1.json');

  // 3. the labelled doc blocks
  try {
    if (!fs.existsSync(FILES.labels)) throw new Error(`${shown(FILES.labels)} is missing`);
    const { checkLabels } = await import(pathToFileURL(FILES.labels).href);
    if (typeof checkLabels !== 'function') throw new Error(`${shown(FILES.labels)} exports no checkLabels`);
    const r = await checkLabels(name, ir);
    result.checks.labels = { total: r.total, correct: r.correct, ...(gpl ? {} : { misses: r.misses ?? [] }) };
    if (r.total) {
      counts.labels = r.correct;
      say(`labelled doc blocks: ${number(r.correct)} of ${number(r.total)} attached as labelled`);
      list((r.misses ?? []).map((m) => `${m.file}:${m.line}: expected ${m.expect ?? 'nothing'}, `
        + `got ${m.got ?? 'nothing'}`));
    }
  } catch (e) {
    failures.push(`the labelled doc blocks: ${firstLine(e)}`);
  }

  // 4. the pages
  const g = step(['generate'], ['--out', out]);
  if (g.status !== 0 && g.status !== 1) {
    failures.push(`generate ${ending(g)}`);
    return finish();
  }
  counts.pages = filesUnder(out, '.mdx').length;
  say(`generate wrote ${plural(counts.pages, 'page')}`);

  // 5. drift and rendering
  const c = step(['check', '--render'], ['--out', out]);
  const rendered = /([\d,]+) pages? rendered(?:, ([\d,]+) failed,)? in/.exec(c.stdout);
  const drift = /\(([\d,]+) changed, ([\d,]+) missing, ([\d,]+) stale\)/.exec(c.stdout);
  const num = (s) => Number(String(s ?? '0').replace(/,/g, ''));
  result.checks.render = {
    status: c.status, rendered: rendered ? num(rendered[1]) : null, failed: rendered ? num(rendered[2]) : null,
    drift: drift ? num(drift[1]) + num(drift[2]) + num(drift[3]) : null,
  };
  if (c.status !== 0) {
    const what = [];
    if (result.checks.render.failed) what.push(`${plural(result.checks.render.failed, 'page')} failed to render`);
    if (result.checks.render.drift) what.push(`${plural(result.checks.render.drift, 'file')} drifted`);
    failures.push(`check --render ${ending(c)}${what.length ? `: ${what.join(', ')}` : ''}`);
  }
  if (rendered) {
    const failed = rendered[2] ? `, ${number(num(rendered[2]))} failed` : '';
    say(`check --render: ${plural(num(rendered[1]), 'page')} rendered${failed}`);
  }

  // 6. LAPACK's registry headings; stdlib-fypp's module set
  if (def.headings) {
    const want = registryNames('lapack');
    const lost = missingHeadings(out, want);
    result.checks.headings = { total: want.length, missing: lost };
    say(`registry headings: ${number(want.length - lost.length)} of ${number(want.length)} BLAS and LAPACK routines`);
    if (lost.length) {
      failures.push(`${plural(lost.length, 'registry routine')} without a heading`);
      list(lost);
    }
  }
  if (def.modules) {
    const other = def.modules;
    const why = notFetched(other, pins);
    if (why) {
      say(`module set: not compared, as ${why} (scripts/fetch-corpus.sh ${other})`);
    } else {
      const otherIr = path.join(work, `${other}.json`);
      const at = path.join(CORPUS, other);
      const r = cli(['dump', ...CORPORA[other].args(at), '--out', otherIr], at);
      let theirs = null;
      try {
        if (r.status === 0 || r.status === 1) theirs = modulesOf(readJson(otherIr));
      } catch {
        // no model: said below
      }
      if (!theirs) {
        failures.push(`dump of ${other}, for its module set, ${ending(r)}${r.status === 0 || r.status === 1
          ? ', and its model cannot be read' : ''}`);
        echo(r);
      } else {
        const m = compareModules(modulesOf(ir), theirs, allow[name] ?? [], { mine: name, theirs: other });
        result.checks.modules = m;
        say(`module set: ${plural(m.mine, 'module')} here, ${number(m.theirs)} in ${other}`
          + `${m.failures.length ? `; ${number(m.failures.length)} differ` : ''}`
          + `${m.allowed.length ? `; ${number(m.allowed.length)} accepted by allow.json` : ''}`);
        if (m.failures.length) {
          failures.push(`${plural(m.failures.length, 'module')} only one of ${name} and ${other} has`);
          list(m.failures.map((x) => `${x.module}: only in ${x.only}`));
        }
      }
    }
  }

  // 7. the baseline
  const baseline = fs.existsSync(FILES.baseline) ? readJson(FILES.baseline) : {};
  result.baseline = baseline[name] ?? null;
  result.compare = compare(result.baseline, counts, allow[name] ?? []);
  return finish();
}

/** A run's end: its comparison printed, the baseline written (--update), its result and summary written. */
function finishRun(name, { result, failures, update, json, summary, work, keep, say }) {
  const cmp = result.compare;
  if (cmp) {
    if (!cmp.baseline) {
      say(`no baseline for this corpus: nothing compared${update ? '' : ' (run.mjs --update writes one)'}`);
    }
    for (const d of cmp.failures) say(`lost: ${describe(d)}`);
    for (const d of cmp.changes) say(`changed: ${describe(d)}`);
    for (const d of cmp.allowed) say(`accepted: ${describe(d)}`);
    if (cmp.baseline && !cmp.failures.length && !cmp.changes.length && !cmp.allowed.length) say('as the baseline');
  }
  const lost = cmp?.failures ?? [];
  let wrote = false;
  if (update) {
    if (failures.length || !result.counts) say('the baseline is not written, as a check failed');
    else {
      writeBaseline(name, result.counts);
      wrote = true;
      say('wrote its counts into scripts/nightly/baseline.json');
    }
  }
  const all = [...failures, ...(update && wrote ? [] : lost.map((d) => `lost: ${describe(d)}`))];
  result.ok = all.length === 0;
  result.failures = all;
  for (const f of all) console.error(`${name}: FAIL ${f}`);
  if (result.ok) say('passed');
  if (json) {
    fs.mkdirSync(path.dirname(path.resolve(json)), { recursive: true });
    fs.writeFileSync(path.resolve(json), `${JSON.stringify(result, null, 2)}\n`);
  }
  if (summary) fs.appendFileSync(path.resolve(summary), corpusSummary(result));
  if (!keep && result.ok) fs.rmSync(work, { recursive: true, force: true });
  else if (!keep) say(`its files are kept in ${work}`);
  return result.ok ? 0 : 1;
}

/** Writes a corpus's counts as its baseline, the corpora in name order and each count in FIELDS' order. */
function writeBaseline(name, counts) {
  const all = fs.existsSync(FILES.baseline) ? readJson(FILES.baseline) : {};
  const keys = [...FIELDS.filter((f) => counts[f] !== undefined),
    ...Object.keys(counts).filter((f) => !FIELDS.includes(f))];
  all[name] = Object.fromEntries(keys.map((k) => [k, counts[k]]));
  const sorted = Object.fromEntries(Object.keys(all).sort().map((k) => [k, all[k]]));
  fs.writeFileSync(FILES.baseline, `${JSON.stringify(sorted, null, 2)}\n`);
}

/** A corpus's run in Markdown, for the job summary: its counts against the baseline, its checks and its failures. */
export function corpusSummary(result) {
  const lines = [`### ${result.corpus} (${result.ref})`, ''];
  const base = result.baseline;
  if (result.counts) {
    lines.push(`| Count | ${base ? 'Baseline | ' : ''}This run |`, `| --- | ${base ? '---: | ' : ''}---: |`);
    const keys = [...FIELDS, ...Object.keys(result.counts)].filter((k, i, a) => a.indexOf(k) === i);
    for (const k of keys) {
      if (result.counts[k] === undefined && base?.[k] === undefined) continue;
      lines.push(`| ${k} | ${base ? `${base[k] === undefined ? '' : number(base[k])} | ` : ''}`
        + `${result.counts[k] === undefined ? '' : number(result.counts[k])} |`);
    }
    lines.push('');
  }
  const c = result.checks;
  if (c.schema) lines.push(`- schema: ${c.schema.errors ? `${plural(c.schema.errors, 'error')}` : 'valid'}`);
  if (c.labels?.total) lines.push(`- labelled doc blocks: ${number(c.labels.correct)} of ${number(c.labels.total)}`);
  if (c.render?.rendered !== null && c.render?.rendered !== undefined) {
    const failed = c.render.failed ? `, ${number(c.render.failed)} failed` : '';
    lines.push(`- check --render: ${plural(c.render.rendered, 'page')} rendered${failed}`);
  }
  if (c.headings) {
    const found = c.headings.total - c.headings.missing.length;
    lines.push(`- registry headings: ${number(found)} of ${number(c.headings.total)}`);
  }
  if (c.modules) {
    lines.push(`- module set: ${number(c.modules.failures.length)} differences, `
      + `${number(c.modules.allowed.length)} accepted`);
  }
  const cmp = result.compare;
  if (cmp && !cmp.baseline) lines.push('- no baseline: nothing compared');
  for (const d of cmp?.changes ?? []) lines.push(`- changed: ${describe(d)}`);
  for (const d of cmp?.allowed ?? []) lines.push(`- accepted: ${describe(d)}`);
  for (const f of result.failures ?? []) lines.push(`- **failed**: ${f}`);
  if (result.ok) lines.push('- passed');
  return `${lines.join('\n')}\n\n`;
}

// ---------------------------------------------------------------- the other modes

/** --labels: the corpora's counts summed; exit 1 under LABELS_NEEDED. */
function labelsMode(text, summary) {
  let outputs;
  try {
    outputs = JSON.parse(text || '{}');
  } catch (e) {
    console.error(`run: --labels takes the corpus jobs' outputs as JSON: ${firstLine(e)}`);
    return 2;
  }
  const s = sumLabels(outputs);
  for (const c of s.corpora) console.log(`labels: ${c.corpus}: ${number(c.correct)} of ${number(c.total)}`);
  const line = `${number(s.correct)} of ${number(s.total)} labelled doc blocks attached as labelled, over `
    + `${plural(s.corpora.length, 'corpus', 'corpora')} (at least ${LABELS_NEEDED} needed)`;
  if (s.ok) console.log(`labels: ${line}`);
  else console.error(`labels: FAIL ${line}`);
  if (summary) {
    const rows = s.corpora.map((c) => `| ${c.corpus} | ${number(c.correct)} of ${number(c.total)} |`);
    fs.appendFileSync(path.resolve(summary), ['### Labelled doc blocks', '', '| Corpus | Attached as labelled |',
      '| --- | ---: |', ...rows, `| **All** | **${number(s.correct)} of ${number(s.total)}** |`, '',
      `${s.ok ? 'Passed' : '**Failed**'}: at least ${LABELS_NEEDED} needed (PLAN v0.1).`, '', ''].join('\n'));
  }
  return s.ok ? 0 : 1;
}

/** --headings: the registry's BLAS and LAPACK routines in a folder of generated pages; exit 1 when one is missing. */
function headingsMode(dir) {
  const folder = path.resolve(dir);
  if (!fs.existsSync(folder) || !fs.statSync(folder).isDirectory()) {
    console.error(`run: --headings: no folder ${dir}`);
    return 2;
  }
  const want = registryNames('lapack');
  const lost = missingHeadings(folder, want);
  console.log(`registry headings: ${number(want.length - lost.length)} of ${number(want.length)} BLAS and LAPACK `
    + `routines have a heading in ${dir}`);
  for (const n of lost.slice(0, 50)) console.log(`  no heading: ${n}`);
  if (lost.length > 50) console.log(`  … and ${number(lost.length - 50)} more`);
  return lost.length ? 1 : 0;
}

/** --sidebar: each page's rendered sidebar in a static export, at most SIDEBAR_BUDGET bytes. */
async function sidebarMode(dir) {
  const folder = path.resolve(dir);
  if (!fs.existsSync(folder) || !fs.statSync(folder).isDirectory()) {
    console.error(`run: --sidebar: no folder ${dir}`);
    return 2;
  }
  const { exportReport } = await import(pathToFileURL(FILES.report).href);
  const pages = exportReport(folder).pages.filter((p) => p.sidebar > 0).sort((a, b) => b.sidebar - a.sidebar);
  if (!pages.length) {
    console.error(`run: --sidebar: no page of ${dir} has an aside#nd-sidebar`);
    return 1;
  }
  const over = pages.filter((p) => p.sidebar > SIDEBAR_BUDGET);
  for (const p of pages.slice(0, 5)) console.log(`sidebar: ${number(p.sidebar)} bytes  ${p.page}`);
  const line = `the largest of ${plural(pages.length, 'sidebar')} is ${number(pages[0].sidebar)} bytes `
    + `(${pages[0].page}), of at most ${number(SIDEBAR_BUDGET)}`;
  if (over.length) console.error(`sidebar: FAIL ${line}; ${plural(over.length, 'page')} over`);
  else console.log(`sidebar: ${line}`);
  return over.length ? 1 : 0;
}

// ---------------------------------------------------------------- the command line

const USAGE = [
  'usage: node scripts/nightly/run.mjs <corpus> [--update] [--work DIR] [--json FILE] [--summary FILE]',
  '       node scripts/nightly/run.mjs --labels JSON [--summary FILE]',
  '       node scripts/nightly/run.mjs --headings DIR',
  '       node scripts/nightly/run.mjs --sidebar OUT',
  `corpora: ${Object.keys(CORPORA).join(', ')}`,
].join('\n');

/** The command line read; throws a UsageError at the first mistake. */
export function parseArgs(argv) {
  const out = { corpus: null, update: false, work: null, json: null, summary: null, labels: null, headings: null,
    sidebar: null, help: false };
  const VALUES = { '--work': 'work', '--json': 'json', '--summary': 'summary', '--labels': 'labels',
    '--headings': 'headings', '--sidebar': 'sidebar' };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const eq = arg.startsWith('--') ? arg.indexOf('=') : -1;
    const flag = eq > 0 ? arg.slice(0, eq) : arg;
    if (flag === '--help' || flag === '-h') out.help = true;
    else if (flag === '--update') {
      if (eq > 0) throw new UsageError('--update takes no value');
      out.update = true;
    } else if (Object.hasOwn(VALUES, flag)) {
      let value = eq > 0 ? arg.slice(eq + 1) : argv[++i];
      if (value === undefined) throw new UsageError(`${flag} needs a value`);
      out[VALUES[flag]] = value;
    } else if (arg.startsWith('-')) throw new UsageError(`unknown option ${flag}`);
    else if (out.corpus) throw new UsageError(`one corpus a run, not ${out.corpus} and ${arg}`);
    else out.corpus = arg;
  }
  if (out.help) return out;
  const modes = [out.corpus && 'a corpus', out.labels !== null && '--labels', out.headings !== null && '--headings',
    out.sidebar !== null && '--sidebar'].filter(Boolean);
  if (modes.length > 1) throw new UsageError(`${and(modes)} do not go together`);
  if (!modes.length) throw new UsageError('a corpus is needed');
  if (out.corpus && !Object.hasOwn(CORPORA, out.corpus)) throw new UsageError(`unknown corpus ${out.corpus}`);
  if (!out.corpus) {
    const own = ['update', 'work', 'json'].filter((k) => (k === 'update' ? out.update : out[k] !== null));
    if (own.length) throw new UsageError(`--${own[0]} goes with a corpus`);
    if (out.summary !== null && out.labels === null) throw new UsageError('--summary goes with a corpus or --labels');
  }
  return out;
}

/**
 * Runs the command line.
 * @param {string[]} argv the arguments after the script
 * @returns {Promise<number>} the exit code
 */
export async function main(argv) {
  let args;
  try {
    args = parseArgs(argv);
  } catch (e) {
    if (!(e instanceof UsageError)) throw e;
    console.error(`run: ${e.message}\n${USAGE}`);
    return 2;
  }
  if (args.help) {
    console.log(USAGE);
    return 0;
  }
  if (args.labels !== null) return labelsMode(args.labels, args.summary);
  if (args.headings !== null) return headingsMode(args.headings);
  if (args.sidebar !== null) return sidebarMode(args.sidebar);
  return runCorpus(args.corpus, args);
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  process.exitCode = await main(process.argv.slice(2));
}
