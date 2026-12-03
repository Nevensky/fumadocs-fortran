// Preprocessor commands: fypp.command runs on fypp sources, cpp.command on the other files with preprocessor
// directives, in place of the built-in cpp. extract() runs them before it parses; extractFiles then reads each
// command's output in place of its file. A command runs from the project root on one file, given relative to the root,
// and writes the file preprocessed, with line markers (`# 12 "src/x.fypp"`), to standard output: the built-in cpp
// follows the markers back to the file's own lines, so the model points at them. Commands run in parallel, at most as
// many at a time as Node may use CPUs, and nothing is cached. extractFiles and parseSource run no command.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { decodeText, readText, toPosix } from './files.js';

/** A source in fypp's syntax: a `#:` directive, or a `${…}$` or `@{…}@` inline. */
export const IS_FYPP = /^[ \t]*#:|\$\{[^}\n]*\}\$|@\{[^}\n]*\}@/m;

/** A source with C preprocessor directives or line markers. */
export const HAS_CPP = /^[ \t]*#[ \t]*(if|ifdef|ifndef|elif|else|endif|define|undef|include|line|error|pragma|\d)/m;

/** A C preprocessor directive other than a line marker: in fypp's output, one that fypp passed on for cpp. */
export const CPP_DIRECTIVE = /^[ \t]*#[ \t]*(if|ifdef|ifndef|elif|else|endif|define|undef|include|error|pragma)\b/m;

/** The number of lines of a text (a final newline ends the last line). */
export const lineCount = (text) => text.split('\n').length - (text.endsWith('\n') ? 1 : 0);

/** A line marker, `# 12 "file"` with cpp's flags after it, or `#line 12 "file"`: the file's name and the flags. */
const MARKER = /^[ \t]*#[ \t]*(?:line[ \t]+)?\d+[ \t]+"([^"]*)"([ \t\d]*)\r?$/gm;

/**
 * The files a command's output came from besides `file`, as its line markers name them (relative to the root), in
 * the order they first appear: the files it included. System headers (cpp's flag 3) and names that are no file
 * (`<built-in>`) are left out.
 * @param {string} text the command's output
 * @param {string} file the file it ran on (absolute)
 * @param {string} root
 * @returns {string[]} absolute paths
 */
export function includedFiles(text, file, root) {
  const found = new Set();
  for (const m of text.matchAll(MARKER)) {
    if (/(^|\s)3(\s|$)/.test(m[2])) continue;
    const abs = path.resolve(root, m[1]);
    if (abs !== file) found.add(abs);
  }
  return [...found].filter((abs) => {
    try {
      return fs.statSync(abs).isFile();
    } catch {
      return false;
    }
  });
}

/** A command's argument list: an array as it is, a string split at blanks; empty arguments are dropped. */
export function commandArgs(command) {
  if (command === undefined || command === null) return [];
  if (Array.isArray(command)) return command.map(String).filter((a) => a !== '');
  return String(command).trim().split(/\s+/).filter(Boolean);
}

/**
 * Whether a command's arguments define _OPENMP, read in order as cpp reads them: the last of `-D_OPENMP` (`-D _OPENMP`,
 * `-D_OPENMP=…`) and `-U_OPENMP` (`-U _OPENMP`) decides; without either, the last OpenMP flag, which defines it as
 * compilers do: `-fopenmp` (GCC, Clang, Intel), `-qopenmp`, `-fiopenmp` (Intel), `-mp` (NVIDIA), and not after
 * `-fno-openmp`, `-qno-openmp` or `-nomp`. GCC's cpp gives the same: `-U_OPENMP -fopenmp` leaves it undefined.
 */
export function definesOpenMP(argv) {
  let macro = null;
  let flag = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const m = /^-([DU])(.*)$/.exec(a);
    if (m) {
      const name = m[2] === '' ? argv[++i] ?? '' : m[2];
      if (/^_OPENMP(=.*)?$/.test(name) && (m[1] === 'D' || name === '_OPENMP')) macro = m[1] === 'D';
    } else if (/^-(fopenmp|qopenmp|fiopenmp|mp)(=.*)?$/.test(a)) flag = true;
    else if (/^-(fno-openmp|qno-openmp|fno-iopenmp|nomp)$/.test(a)) flag = false;
  }
  return macro ?? flag;
}

/** Whether a command's output has a line marker for the file it ran on (an empty output needs none). */
export function marksFile(text, file, root) {
  if (!text.trim()) return true;
  for (const m of text.matchAll(MARKER)) if (path.resolve(root, m[1]) === file) return true;
  return false;
}

/** fypp's arguments with `--line-numbering` added unless they have it (or `-n`), so that its output has markers. */
export function fyppArgs(argv) {
  return argv.some((a) => a === '--line-numbering' || a === '-n') ? argv : [...argv, '--line-numbering'];
}

/**
 * The preprocessor commands the options set, null when they set none (an empty command sets none):
 * - `fypp` (fypp.command, with `--line-numbering`): on the fypp sources, the files with fypp.extensions (default
 *   `fypp`) and the others in fypp's syntax; the model names them `'fypp'`;
 * - `cpp` (cpp.command): on the other files with preprocessor directives; the model names them `'command'`. `omp`
 *   when its arguments define _OPENMP (definesOpenMP): OpenMP's `!$` lines are then code in every file of the run,
 *   those it does not run on too.
 * @param {{ fypp?: { command?: string[] | string, extensions?: string[] }, cpp?: { command?: string[] | string } }}
 *   [options]
 */
export function preprocessors(options = {}) {
  const fyppArgv = commandArgs(options.fypp?.command);
  const cppArgv = commandArgs(options.cpp?.command);
  const fypp = fyppArgv.length ? {
    kind: 'fypp', setting: 'fypp.command', argv: fyppArgs(fyppArgv),
    extensions: new Set((options.fypp.extensions ?? ['fypp']).map((e) => String(e).replace(/^\./, ''))),
  } : null;
  const cpp = cppArgv.length
    ? { kind: 'command', setting: 'cpp.command', argv: cppArgv, omp: definesOpenMP(cppArgv) } : null;
  return fypp || cpp ? { fypp, cpp } : null;
}

/** Whether a file is a fypp source: a `.fypp` file, one with an extension of fypp's, or one in fypp's syntax. */
export function isFypp(file, text, extensions) {
  return /\.fypp$/i.test(file) || IS_FYPP.test(text) || !!extensions?.has(path.extname(file).slice(1));
}

/**
 * The command that runs on a file, or null: fypp on a fypp source, else cpp.command on a file with directives. A fypp
 * source never goes to cpp.command: without fypp.command, it is skipped as before.
 * @param {string} file
 * @param {string} text
 * @param {NonNullable<ReturnType<typeof preprocessors>>} hooks
 */
export function preprocessorFor(file, text, hooks) {
  if (isFypp(file, text, hooks.fypp?.extensions)) return hooks.fypp;
  return hooks.cpp && HAS_CPP.test(text) ? hooks.cpp : null;
}

/** How many commands run at a time: as many as Node may use CPUs. */
export const parallelism = () => Math.max(1, typeof os.availableParallelism === 'function' ? os.availableParallelism()
  : os.cpus().length);

/**
 * Runs the preprocessor commands the options set on the files that need them, at most `limit` at a time, each from the
 * root with the file appended, relative to the root. Resolves to a Map from each such file (absolute) to what
 * extractFiles reads in its place:
 * - `{ preprocessor, text, lines, includes, omp?, diagnostic? }`: the command's output, the number of lines of the
 *   file itself, and the files the output's line markers name besides it (includedFiles); `omp` when the command
 *   defines _OPENMP; the diagnostic `preprocessor-markers`, a warning, when the output has no line marker for the
 *   file, whose lines are then counted in the output;
 * - `{ preprocessor, skipped, diagnostic? }`: the command exited with a status other than 0 (`skipped` is
 *   `fypp-failed` or `cpp-failed`, and the diagnostic a warning with the first line of its standard error), or could
 *   not be started (`preprocessor-missing`, an error on the first such file only: the command is not tried again).
 * The diagnostics have no `file`: extractFiles gives them theirs.
 * @param {string[]} files absolute paths
 * @param {{ root?: string, fypp?: object, cpp?: object }} [options] extract()'s options
 * @param {{ limit?: number }} [run]
 * @returns {Promise<Map<string, object>>}
 */
export async function runPreprocessors(files, options = {}, { limit = parallelism() } = {}) {
  const outputs = new Map();
  const hooks = preprocessors(options);
  if (!hooks) return outputs;
  const root = path.resolve(options.root ?? '.');
  const jobs = [];
  for (const file of files) {
    let text;
    try {
      text = readText(file);
    } catch {
      continue; // read again, and failing as before, when it is parsed
    }
    const hook = preprocessorFor(file, text, hooks);
    if (hook) jobs.push({ file, hook, lines: lineCount(text), result: null });
  }
  // a command that cannot be started is not tried again
  const missing = new Map();
  await pool(jobs, limit, async (job) => {
    if (missing.has(job.hook)) return;
    const r = await runCommand(job.hook.argv, argumentFor(root, job.file), root);
    if (r.error) {
      if (!missing.has(job.hook)) missing.set(job.hook, r.error);
    } else job.result = r;
  });
  const told = new Set();
  for (const { file, hook, lines, result } of jobs) {
    const preprocessor = hook.kind;
    if (result?.status === 0) {
      const text = decodeText(result.stdout);
      const entry = { preprocessor, text, lines, includes: includedFiles(text, file, root) };
      if (hook.omp) entry.omp = true;
      if (!marksFile(text, file, root)) {
        const name = path.basename(hook.argv[0]);
        entry.diagnostic = { code: 'preprocessor-markers', severity: 'warning', line: 0,
          message: `${name} wrote no line marker for this file: its lines are counted in the output, not in the file` };
      }
      outputs.set(file, entry);
    } else if (result) {
      const said = result.stderr.split('\n').map((s) => s.trim()).find(Boolean) ?? '';
      const first = said.length > 300 ? `${said.slice(0, 299)}…` : said;
      // fypp and gcc begin a message with FILE:LINE:; the line counts when the file is this one
      const at = /^(.+?):(\d+)(?:-\d+)?(?::\d+)?:/.exec(first);
      const line = at && path.resolve(root, at[1]) === file ? Number(at[2]) : 0;
      const name = path.basename(hook.argv[0]);
      const how = result.status === null ? `was stopped by ${result.signal}` : `exited with status ${result.status}`;
      const tail = first ? `: ${first}` : '';
      const diagnostic = preprocessor === 'fypp'
        ? { code: 'fypp-failed', message: `${name} ${how}${tail}`, severity: 'warning', line }
        : { code: 'cpp-failed', message: `${name} ${how}${tail}`, severity: 'warning', line };
      outputs.set(file, { preprocessor, skipped: diagnostic.code, diagnostic });
    } else {
      // never started: the command could not be, on this file or on one before
      const entry = { preprocessor, skipped: 'preprocessor-missing' };
      if (!told.has(hook)) {
        told.add(hook);
        const error = missing.get(hook);
        const why = WHY[error?.code] ?? error?.message ?? 'unknown error';
        const name = path.basename(hook.argv[0]);
        entry.diagnostic = { code: 'preprocessor-missing', message: `cannot start ${name} (${hook.setting}): ${why}`,
          severity: 'error', line: 0 };
      }
      outputs.set(file, entry);
    }
  }
  return outputs;
}

/** Why a command cannot be started, by the system's error code. */
const WHY = { ENOENT: 'not found', ENOTDIR: 'not found', EACCES: 'permission denied', EPERM: 'not permitted',
  ENOEXEC: 'not an executable file', EISDIR: 'a folder, not a program' };

/** The file as a command's argument: relative to the root, where the command runs, and never read as an option. */
function argumentFor(root, file) {
  const rel = toPosix(path.relative(root, file));
  if (!rel || path.isAbsolute(rel)) return file;
  return rel.startsWith('-') ? `./${rel}` : rel;
}

/**
 * Runs a command with one more argument, from `cwd`: `{ status, signal, stdout, stderr }` (standard output as bytes,
 * the start of standard error as text), or `{ error }` when it cannot be started.
 * @param {string[]} argv
 * @param {string} arg
 * @param {string} cwd
 * @returns {Promise<{ status: number | null, signal: string | null, stdout: Buffer, stderr: string }
 *   | { error: Error & { code?: string } }>}
 */
export function runCommand(argv, arg, cwd) {
  return new Promise((resolve) => {
    let child;
    try {
      child = spawn(argv[0], [...argv.slice(1), arg], { cwd, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    } catch (error) {
      resolve({ error });
      return;
    }
    const out = [];
    let err = '';
    child.stdout.on('data', (b) => out.push(b));
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (s) => {
      if (err.length < 8192) err += s;
    });
    // a command that never started has no process ID: its 'error' says why, and its 'close' is not an exit
    child.on('error', (error) => {
      if (child.pid === undefined) resolve({ error });
    });
    child.on('close', (status, signal) => {
      if (child.pid !== undefined) resolve({ status, signal, stdout: Buffer.concat(out), stderr: err });
    });
  });
}

/** Runs `worker` on each item, in order, at most `limit` at a time. */
export async function pool(items, limit, worker) {
  let next = 0;
  const lane = async () => {
    while (next < items.length) {
      const i = next++;
      await worker(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, lane));
}
