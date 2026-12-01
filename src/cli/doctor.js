// doctor: reads the sources as generate does, with the doc comments' record (extract's explain, SPEC §2.13), builds the
// pages in memory, writing nothing, and reports how much of what the pages show is documented and what was not used
// (SPEC §2.12; the figures are explained in src/check/doctor.js).

import { buildOutputs } from '../emit/generate.js';
import { doctorReport, doctorText } from '../check/doctor.js';
import { READING, CONFIG } from './args.js';
import { resolveOptions } from './config.js';
import { diagnosticLine, failed, printWarnings, processIO, setupErrors } from './report.js';

const doctor = {
  name: 'doctor',
  summary: 'report how much of the code is documented, and the doc comments, links and files not used',
  usage: 'doctor [paths…]',
  paths: true,
  options: [
    { flag: '--json', summary: 'print the report as JSON, with every list in full' },
    ...READING,
    ...CONFIG,
  ],
  notes: ['The report: the doc coverage of the entities and arguments the pages show (output.display), by kind and by '
    + 'file; the undocumented entities and arguments; the doc comments that document nothing, by reason; the links '
    + 'that do not resolve; the files skipped; the includes not found; the external projects that cannot be reached; '
    + 'the other diagnostics. No page is written. dump --explain FILE:LINE says where one doc comment went, and why.'],
  /**
   * Exit 0: the report printed; 1: with --strict, a warning or an error diagnostic, or a warning of the configuration;
   * 2: a usage or setup error.
   * @param {Record<string, unknown> & { _: string[] }} flags
   * @param {{ cwd: string, stdout: { write(s: string): unknown }, stderr: { write(s: string): unknown } }} [io]
   */
  async run(flags, io = processIO()) {
    const config = await resolveOptions(doctor, flags, io);
    printWarnings(io, config);
    // the pages as generate builds them, for the links they resolve; no graphs and no split, which report nothing here
    const options = { ...config.generate, explain: true, graphs: false, split: false };
    const built = await buildOutputs(options);
    const setup = setupErrors(built.diagnostics);
    if (setup.length) {
      for (const d of setup) io.stderr.write(`${diagnosticLine(d)}\n`);
      return 2;
    }
    const report = doctorReport(built.ir, built.diagnostics, { display: options.display });
    io.stdout.write(flags.json ? `${JSON.stringify(report, null, 2)}\n` : doctorText(report));
    return failed(built.diagnostics, { strict: config.strict, warnings: config.warnings }) ? 1 : 0;
  },
};

export default doctor;
