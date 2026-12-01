// generate: writes the API reference as MDX pages into a fumadocs content folder. buildOutputs builds every file in
// memory; nothing is written when a setup error stops the run; the writer then writes the files that changed and
// deletes the stale ones its manifest lists. With --watch, it then runs again whenever what it reads changes
// (src/watch.js), printing a line a run, until SIGINT or SIGTERM stops it (exit 0).

import { performance } from 'node:perf_hooks';
import { buildOutputs, writeOutputs } from '../emit/generate.js';
import { POLL_MS, watch } from '../watch.js';
import { OUTPUT, READING, CONFIG } from './args.js';
import { isSetupError, resolveOptions } from './config.js';
import {
  count, diagnosticLine, failed, printDiagnostics, printWarnings, processIO, say, setupErrors, shown,
} from './report.js';

/**
 * The environment variable that makes --watch poll even where fs.watch would watch: `poll`, for a folder whose changes
 * fs.watch does not see (a network drive, or a folder a container or virtual machine mounts from its host).
 */
const WATCH_ENV = 'FUMADOCS_FORTRAN_WATCH';

const generate = {
  name: 'generate',
  summary: 'write the API reference as MDX pages into a fumadocs content folder',
  usage: 'generate [paths…]',
  paths: true,
  options: [
    ...OUTPUT,
    {
      flag: '--clean', summary: 'first delete what an earlier run wrote: the files the output folder\'s manifest lists, '
        + 'and every .mdx file under the folder whose banner says fumadocs-fortran generated it (for a folder whose '
        + 'manifest was lost)',
    },
    {
      flag: '--watch', summary: 'then go on watching the sources, the include folders, the config, FORD and fpm.toml '
        + 'files and pages.dir, and write the reference again whenever one changes, until Ctrl+C',
    },
    ...READING,
    ...CONFIG,
  ],
  notes: ["FORD's {!file!} includes in doc comments are read relative to docs.includeRoot (FORD's md_base_dir; default: "
    + "the root), and only from under the root. The root is --root, else the config file's root, else the current "
    + 'folder.',
  '--watch writes again once nothing has changed for 50 ms, and reloads the configuration first when the config, FORD '
    + 'or fpm.toml file changed; each run after the first prints one line (updated 2 files in 180 ms), and the '
    + `diagnostics that are new. It uses fs.watch on macOS, Windows and Linux from Node 24; elsewhere, or with ${WATCH_ENV}`
    + '=poll (for a network drive, or a folder mounted into a container), it reads the files\' times every 500 ms and '
    + 'searches the folders again every 2 s.'],
  /**
   * Exit 0: the files written, the diagnostics printed (with --watch: stopped by SIGINT or SIGTERM); 1: with --strict,
   * a warning or an error diagnostic (not with --watch); 2: a setup error (with --watch: before the first run wrote).
   * @param {Record<string, unknown> & { _: string[] }} flags
   * @param {{ cwd: string, stdout: { write(s: string): unknown }, stderr: { write(s: string): unknown } }} [io]
   */
  async run(flags, io = processIO()) {
    const t0 = performance.now();
    const config = await resolveOptions(generate, flags, io);
    printWarnings(io, config);
    if (flags.watch) return watching(config, flags, io, t0);
    const r = await once(config, io, { clean: flags.clean === true, t0 });
    if (!r.ok) return 2;
    return failed(r.built.diagnostics, { strict: config.strict, warnings: config.warnings }) ? 1 : 0;
  },
};

/**
 * The diagnostics on standard error: the first 20, and every page-over-budget note after them, which come last and
 * name the pages that stay over the page budget.
 */
function printAll(io, diagnostics) {
  printDiagnostics(io, diagnostics);
  for (const d of diagnostics.slice(20)) if (d.code === 'page-over-budget') io.stderr.write(`${diagnosticLine(d)}\n`);
}

/**
 * One run: the files built, and written unless a setup error stops it (`ok` false: the setup errors printed, nothing
 * written). A first run prints its counts (`N files (C changed, R removed) from S sources in T ms`), the lines
 * buildOutputs logs (`split 2 pages into 7 parts`) and the diagnostics; a later run of --watch prints one line,
 * `updated 2 files in 180 ms`, then the log lines and diagnostics that the run before (`before`) did not have.
 * @returns {Promise<{ ok: boolean, built: Awaited<ReturnType<typeof buildOutputs>> }>}
 */
async function once(config, io, { clean = false, t0 = performance.now(), before = null, reloaded = false } = {}) {
  const options = clean ? { ...config.generate, clean: true } : config.generate;
  const built = await buildOutputs(options);
  const setup = setupErrors(built.diagnostics);
  if (setup.length) {
    for (const d of setup) io.stderr.write(`${diagnosticLine(d)}\n`);
    return { ok: false, built };
  }
  const w = writeOutputs(built.files, { root: options.root, clean: options.clean });
  const n = built.diagnostics.length;
  const ms = (performance.now() - t0).toFixed(0);
  const tail = n ? `; ${count(n, 'diagnostic')}` : '';
  const log = built.log ?? [];
  if (!before) {
    io.stdout.write(`${count(w.written.length, 'file')} (${w.changed.length} changed, ${w.removed.length} removed) from `
      + `${count(built.ir.files.length, 'source')} in ${ms} ms${tail}\n`);
    for (const line of log) io.stdout.write(`${line}\n`);
    printAll(io, built.diagnostics);
  } else {
    io.stdout.write(`${reloaded ? 'configuration reloaded; ' : ''}updated ${count(w.changed.length, 'file')}`
      + `${w.removed.length ? ` and removed ${w.removed.length}` : ''} in ${ms} ms${tail}\n`);
    for (const line of log) if (!before.log.includes(line)) io.stdout.write(`${line}\n`);
    printAll(io, built.diagnostics.filter((d) => !before.diagnostics.has(diagnosticLine(d))));
  }
  return { ok: true, built };
}

/** An error of a reload or a later run, as main() would print it: an output path relative to the working folder. */
const problem = (e, cwd) => (e?.code === 'output-unwritable' && e.path ? `cannot write ${shown(e.path, cwd)}: ${e.reason}`
  : isSetupError(e) ? e.message : String(e?.stack ?? e));

/**
 * generate --watch: the first run as generate's, then a run whenever what it reads changes, until SIGINT or SIGTERM
 * (a second one stops the process at once). Exit 0 when a signal stopped it; 2 when a setup error stopped the first run.
 */
async function watching(config, flags, io, t0) {
  const controller = new AbortController();
  const stop = () => controller.abort();
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  // what the last run that wrote said: its log lines and diagnostics, which a later run prints only when new
  let before = null;
  const warned = new Set(config.warnings ?? []);
  try {
    const watched = await watch({
      config,
      cwd: io.cwd,
      poll: /^poll$/i.test(process.env[WATCH_ENV] ?? ''),
      signal: controller.signal,
      async load() {
        const c = await resolveOptions(generate, flags, io);
        const fresh = (c.warnings ?? []).filter((w) => !warned.has(w));
        for (const w of fresh) warned.add(w);
        printWarnings(io, { warnings: fresh });
        return c;
      },
      async run(c, { first, reloaded }) {
        const r = await once(c, io, first ? { clean: flags.clean === true, t0 } : { before, reloaded });
        if (r.ok) before = { log: r.built.log ?? [], diagnostics: new Set(r.built.diagnostics.map(diagnosticLine)) };
        return { ok: r.ok, ir: r.built.ir };
      },
      onReady: ({ polling }) => io.stdout.write(`watching for changes${polling ? `, polling every ${POLL_MS} ms` : ''} `
        + '(Ctrl+C to stop)\n'),
      onNote: (message) => say(io, message),
      onError: (e) => say(io, problem(e, io.cwd)),
    });
    return watched ? 0 : 2;
  } finally {
    process.off('SIGINT', stop);
    process.off('SIGTERM', stop);
  }
}

export default generate;
