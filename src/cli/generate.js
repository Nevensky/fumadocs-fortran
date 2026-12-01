// generate: writes the API reference as MDX pages into a fumadocs content folder. buildOutputs builds every file in
// memory; nothing is written when a setup error stops the run; the writer then writes the files that changed and
// deletes the stale ones its manifest lists.

import { performance } from 'node:perf_hooks';
import { buildOutputs, writeOutputs } from '../emit/generate.js';
import { OUTPUT, READING, CONFIG } from './args.js';
import { resolveOptions } from './config.js';
import { count, diagnosticLine, failed, printDiagnostics, printWarnings, processIO, setupErrors } from './report.js';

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
    ...READING,
    ...CONFIG,
  ],
  notes: ["FORD's {!file!} includes in doc comments are read relative to docs.includeRoot (FORD's md_base_dir; default: "
    + "the root), and only from under the root. The root is --root, else the config file's root, else the current "
    + 'folder.'],
  /**
   * Exit 0: the files written, the diagnostics printed; 1: with --strict, a warning or an error diagnostic; 2: a setup
   * error.
   * @param {Record<string, unknown> & { _: string[] }} flags
   * @param {{ cwd: string, stdout: { write(s: string): unknown }, stderr: { write(s: string): unknown } }} [io]
   */
  async run(flags, io = processIO()) {
    const t0 = performance.now();
    const config = await resolveOptions(generate, flags, io);
    printWarnings(io, config);
    const options = flags.clean ? { ...config.generate, clean: true } : config.generate;
    const built = await buildOutputs(options);
    const setup = setupErrors(built.diagnostics);
    if (setup.length) {
      for (const d of setup) io.stderr.write(`${diagnosticLine(d)}\n`);
      return 2;
    }
    const w = writeOutputs(built.files, { root: options.root, clean: options.clean });
    const n = built.diagnostics.length;
    const ms = (performance.now() - t0).toFixed(0);
    io.stdout.write(`${count(w.written.length, 'file')} (${w.changed.length} changed, ${w.removed.length} removed) from `
      + `${count(built.ir.files.length, 'source')} in ${ms} ms${n ? `; ${count(n, 'diagnostic')}` : ''}\n`);
    printDiagnostics(io, built.diagnostics);
    return failed(built.diagnostics, { strict: config.strict, warnings: config.warnings }) ? 1 : 0;
  },
};

export default generate;
