// What a command prints about its run, and the exit code that follows: the counts, the diagnostics and the
// configuration's warnings. Every command writes through `io` ({ cwd, stdout, stderr }), the process's by default.

import path from 'node:path';
import { SETUP_ERRORS } from './config.js';

/** The process's working folder and streams. */
export const processIO = () => ({ cwd: process.cwd(), stdout: process.stdout, stderr: process.stderr });

/** `1 file`, `2 files`: a count and its noun. */
export const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * The end of a count line: the diagnostics, and the configuration's warnings printed before it (printWarnings), as
 * `; 2 diagnostics and 1 configuration warning`; empty when there are none.
 * @param {number} diagnostics
 * @param {string[]} [warnings]
 */
export function tally(diagnostics, warnings = []) {
  const parts = [diagnostics ? count(diagnostics, 'diagnostic') : null,
    warnings.length ? count(warnings.length, 'configuration warning') : null].filter(Boolean);
  return parts.length ? `; ${parts.join(' and ')}` : '';
}

/** A message on standard error, after `fumadocs-fortran: `. */
export function say(io, message) {
  io.stderr.write(`fumadocs-fortran: ${message}\n`);
}

/**
 * A diagnostic as a line: `FILE:LINE: SEVERITY: MESSAGE [CODE]`, or `FILE: SEVERITY: MESSAGE [CODE]` for one of a whole
 * path (line 0, as `no-sources`).
 */
export const diagnosticLine = (d) => `${d.file}${d.line ? `:${d.line}` : ''}: ${d.severity}: ${d.message} [${d.code}]`;

/** The first `limit` diagnostics, a line each, on standard error. */
export function printDiagnostics(io, diagnostics, limit = 20) {
  for (const d of diagnostics.slice(0, limit)) io.stderr.write(`${diagnosticLine(d)}\n`);
}

/** The configuration's warnings (where the reference may differ from FORD's, values left out), on standard error. */
export function printWarnings(io, config) {
  for (const w of config.warnings ?? []) say(io, `warning: ${w}`);
}

/** The diagnostics that are setup errors: a command stops with exit 2 on any of them, before it writes anything. */
export const setupErrors = (diagnostics) => diagnostics.filter((d) => SETUP_ERRORS.has(d.code));

/**
 * Whether a run fails, exit 1: `errors` (dump) fails on an error diagnostic; `strict` on a warning or an error
 * diagnostic, or a warning of the configuration. An info diagnostic never fails a run.
 * @param {Array<{ severity: string }>} diagnostics
 * @param {{ strict?: boolean, errors?: boolean, warnings?: string[] }} [how]
 */
export function failed(diagnostics, { strict = false, errors = false, warnings = [] } = {}) {
  if (errors && diagnostics.some((d) => d.severity === 'error')) return true;
  return strict && (warnings.length > 0 || diagnostics.some((d) => d.severity === 'error' || d.severity === 'warning'));
}

/** A path for a message: relative to the working folder when it is under it. */
export function shown(file, cwd) {
  const rel = path.relative(cwd, file);
  return rel && !rel.startsWith('..') && !path.isAbsolute(rel) ? rel : file;
}
