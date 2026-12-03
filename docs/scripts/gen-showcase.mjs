// Generates the Showcase: a reference for each showcase under content/docs/showcase, and the two files that list them,
// both from what the run generated: showcase/meta.json (the sidebar's order) and snippets/showcase/list.mdx (the list
// on the Showcase page, a line a showcase).
//
//   node docs/scripts/gen-showcase.mjs                   the live site's showcases
//   node docs/scripts/gen-showcase.mjs --weekly stdlib   modern and one large reference with Large references'
//   node docs/scripts/gen-showcase.mjs --weekly lapack   settings, for the weekly scale build (SPEC §3.3)
//
// The showcases:
// - modern: examples/modern, the project's own example, from docs/showcase.config.mjs through loadConfig, with a page
//   of its sources (showcase/sources.mdx). Committed: CI fails when the pages differ from what this writes.
// - lapack: Reference-LAPACK's gesv, syev and heev, and gemm groups, the three the live site keeps.
// - json-fortran: JSON-Fortran from its FORD project file, ford.md, as it is (SPEC §2.10): only the output folder, its
//   URL and the repository's commit are set.
// - --weekly stdlib: stdlib's whole reference, from its fypp sources through its own FORD project file, its pages
//   (page_dir) included, with --source link and --graphs units: the stdlib-ford corpus, stdlib's last commit with one.
//   At the scale of SPEC §1.9's estimate, measured on stdlib's fpm deployment: fypp with -DMAXRANK=4 (the FORD file
//   has 3), and only the FORD file's exclude_dir left out (its exclude leaves out the eight
//   src/stdlib_linalg_lapack*.fypp files, which the deployment has).
// - --weekly lapack: all of LAPACK's BLAS/SRC, SRC and INSTALL, with --source link, in place of the three groups.
// The corpora are those of scripts/fetch-corpus.sh, in .corpus (or FDF_CORPUS, as that script has it), whose pins give
// each showcase its repository and commit; the showcases generated from them are git-ignored (docs/.gitignore). A
// corpus counts as fetched when it was fetched at its pin's commit and has each of its pin's folders. A live showcase
// whose corpus is not fetched is skipped with one line; a weekly leg's corpus must be there. The pages an earlier run
// wrote for a showcase this run does not generate are removed, so that the site holds what the lists name and a build
// without the corpora passes check-links. Besides each showcase's files and diagnostics, it prints the configuration's
// warnings, the settings of a FORD project file that map to nothing, and what generate() logs (a split's parts).
//
// Runs without the site's node_modules (in scripts/dev.sh on a machine without Node).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { generate, loadConfig } from '../../src/index.js';
import { fordLayer, fordSettings, readFordFile } from '../../src/config/ford.js';

const root = fileURLToPath(new URL('../../', import.meta.url));
const SHOWCASE = 'docs/content/docs/showcase';
const LIST = 'docs/snippets/showcase/list.mdx';
const CORPUS = process.env.FDF_CORPUS ? path.resolve(process.env.FDF_CORPUS) : path.join(root, '.corpus');
// diagnostics printed for each showcase; the rest are counted
const SHOWN = 20;

// PLAN §12's LAPACK groups, which the live site keeps (SPEC §1.8): gesv with its mixed-precision drivers, syev and
// heev, and the reference BLAS's gemm
const LAPACK_GROUPS = [
  'SRC/sgesv.f', 'SRC/dgesv.f', 'SRC/cgesv.f', 'SRC/zgesv.f', 'SRC/dsgesv.f', 'SRC/zcgesv.f',
  'SRC/ssyev.f', 'SRC/dsyev.f', 'SRC/cheev.f', 'SRC/zheev.f',
  'BLAS/SRC/sgemm.f', 'BLAS/SRC/dgemm.f', 'BLAS/SRC/cgemm.f', 'BLAS/SRC/zgemm.f',
];
// stdlib's FORD project file, in the stdlib-ford corpus: stdlib's last commit that has one (SPEC §0.5: stdlib builds
// its docs with Sphinx since), with the sources, pages and example programs it names
const STDLIB_FORD = 'API-doc-FORD-file.md';
// the highest rank stdlib's fypp sources are expanded to, as in its fpm deployment (SPEC §1.9, §0.6)
const STDLIB_MAXRANK = 4;

/**
 * The showcases. `folder` is the content folder under showcase/, served at /docs/showcase/<folder>; `runs`, the runs
 * that generate it (live, or a weekly leg); `corpora`, what it is generated from, by their names in
 * scripts/fetch-corpus.sh; `options(c)`, what loadConfig is given for it (or a promise of it): a config file, or the
 * command line's layer (paths against the repository's top folder), from its corpora `c`; `line(c)`, its line on the
 * Showcase page;
 * `more`, the other content folders or pages it may write, listed after its folder in the sidebar when written;
 * `adjust(config, c)`, what it changes in the configuration loadConfig gives, before generate (a line to print, or
 * nothing); `after(r, config)`, what it writes once generated; `trim`, for a weekly leg, the route that trim-export
 * strips.
 */
const SHOWCASES = [
  {
    name: 'modern',
    folder: 'modern',
    runs: ['live', 'stdlib', 'lapack'],
    corpora: [],
    options: () => ({ config: 'docs/showcase.config.mjs' }),
    line: () => "[examples/modern](/docs/showcase/modern): the project's own example, written to use what the "
      + 'generator reads (FORD, Doxygen and LAPACK comments, OpenMP, OpenACC and MPI), beside '
      + '[its sources](/docs/showcase/sources).',
    more: ['sources'],
    after: sourcesPage,
  },
  {
    name: 'lapack',
    folder: 'lapack',
    runs: ['live'],
    corpora: ['lapack'],
    options: ({ lapack }) => ({
      cli: {
        root: lapack.dir,
        sources: { dirs: LAPACK_GROUPS.map((f) => path.join(lapack.dir, f)) },
        output: {
          dir: `${SHOWCASE}/lapack`,
          baseUrl: '/docs/showcase/lapack',
          title: 'Reference-LAPACK',
          description: `The reference generated for the gesv, syev and heev, and gemm groups of Reference-LAPACK `
            + `${lapack.version}: fixed form with Doxygen comments.`,
        },
        repo: { url: lapack.url, rev: lapack.commit },
      },
    }),
    line: ({ lapack }) => '[Reference-LAPACK](/docs/showcase/lapack): the gesv, syev and heev, and gemm groups of '
      + `LAPACK ${lapack.version} and its reference BLAS, ${LAPACK_GROUPS.length} files in fixed form with Doxygen `
      + "comments, under LAPACK's modified BSD licence.",
  },
  {
    name: 'json-fortran',
    folder: 'json-fortran',
    runs: ['live'],
    corpora: ['json-fortran'],
    // its FORD project file as it is: the title, summary, sources, comment marks, preprocessor, display and the
    // introduction are the file's. Only where the reference goes and the commit its source links name are set; the root
    // is the corpus folder, so that the pages and the source links name the project's own paths.
    options: ({ 'json-fortran': jf }) => ({
      cli: {
        root: jf.dir,
        ford: path.join(jf.dir, 'ford.md'),
        output: { dir: `${SHOWCASE}/json-fortran`, baseUrl: '/docs/showcase/json-fortran' },
        repo: { url: jf.url, rev: jf.commit },
      },
    }),
    line: ({ 'json-fortran': jf }) => `[JSON-Fortran](/docs/showcase/json-fortran): JSON-Fortran ${jf.version}, a JSON `
      + 'API in modern Fortran, in free form with FORD comments, generated from its FORD project file (`ford.md`) '
      + 'as it is, under its BSD-style licence.',
  },
  {
    name: 'stdlib',
    folder: 'stdlib',
    runs: ['stdlib'],
    corpora: ['stdlib-ford', 'fypp'],
    options: async (c) => {
      const stdlib = c['stdlib-ford'];
      const ford = path.join(stdlib.dir, STDLIB_FORD);
      if (!fs.existsSync(ford)) {
        throw new Error(`${shown(ford)} is missing (scripts/fetch-corpus.sh stdlib-ford fetches it)`);
      }
      // the FORD file's own fypp command, `preprocessor: fypp` with -D for each of its macros and -I for each of its
      // include folders, with fypp as scripts/fetch-corpus.sh fetches it, as no fypp is on the PATH
      const own = (await loadConfig({ cwd: root, cli: { root: stdlib.dir, ford } })).generate.fypp?.command ?? [];
      const at = own.findIndex((word) => /^fypp(\.py)?$/.test(path.basename(word)));
      if (at < 0) throw new Error(`${shown(ford)} names no fypp preprocessor`);
      return {
        cli: {
          root: stdlib.dir,
          // the FORD file's src_dir, exclude_dir and exclude (adjust leaves out the latter), macros, include folders,
          // page_dir and media_dir
          ford,
          fypp: { command: ['python3', path.join(c.fypp.dir, 'bin/fypp'), ...withMaxRank(own.slice(at + 1))] },
          output: {
            dir: `${SHOWCASE}/stdlib`,
            baseUrl: '/docs/showcase/stdlib',
            title: 'stdlib',
            description: 'The reference generated for the Fortran standard library, from its fypp sources.',
            source: 'link',
            graphs: 'units',
          },
          // where the FORD file's page_dir goes
          pages: { out: `${SHOWCASE}/stdlib-guide`, baseUrl: '/docs/showcase/stdlib-guide' },
          repo: { url: stdlib.url, rev: stdlib.commit },
        },
      };
    },
    // the FORD file's exclude_dir alone: a layer's exclusions add to those of the FORD file below it, so they are set
    // here, after loadConfig
    adjust: (config, c) => {
      const ford = path.join(c['stdlib-ford'].dir, STDLIB_FORD);
      config.generate.exclude = excludeDirsOf(ford, config.generate.root);
      return `fypp with -DMAXRANK=${STDLIB_MAXRANK}, and only the FORD file's exclude_dir left out `
        + `(${config.generate.exclude.join(', ') || 'none'}), as SPEC §1.9 measured stdlib`;
    },
    line: () => '[stdlib](/docs/showcase/stdlib): the whole of the Fortran standard library, from its fypp sources '
      + 'through its FORD project file, as the weekly scale build generates it.',
    more: ['stdlib-guide'],
    trim: '/docs/showcase/stdlib',
  },
  {
    name: 'lapack (all)',
    folder: 'lapack',
    runs: ['lapack'],
    corpora: ['lapack'],
    options: ({ lapack }) => ({
      cli: {
        root: lapack.dir,
        sources: { dirs: ['BLAS/SRC', 'SRC', 'INSTALL'].map((d) => path.join(lapack.dir, d)) },
        output: {
          dir: `${SHOWCASE}/lapack`,
          baseUrl: '/docs/showcase/lapack',
          title: 'Reference-LAPACK',
          description: `The reference generated for all of Reference-LAPACK ${lapack.version}: BLAS/SRC, SRC and `
            + 'INSTALL.',
          source: 'link',
        },
        repo: { url: lapack.url, rev: lapack.commit },
      },
    }),
    line: ({ lapack }) => `[Reference-LAPACK](/docs/showcase/lapack): all of LAPACK ${lapack.version} and its `
      + 'reference BLAS (BLAS/SRC, SRC and INSTALL), as the weekly scale build generates it.',
    trim: '/docs/showcase/lapack',
  },
];

/** fypp's arguments with MAXRANK set to STDLIB_MAXRANK: each -DMAXRANK=… (or -D MAXRANK=…) changed, else one added. */
function withMaxRank(args) {
  const want = `MAXRANK=${STDLIB_MAXRANK}`;
  let found = false;
  const out = args.map((word, i) => {
    if (/^-DMAXRANK(=|$)/.test(word)) {
      found = true;
      return `-D${want}`;
    }
    if (args[i - 1] === '-D' && /^MAXRANK(=|$)/.test(word)) {
      found = true;
      return want;
    }
    return word;
  });
  return found ? out : [...out, `-D${want}`];
}

/**
 * The globs of sources.exclude that a FORD project file's exclude_dir gives, as loadConfig makes them (relative to
 * `root`), without those of its exclude.
 */
function excludeDirsOf(file, root) {
  const { meta } = readFordFile(fs.readFileSync(file, 'utf8'));
  const { settings } = fordSettings({ meta }, path.basename(file));
  settings.delete('exclude');
  return fordLayer(settings, { dir: path.dirname(file), root, file }).layer.sources?.exclude ?? [];
}

const USAGE = 'usage: node docs/scripts/gen-showcase.mjs [--weekly stdlib|lapack]';
const LEGS = ['stdlib', 'lapack'];

/** The run the command line asks for: live, or a weekly leg. */
function runOf(args) {
  if (!args.length) return 'live';
  if (args.length === 1 && (args[0] === '-h' || args[0] === '--help')) {
    console.log(USAGE);
    process.exit(0);
  }
  const m = /^--weekly(?:=(.*))?$/.exec(args[0]);
  const leg = m ? (m[1] ?? args[1]) : undefined;
  const rest = m ? args.slice(m[1] === undefined ? 2 : 1) : args;
  if (LEGS.includes(leg) && !rest.length) return leg;
  const problem = rest.length ? `unknown arguments: ${rest.join(' ')}`
    : `--weekly takes ${LEGS.join(' or ')}${leg ? `, not ${leg}` : ''}`;
  console.error(`gen-showcase: ${problem}\n${USAGE}`);
  process.exit(2);
}

/** A path for a message: relative to the repository's top folder when it is under it. */
function shown(p) {
  const rel = path.relative(root, p);
  return rel && !rel.startsWith('..') && !path.isAbsolute(rel) ? rel : p;
}

/** The pins of scripts/fetch-corpus.sh (`name|repository|ref|commit|folders`), by name. */
function readPins() {
  const text = fs.readFileSync(path.join(root, 'scripts/fetch-corpus.sh'), 'utf8');
  const pins = new Map();
  for (const m of text.matchAll(/^([\w.-]+)\|(https:\/\/[^|\s]+)\|([^|]*)\|([0-9a-f]{40})\|([^|\n]*)$/gm)) {
    pins.set(m[1], { url: m[2], ref: m[3].trim(), commit: m[4], dirs: m[5].trim().split(/\s+/).filter(Boolean) });
  }
  return pins;
}

/**
 * A corpus fetched at its pin, with each of the pin's folders, as scripts/fetch-corpus.sh leaves it: its folder,
 * repository, commit and version (the pin's ref without a leading v); or, when it is not, why, as a string.
 */
function corpusOf(name, pins) {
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
    return `${shown(dir)} is not fetched${commit ? ` at its pin, ${pin.commit.slice(0, 12)}` : ''} `
      + `(scripts/fetch-corpus.sh ${name})`;
  }
  // a folder added to the pin since the corpus was fetched (the script fetches it again)
  const lacking = pin.dirs.filter((d) => !fs.existsSync(path.join(dir, d)));
  if (lacking.length) return `${shown(dir)} lacks ${lacking.join(', ')} (scripts/fetch-corpus.sh ${name})`;
  return { dir, url: pin.url, commit, version: pin.ref.replace(/^v(?=\d)/, '') };
}

/** Writes a file of the repository when its text changes; whether it did. */
function write(rel, text) {
  const file = path.join(root, rel);
  let old = null;
  try {
    old = fs.readFileSync(file, 'utf8');
  } catch {
    // first run
  }
  if (old === text) return false;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  return true;
}

/** A Markdown list item of `text`, in lines of at most 120 characters (a longer word has a line of its own). */
function listItem(text) {
  const lines = [];
  let line = '-';
  for (const word of text.split(' ')) {
    if (line.length > 2 && line.length + 1 + word.length > 120) {
      lines.push(line);
      line = ' ';
    }
    line += ` ${word}`;
  }
  return [...lines, line].join('\n');
}

/**
 * The sources page of examples/modern: every example file in a code block, free form as f90 and fixed form as f77, so
 * that a procedure's entry can be compared with its code.
 */
function sourcesPage(r, config) {
  const files = r.ir.files.filter((f) => !f.skipped);
  const fence = (code) => {
    let f = '```';
    while (code.includes(f)) f += '`';
    return f;
  };
  const sections = files.map((f) => {
    const text = fs.readFileSync(path.join(config.generate.root, f.path), 'utf8').replace(/\s+$/, '');
    const fc = fence(text);
    const lang = f.form === 'fixed' ? 'f77' : 'f90';
    const how = f.form === 'fixed' ? 'fixed form' : 'free form';
    return `## ${path.basename(f.path)}\n\n\`${f.path}\`: ${f.lines} lines, ${how}${f.cpp ? ', with preprocessor directives' : ''}.\n\n${fc}${lang} title="${path.basename(f.path)}"\n${text}\n${fc}`;
  });
  const page = `---
title: "Example sources"
description: "The Fortran files the examples/modern reference is generated from."
---

{/* Generated by docs/scripts/gen-showcase.mjs from examples/modern/src. Do not edit. */}

These are the inputs: the reference under examples/modern is what \`fumadocs-fortran generate\` writes for them, with
\`_OPENMP\` and \`USE_MPI\` defined and private entities shown as well (\`--display public,protected,private\`; by
default it shows public and protected ones only). Compare a procedure here with its entry there.

${sections.join('\n\n')}
`;
  const changed = write(`${SHOWCASE}/sources.mdx`, page);
  console.log(`sources page: ${files.length} files${changed ? '' : ', unchanged'}`);
}

const run = runOf(process.argv.slice(2));
const pins = readPins();
// each showcase of the run with its corpora, or why they are not there
const planned = SHOWCASES.filter((s) => s.runs.includes(run)).map((s) => {
  const corpora = {};
  const missing = [];
  for (const name of s.corpora) {
    const c = corpusOf(name, pins);
    if (typeof c === 'string') missing.push(c);
    else corpora[name] = c;
  }
  return { s, corpora, missing };
});
// a weekly leg without its corpus would build a small site that passes its budgets: it fails, before writing anything
for (const { s, missing } of run === 'live' ? [] : planned.filter((p) => p.missing.length)) {
  console.error(`gen-showcase: ${s.name}: ${missing.join('; ')}`);
  process.exitCode = 1;
}
if (process.exitCode) process.exit();

const generated = [];
let failed = false;
for (const { s, corpora, missing } of planned) {
  if (missing.length) {
    console.log(`${s.name}: skipped, as ${missing.join('; ')}`);
    continue;
  }
  let config;
  try {
    config = await loadConfig({ cwd: root, ...(await s.options(corpora)) });
  } catch (e) {
    // a configuration's error (ConfigError) or a corpus's missing file: one line, no stack
    console.error(`gen-showcase: ${s.name}: ${e.message}`);
    process.exit(1);
  }
  for (const w of config.warnings) console.log(`${s.name}: warning: ${w}`);
  const adjusted = s.adjust?.(config, corpora);
  if (adjusted) console.log(`${s.name}: ${adjusted}`);
  // the settings of a FORD project file (or of fpm.toml's tables) that map to nothing, a line a file
  const ignored = new Map();
  for (const x of config.ignored ?? []) ignored.set(x.file, [...(ignored.get(x.file) ?? []), x.key]);
  for (const [file, keys] of ignored) {
    console.log(`${s.name}: ${file ? `${shown(file)}: ` : ''}${keys.length} setting${keys.length === 1 ? '' : 's'} `
      + `ignored: ${keys.join(', ')}`);
  }
  const r = await generate(config.generate);
  // generate() lists no manifest, which the command line's count includes: say so, so that the two agree
  console.log(`${s.name}: ${r.written.length} files, manifests aside (${r.changed.length} changed, `
    + `${r.removed.length} removed), ${r.diagnostics.length} diagnostics`);
  // what generate() logs about the pages, such as `split 48 pages into 130 parts`
  for (const line of r.log ?? []) console.log(`${s.name}: ${line}`);
  for (const d of r.diagnostics.slice(0, SHOWN)) console.log(`  ${d.file}:${d.line}: ${d.message}`);
  if (r.diagnostics.length > SHOWN) console.log(`  … and ${r.diagnostics.length - SHOWN} more`);
  // an error, such as a preprocessor that cannot start, leaves the reference without some of its files
  const errors = r.diagnostics.filter((d) => d.severity === 'error');
  if (errors.length) {
    console.error(`gen-showcase: ${s.name}: ${errors.length} errors, so its reference lacks what they name`);
    failed = true;
  }
  s.after?.(r, config);
  generated.push({ s, corpora });
}

// the pages an earlier run wrote for a showcase this run does not generate (their manifest says the generator wrote
// them), as a live run after a weekly one, or after its corpus has gone
const kept = new Set(generated.flatMap(({ s }) => [s.folder, ...(s.more ?? [])]));
for (const folder of new Set(SHOWCASES.flatMap((s) => [s.folder, ...(s.more ?? [])]))) {
  const dir = path.join(root, SHOWCASE, folder);
  if (kept.has(folder) || !fs.existsSync(path.join(dir, '.fumadocs-fortran.json'))) continue;
  fs.rmSync(dir, { recursive: true, force: true });
  console.log(`${folder}: removed the pages of an earlier run`);
}

// the sidebar: each showcase's folder, then what else it wrote (modern's sources page, stdlib's guides)
const entries = generated.flatMap(({ s }) => [s.folder, ...(s.more ?? []).filter((m) => fs.existsSync(
  path.join(root, SHOWCASE, m)) || fs.existsSync(path.join(root, SHOWCASE, `${m}.mdx`)))]);
const meta = `{\n  "title": "Showcase",\n  "pages": [${entries.map((e) => JSON.stringify(e)).join(', ')}]\n}\n`;
const list = `{/* Generated by docs/scripts/gen-showcase.mjs from the showcases it generated. Do not edit. */}\n\n${
  generated.map(({ s, corpora }) => listItem(s.line(corpora))).join('\n')}\n`;
const listed = [write(`${SHOWCASE}/meta.json`, meta), write(LIST, list)].some(Boolean);
console.log(`showcase list: ${generated.map(({ s }) => s.folder).join(', ')}${listed ? '' : ', unchanged'}`);

// the site settings a weekly leg's build takes (Large references), which the weekly job sets
const trim = generated.map(({ s }) => s.trim).filter(Boolean);
if (trim.length) {
  console.log(`build the site with DOCS_EXPORT=1 DOCS_LARGE_REFERENCES=1 DOCS_TRIM_ROUTES=${trim.join(',')}`);
}
if (failed) process.exitCode = 1;
