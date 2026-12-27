// The configuration's keys, one row each: KEYS drives the validation of a config file, the defaults, the flattening
// into generate()'s options, the command line's options that set a key (src/cli/args.js) and the docs' tables of
// configuration keys and of FORD's keys.

import { EXTENSIONS } from '../source/form.js';
import { DEFAULT_MARKS } from '../parse/parser.js';
import { linkProviders } from '../emit/library.js';

/**
 * One configuration key.
 * @typedef {object} ConfigKey
 * @property {string} key the dotted key, as in the config file: `output.dir`
 * @property {string} type its type, as types/config.d.ts writes it
 * @property {unknown} [default] the value the defaults layer gives; none where the key is unset by default
 * @property {string} [flag] the command line's long option that sets it: `--out`
 * @property {string} [alias] the short option: `-o`
 * @property {string} [value] the flag's value as the help writes it (`DIR`); none for a flag without a value
 * @property {boolean} [repeat] the flag may be given more than once: each occurrence's value adds to the others' (lists
 *   join, objects merge), and on the command line a list adds to the lists of the layers below it
 * @property {Array<string|number>} [choices] the values the flag takes; also the values of the key in a config file,
 *   where the key has no `parse`
 * @property {(text: string) => unknown} [parse] the flag's text to the key's value; throws an Error with a message for
 *   a bad one
 * @property {string[]} [ford] the FORD 7.0.13 settings that give it, in a FORD project file or `[extra.ford]`
 * @property {boolean} [cliOnly] a command-line option only: it is not a key of a config file
 * @property {boolean} [path] a path, or a list of paths: against `root` in a config file, against the working folder on
 *   the command line, against the FORD project file's folder in that file
 * @property {string} summary what it does, in the help's words where the help has the option
 */

/** `256k`, `1m`, a number of bytes, or `none` (never split). */
export function parseSize(text) {
  const t = String(text).trim().toLowerCase();
  if (t === 'none') return false;
  const m = /^(\d+)([km]?)$/.exec(t);
  if (!m || Number(m[1]) === 0) {
    throw new Error(`--split takes a size such as 256k, 1m or 300000 (bytes), or none, not ${text}`);
  }
  return { maxBytes: Number(m[1]) * (m[2] === 'k' ? 1024 : m[2] === 'm' ? 1024 * 1024 : 1) };
}

/** `NAME` or `NAME=VALUE` (also `F(x)=x`), as `-D` takes it: `{ NAME: VALUE }`, or `{ NAME: true }`. */
export function parseMacro(text) {
  const spec = String(text);
  const eq = spec.indexOf('=');
  const name = eq < 0 ? spec : spec.slice(0, eq);
  if (!/^[A-Za-z_]\w*(?:\([^)]*\))?$/.test(name)) throw new Error(`-D takes NAME or NAME=VALUE, not ${spec}`);
  return { [name]: eq < 0 ? true : spec.slice(eq + 1) };
}

/** A comma-separated list, without empty items. */
const list = (text) => String(text).split(',').map((x) => x.trim()).filter(Boolean);

/** `--links lapack=mkl,mpi=mpich`: library → provider, checked as the `hpc.links` option is. */
export function parseLinks(text) {
  // without a prototype, so that every name given is a key of its own: `__proto__=mkl` fails as an unknown library
  const out = Object.create(null);
  for (const item of list(text)) {
    const eq = item.indexOf('=');
    if (eq <= 0 || eq === item.length - 1) {
      throw new Error(`--links takes library=provider pairs, comma-separated, such as mpi=mpich, not ${item}`);
    }
    out[item.slice(0, eq).trim()] = item.slice(eq + 1).trim();
  }
  return { ...linkProviders(out, '--links') };
}

const ACCESS = ['public', 'protected', 'private'];

/** @type {ConfigKey[]} */
export const KEYS = [
  {
    key: 'ford', type: 'string', flag: '--ford', value: 'FILE', path: true, summary: 'read the settings of this FORD '
      + "project file, and its text as the overview's introduction (a FORD project file is read only when named)",
  },
  {
    key: 'config', type: 'string', flag: '--config', value: 'FILE', cliOnly: true, summary: 'read this config file, '
      + 'instead of the fumadocs-fortran.config.mjs (or .js) of the working folder or the nearest folder above it, up '
      + "to the repository's root",
  },
  {
    key: 'root', type: 'string', default: '.', flag: '--root', value: 'DIR', path: true, summary: "the project's top "
      + "folder, against the config file's folder (on the command line, the working folder's); the config file's "
      + 'other paths are against it',
  },
  {
    key: 'sources.dirs', type: 'string[]', default: ['.'], path: true, ford: ['src_dir'],
    summary: 'the files and folders to read: the paths a command is given',
  },
  {
    key: 'sources.exclude', type: 'string[]', default: [], flag: '--exclude', value: 'GLOB', repeat: true,
    ford: ['exclude', 'exclude_dir'], summary: 'skip matching files (repeatable)',
  },
  {
    key: 'sources.extensions', type: 'string[]', default: [...EXTENSIONS], ford: ['extensions'],
    summary: 'the extensions of the files a folder is searched for, without dots',
  },
  {
    key: 'sources.fixedExtensions', type: 'string[]', ford: ['fixed_extensions'],
    summary: 'extensions read as fixed form, without dots',
  },
  { key: 'sources.freeExtensions', type: 'string[]', summary: 'extensions read as free form, without dots' },
  {
    key: 'sources.form', type: "'free' | 'fixed'", flag: '--form', value: 'free|fixed', choices: ['free', 'fixed'],
    summary: 'read every file in one source form',
  },
  {
    key: 'sources.fixedLength', type: 'number', default: 72, flag: '--fixed-length', value: 'N', choices: [0, 72, 132],
    parse: (t) => {
      if (!/^(0|72|132)$/.test(String(t).trim())) throw new Error(`--fixed-length takes 0, 72 or 132, not ${t}`);
      return Number(t);
    },
    ford: ['fixed_length_limit'], summary: 'fixed-form line length: 72 (default), 132, or 0 for no limit',
  },
  {
    key: 'cpp.macros', type: 'Record<string, string | number | boolean>', default: {}, flag: '-D', value: 'NAME[=VALUE]',
    repeat: true, parse: parseMacro, ford: ['macro'], summary: 'define a preprocessor macro (repeatable)',
  },
  {
    key: 'cpp.includeDirs', type: 'string[]', default: [], flag: '-I', value: 'DIR', repeat: true, path: true,
    parse: (t) => [String(t)], ford: ['include'], summary: 'add an include directory (repeatable)',
  },
  {
    key: 'cpp.keepAllBranches', type: 'boolean', default: false, flag: '--all-branches', ford: ['preprocess'],
    summary: 'keep every #if branch instead of evaluating them',
  },
  {
    key: 'cpp.command', type: 'string[] | string', flag: '--cpp', value: 'COMMAND', ford: ['preprocessor'],
    summary: 'run this preprocessor instead of the built-in cpp on the files with preprocessor directives, from the '
      + 'root, with the file appended; its output must carry line markers (cpp -traditional-cpp -E)',
  },
  {
    key: 'fypp.command', type: 'string[] | string', flag: '--fypp', value: 'COMMAND', ford: ['preprocessor'],
    summary: 'run fypp sources through this command (fypp -DMAXRANK=4 -I include), from the root, with the file '
      + 'appended and --line-numbering added, and read the Fortran it writes',
  },
  {
    key: 'fypp.extensions', type: 'string[]', default: ['fypp'], ford: ['fpp_extensions'],
    summary: 'the extensions of fypp sources, without dots (default fypp)',
  },
  {
    key: 'docs.marks', type: 'Partial<Marks>', default: { ...DEFAULT_MARKS },
    ford: ['docmark', 'predocmark', 'docmark_alt', 'predocmark_alt'],
    summary: "the doc-comment marks, each the character after a comment's ! (docmark, predocmark, docmarkAlt, "
      + 'predocmarkAlt, postmark); an empty one is switched off',
  },
  {
    key: 'docs.aliases', type: 'Record<string, string>', default: {}, ford: ['alias'],
    summary: "FORD's |name| aliases in doc comments: name → text",
  },
  {
    key: 'docs.includeRoot', type: 'string', default: '.', path: true, ford: ['md_base_dir'],
    summary: "the folder FORD's {!file!} includes are read from, under the root",
  },
  {
    key: 'pages.dir', type: 'string', path: true, ford: ['page_dir'],
    summary: "FORD's page_dir: a folder of Markdown pages, converted to MDX pages under pages.out",
  },
  {
    key: 'pages.out', type: 'string', default: 'content/docs/guide', path: true,
    summary: 'the content folder the converted pages are written to',
  },
  { key: 'pages.baseUrl', type: 'string', default: '/docs/guide', summary: 'the URL of that folder' },
  {
    key: 'pages.media', type: 'string', path: true, ford: ['media_dir'],
    summary: "FORD's media_dir: files the pages use, copied with them",
  },
  {
    key: 'output.dir', type: 'string', default: 'content/docs/api', flag: '--out', alias: '-o', value: 'DIR',
    path: true, summary: 'the content folder to write (default content/docs/api)',
  },
  {
    key: 'output.baseUrl', type: 'string', default: '/docs/api', flag: '--base-url', value: 'URL',
    summary: 'the URL of that folder (default /docs/api)',
  },
  {
    key: 'output.siteUrl', type: 'string',
    summary: "the site's address (https://org.github.io/code): with it, the reference's modules.json, which FORD "
      + 'projects read as an external project, is written into output.public',
  },
  {
    key: 'output.public', type: 'string', path: true,
    summary: "the site's public folder, which modules.json goes into, under the output folder's URL",
  },
  {
    key: 'output.mode', type: "'commit' | 'prebuild'", default: 'commit', choices: ['commit', 'prebuild'],
    summary: 'commit (default): the generated pages are committed, and check compares them with the sources; '
      + 'prebuild: the site generates them before it builds, and they are not committed',
  },
  {
    key: 'output.title', type: 'string', default: 'API reference', flag: '--title', value: 'TEXT', ford: ['project'],
    summary: "the overview page's title",
  },
  {
    key: 'output.description', type: 'string', flag: '--description', value: 'TEXT', ford: ['summary'],
    summary: "the overview page's description",
  },
  {
    key: 'output.intro', type: 'string',
    summary: "Markdown after the overview's description, read as a FORD doc (a FORD project file's text gives it)",
  },
  {
    key: 'output.defaultOpen', type: 'boolean', default: false, flag: '--default-open',
    summary: 'the output folder starts open in the sidebar',
  },
  {
    key: 'output.display', type: "Array<'public' | 'protected' | 'private'>", default: ['public', 'protected'],
    flag: '--display', value: 'LIST', choices: ACCESS, ford: ['display'],
    parse: (t) => {
      const levels = list(t);
      const bad = levels.find((x) => !ACCESS.includes(x));
      if (bad !== undefined || !levels.length) {
        throw new Error(`--display takes public, protected and private, comma-separated, not ${t}`);
      }
      return levels;
    },
    summary: 'access levels to show, comma-separated (default public,protected)',
  },
  {
    key: 'output.math', type: "'katex' | 'code'", default: 'katex', flag: '--math', value: 'MODE',
    choices: ['katex', 'code'],
    summary: 'katex (default): $…$ maths for remark-math and rehype-katex; code: maths shown as code, for a site '
      + 'without them',
  },
  {
    key: 'output.languages', type: 'string[]', default: [], flag: '--languages', value: 'LIST', parse: list,
    summary: 'keep code blocks in these languages, comma-separated, as a plugin of the site draws them (feynman); a '
      + 'block in another language that Fumadocs 16 or 17 cannot highlight becomes text',
  },
  {
    key: 'output.source', type: "'embed' | 'link'", default: 'embed', flag: '--source', value: 'MODE',
    choices: ['embed', 'link'], ford: ['source'],
    summary: 'embed (default): each procedure, type, interface, variable and enum shows its source lines in a '
      + 'collapsible block (up to 400 lines), read from the files parsed (those given and the files they include) '
      + 'wherever they lie; link: only a link to them',
  },
  {
    key: 'output.sourceMaxLines', type: 'number', default: 400, flag: '--source-max-lines', value: 'N',
    parse: (t) => {
      if (!/^\d+$/.test(String(t).trim())) throw new Error(`--source-max-lines takes a number of lines, not ${t}`);
      return Number(t);
    },
    summary: 'the most lines an entity may span for its source to be embedded (default 400)',
  },
  {
    key: 'output.graphs',
    type: "'mermaid' | 'none' | 'units' | boolean | { depth?: number; maxNodes?: number; calls?: boolean }",
    default: 'mermaid', flag: '--graphs', value: 'MODE', choices: ['mermaid', 'none', 'units'],
    ford: ['graph', 'graph_maxdepth', 'graph_maxnodes'],
    summary: 'mermaid (default): dependency, inheritance and call graphs as Mermaid blocks, for a site with '
      + "withFortran({ graphs: true }) and the Mermaid component; none: no graphs; units: no procedure's or generic's "
      + 'call graph',
  },
  {
    key: 'output.split', type: 'false | { maxBytes?: number }', default: { maxBytes: 262144 }, flag: '--split',
    value: 'SIZE|none', parse: parseSize,
    summary: 'split a page over SIZE of MDX (256k, 1m or bytes; default 256k) into an index page and parts; none: '
      + 'never',
  },
  {
    key: 'output.search', type: "'auto' | 'full' | 'arguments' | 'entities'", default: 'auto', flag: '--search',
    value: 'LEVEL', choices: ['auto', 'full', 'arguments', 'entities'],
    summary: 'auto (default): the richest search level whose index stays within 8 MB; full, arguments or entities: '
      + 'that level on every page',
  },
  {
    key: 'output.hpcPage', type: 'boolean', default: true,
    summary: 'the hpc page after the overview, listing where the code uses OpenMP, OpenACC, CUDA Fortran, MPI, '
      + 'BLAS, LAPACK, ScaLAPACK and coarrays; false leaves it out',
  },
  {
    key: 'output.project',
    type: '{ version?: string; license?: string; authors?: string[]; maintainers?: string[]; copyright?: string; '
      + 'badges?: string[] }',
    summary: "what the overview says about the project: its version, licence, authors, maintainers and copyright, "
      + "and badges (FortranBadge kinds); fpm.toml gives them, its metapackages the badges",
  },
  {
    key: 'hpc.links', type: 'LinkProviders', default: {}, flag: '--links', value: 'LIST', repeat: true,
    parse: parseLinks,
    summary: 'where those cards link, as library=provider pairs, comma-separated (mpi=mpich,openmp=6.0): lapack (BLAS '
      + 'and LAPACK) and scalapack (with PBLAS, BLACS, its tools and REDIST): netlib or mkl (default: mkl when the '
      + "code uses Intel oneMKL's modules, else netlib); mpi: openmpi (default), mpich or standard; openmp: 5.2 "
      + '(default), 6.0, 6.1 or libgomp; openacc: spec (default) or libgomp; intrinsics: fortran-lang (default) or '
      + 'gfortran; a name the provider has no page for links as it would by default',
  },
  {
    key: 'hpc.cards', type: 'boolean', default: true, flag: '--library-cards', value: 'MODE',
    choices: ['registry', 'none'],
    parse: (t) => {
      if (t !== 'registry' && t !== 'none') throw new Error('--library-cards takes registry or none');
      return t === 'registry';
    },
    summary: "registry (default): the library routines in Calls lines, and mpi_f08's types and omp_lib's kinds in the "
      + 'tables, have hover cards from the HPC registry; none: they are plain code (the graphs keep their colours)',
  },
  {
    key: 'hpc.wrappers', type: 'Record<string, string>', default: {},
    summary: "the project's wrappers of library routines and the library each wraps ({ mp_bcast: 'mpi' }): a call "
      + "of one gives its caller the library's badge, titled via mp_bcast",
  },
  {
    key: 'repo.url', type: 'string', flag: '--repo', value: 'URL', ford: ['project_github'],
    summary: 'link each entity to its lines in this GitHub repository (URL/blob/REV/FILE#L10-L20)',
  },
  {
    key: 'repo.rev', type: 'string', default: 'main', flag: '--rev', value: 'REV',
    summary: 'the branch, tag or commit for those links (default main)',
  },
  {
    key: 'repo.root', type: 'string',
    summary: "the project's folder inside the repository, put before each file's path in those links; written as on "
      + 'disk, though a %XX already in it is kept',
  },
  {
    key: 'external', type: 'Record<string, string>', default: {}, ford: ['external'],
    summary: "FORD's external projects: a name → the address (or folder, against the root) of its modules.json, "
      + 'whose entities names then link to',
  },
  {
    key: 'extraMods', type: 'Record<string, string>', default: {}, ford: ['extra_mods'],
    summary: "FORD's extra_mods: a module from outside the project → the URL its uses link to",
  },
  {
    key: 'strict', type: 'boolean', default: false, flag: '--strict',
    summary: 'a warning fails the command (exit 1), as an error does',
  },
];

/** The rows by key. */
export const KEY = new Map(KEYS.map((k) => [k.key, k]));

/** The groups of the config's keys (`sources`, `output`, …), whose own keys are the rows' second parts. */
export const GROUPS = [...new Set(KEYS.filter((k) => k.key.includes('.')).map((k) => k.key.split('.')[0]))];

/** The defaults layer: each row's default at its place, copied, so that no caller can change the table. */
export function defaults() {
  const out = {};
  for (const k of KEYS) {
    if (k.default === undefined || k.cliOnly || k.key === 'root') continue;
    setPath(out, k.key, structuredClone(k.default));
  }
  return out;
}

/** Sets a dotted key in an object, making the groups on the way. */
export function setPath(obj, key, value) {
  const parts = key.split('.');
  let o = obj;
  for (const p of parts.slice(0, -1)) o = o[p] ??= {};
  o[parts.at(-1)] = value;
}

/** A dotted key's value in an object, or undefined. */
export function getPath(obj, key) {
  let o = obj;
  for (const p of key.split('.')) {
    if (o === null || typeof o !== 'object' || !Object.hasOwn(o, p)) return undefined;
    o = o[p];
  }
  return o;
}
