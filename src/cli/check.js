// check (SPEC §2.5): whether the generated files are what the sources give and, with --render, whether each page
// renders. It builds every file generate would write, with the same options and configuration, in memory
// (buildOutputs), and compares them with the disk (src/check/drift.js), unless output.mode is prebuild, whose pages are
// not committed. --render compiles, evaluates and renders each generated page as a site's build does
// (src/check/render.js): the pages on disk, or in prebuild mode those built in memory.

import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { buildOutputs } from '../emit/generate.js';
import { drift } from '../check/drift.js';
import { RenderSetupError, failureText, holdsMaths, loadRenderer, siteFolder } from '../check/render.js';
import { CONFIG, OUTPUT, READING, and } from './args.js';
import { resolveOptions } from './config.js';
import {
  count, diagnosticLine, failed, printDiagnostics, printWarnings, processIO, say, setupErrors, shown, tally,
} from './report.js';

/** The most files, or pages, a list on standard error names; the rest are counted. */
export const LIMIT = 20;

/** Where --render imports from, for a message: the site's package.json, or the output folder where there is none. */
const whence = (site, out, cwd) => (site ? shown(path.join(site, 'package.json'), cwd) : shown(out, cwd));

/** A list's lines, at most LIMIT of them, then how many more there are. */
function listLines(io, lines) {
  for (const line of lines.slice(0, LIMIT)) io.stderr.write(`  ${line}\n`);
  if (lines.length > LIMIT) io.stderr.write(`  … and ${lines.length - LIMIT} more\n`);
}

/** Why --render cannot run, as the command line says it: the packages it needs, and where they were looked for. */
function setupMessage(e, site, out, cwd) {
  if (!e.missing.length) return `--render: ${e.message}`;
  const them = e.missing.length === 1 ? 'it' : 'them';
  const where = whence(site, out, cwd);
  return site
    ? `--render needs ${and(e.missing)}, which cannot be found from ${where}, the nearest package.json above the `
      + `output folder: install ${them} in its folder, the site's`
    : `--render needs ${and(e.missing)}, which cannot be found from the output folder ${where}, as no folder above it `
      + `has a package.json: install ${them} in the site's folder`;
}

const check = {
  name: 'check',
  summary: 'check that the generated files are what the sources give, and with --render that each page renders',
  usage: 'check [paths…]',
  paths: true,
  options: [
    {
      flag: '--render', summary: "also compile and render each generated page, as the site's build does, with "
        + "@mdx-js/mdx, React and remark-gfm from the site's folder",
    },
    // generate's options, which give the files check builds; the output folder is the one it compares them with
    ...OUTPUT.map((s) => (s.key === 'output.dir'
      ? { ...s, summary: 'the content folder generate writes, which check compares (default content/docs/api)' } : s)),
    ...READING,
    ...CONFIG,
  ],
  notes: [
    'check builds the files generate would write, with the same options and configuration, and compares them with '
      + 'the disk: a file whose text differs (changed), one that is not there (missing) and one that the output '
      + "folder's manifest lists and generate would delete (stale) are drift, exit 1, and the first 20 are named. In "
      + "prebuild mode (output.mode: 'prebuild') the pages are not committed, and nothing is compared.",
    '--render compiles each generated page with @mdx-js/mdx, remark-gfm and, where the site has it, remark-math, and '
      + 'renders it with react-dom/server, with fortranComponents and stand-ins for Callout, Cards, Card and Mermaid: '
      + 'the pages on disk, or in prebuild mode those built in memory. The packages are imported from the site\'s '
      + 'folder, the nearest one with a package.json above the output folder, and @mdx-js/mdx and remark-gfm also '
      + 'from its fumadocs-mdx and fumadocs-core, which depend on them; without @mdx-js/mdx, react, react-dom or '
      + 'remark-gfm there, check exits 2. A page that fails is named with the first line of its error, exit 1.',
  ],
  /**
   * Exit 0: no drift, and with --render every page renders; 1: drift, a page that fails to render, and with --strict
   * a warning; 2: a usage or setup error, or --render without @mdx-js/mdx, React or remark-gfm in the site's folder.
   * @param {Record<string, unknown> & { _: string[], render?: boolean }} flags
   * @param {{ cwd: string, stdout: { write(s: string): unknown }, stderr: { write(s: string): unknown } }} [io]
   */
  async run(flags, io = processIO()) {
    const config = await resolveOptions(check, flags, io);
    printWarnings(io, config);
    const options = config.generate;
    const root = path.resolve(options.root ?? '.');
    const out = path.resolve(root, options.out);
    const at = (rel) => path.resolve(root, rel);

    // what renders the pages, from the site's folder: before the build, so that a package missing stops at once
    let renderer = null;
    const site = flags.render ? siteFolder(out) : null;
    const tLoad = performance.now();
    if (flags.render) {
      try {
        renderer = await loadRenderer(site ?? out);
      } catch (e) {
        if (!(e instanceof RenderSetupError)) throw e;
        say(io, setupMessage(e, site, out, io.cwd));
        return 2;
      }
    }
    const loadMs = performance.now() - tLoad;

    const t0 = performance.now();
    const built = await buildOutputs(options);
    const setup = setupErrors(built.diagnostics);
    if (setup.length) {
      for (const d of setup) io.stderr.write(`${diagnosticLine(d)}\n`);
      return 2;
    }
    const prebuild = config.mode === 'prebuild';
    const found = prebuild ? null : drift(built.files, { root });
    const n = built.diagnostics.length;
    const tail = `from ${count(built.ir.files.length, 'source')} in ${(performance.now() - t0).toFixed(0)} ms`
      + tally(n, config.warnings);
    const files = count(built.files.size, 'file');
    let drifted = 0;
    if (found) {
      io.stdout.write(`${files} checked (${found.changed.length} changed, ${found.missing.length} missing, `
        + `${found.stale.length} stale) ${tail}\n`);
      const lines = [...found.changed.map((f) => `changed ${shown(at(f), io.cwd)}`),
        ...found.missing.map((f) => `missing ${shown(at(f), io.cwd)}`),
        ...found.stale.map((f) => `stale   ${shown(at(f), io.cwd)}`)];
      drifted = lines.length;
      if (drifted) {
        say(io, `${count(drifted, 'file')} ${drifted === 1 ? 'differs' : 'differ'} from what generate would write with `
          + 'these options; run it, and commit what it writes:');
        listLines(io, lines);
      }
    } else io.stdout.write(`${files} built (prebuild mode: not compared with the disk) ${tail}\n`);
    printDiagnostics(io, built.diagnostics);

    let broken = 0;
    if (renderer) {
      const t1 = performance.now();
      // the pages the site builds: those on disk (a missing one is drift already); in prebuild mode, those built in
      // memory
      const gone = new Set(found?.missing ?? []);
      const pages = [];
      for (const [rel, text] of built.files) {
        if (!rel.endsWith('.mdx') || gone.has(rel)) continue;
        if (prebuild) pages.push({ path: at(rel), mdx: text });
        else {
          try {
            pages.push({ path: at(rel), mdx: fs.readFileSync(at(rel), 'utf8') });
          } catch {
            // something that is no file stands there: drift already
          }
        }
      }
      // maths without remark-math: compiled as a site without it compiles it, and said once
      const maths = renderer.math ? new Set() : new Set(pages.filter((p) => holdsMaths(p.mdx)).map((p) => p.path));
      if (maths.size) {
        say(io, `note: remark-math cannot be found from ${whence(site, out, io.cwd)}: the maths of `
          + `${count(maths.size, 'page')} is compiled without it`);
      }
      const failures = [];
      for (const page of pages) {
        try {
          await renderer.render(page);
        } catch (e) {
          const hint = maths.has(page.path) ? ' (maths without remark-math)' : '';
          failures.push(`${shown(page.path, io.cwd)}${failureText(e)}${hint}`);
        }
      }
      broken = failures.length;
      const ms = (loadMs + performance.now() - t1).toFixed(0);
      io.stdout.write(`${count(pages.length - broken, 'page')} rendered${broken ? `, ${broken} failed,` : ''} in `
        + `${ms} ms\n`);
      if (broken) {
        say(io, `${count(broken, 'page')} ${broken === 1 ? 'fails' : 'fail'} to render:`);
        listLines(io, failures);
      }
    }
    return drifted || broken || failed(built.diagnostics, { strict: config.strict, warnings: config.warnings }) ? 1 : 0;
  },
};

export default check;
