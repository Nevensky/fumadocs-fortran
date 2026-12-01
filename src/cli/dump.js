// dump: reads Fortran sources and prints their model as JSON, or a table of counts per file (--summary).

import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { extract } from '../extract.js';
import { sourceDiagnostics, OutputError } from '../emit/generate.js';
import { READING, CONFIG } from './args.js';
import { resolveOptions } from './config.js';
import { count, diagnosticLine, failed, printWarnings, processIO, setupErrors } from './report.js';

const dump = {
  name: 'dump',
  summary: 'parse Fortran sources and print the intermediate model (JSON)',
  usage: 'dump [paths…]',
  paths: true,
  options: [
    { flag: '--summary', summary: 'print counts per file instead of JSON' },
    // not output.dir: dump writes one file
    { flag: '--out', alias: '-o', value: 'FILE', summary: 'write the JSON to FILE' },
    ...READING,
    ...CONFIG,
  ],
  /**
   * Exit 0: the model printed; 1: an error diagnostic, and with --strict a warning; 2: a setup error.
   * @param {Record<string, unknown> & { _: string[] }} flags
   * @param {{ cwd: string, stdout: { write(s: string): unknown }, stderr: { write(s: string): unknown } }} [io]
   */
  async run(flags, io = processIO()) {
    const t0 = performance.now();
    const config = await resolveOptions(dump, flags, io);
    printWarnings(io, config);
    const ir = await extract(config.generate);
    // the paths given that are missing or hold no Fortran file: not the model's, so on standard error
    const paths = sourceDiagnostics(ir, config.generate);
    const diagnostics = [...paths, ...ir.diagnostics];
    const setup = setupErrors(diagnostics);
    if (setup.length) {
      for (const d of setup) io.stderr.write(`${diagnosticLine(d)}\n`);
      return 2;
    }
    for (const d of paths) io.stderr.write(`${diagnosticLine(d)}\n`);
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
    rows.push([f.path, f.skipped ? `skipped (${f.skipped})` : f.form + (f.cpp ? '+cpp' : ''), f.lines ?? '', c.units,
      c.procs, c.args, c.types, c.ifaces]);
  }
  const width = rows[0].map((_, i) => Math.max(...rows.map((r) => String(r[i]).length)));
  const fmt = (r) => r.map((x, i) => (i === 0 ? String(x).padEnd(width[i]) : String(x).padStart(width[i]))).join('  ');
  const entities = Object.keys(ir.entities).length;
  const total = [count(ir.files.length, 'file'), count(lines, 'line'), count(entities, 'entity', 'entities'),
    count(ir.diagnostics.length, 'diagnostic'), `${ms.toFixed(0)} ms`];
  return `${rows.map(fmt).join('\n')}\n\n${total.join(', ')}\n`;
}
