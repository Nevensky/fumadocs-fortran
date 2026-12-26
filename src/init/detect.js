// init's detection (SPEC §2.4). The project: the configuration below the config file init writes (fpm.toml with its
// [extra.ford] and [extra.fumadocs-fortran], a FORD project file, the defaults), where its sources come from (FORD's
// src_dir, fpm's source-dir, src/, else the top folder), and what they hold: their files, lines and forms, the cpp
// names their conditional directives test, and OpenMP's `!$` lines. The site: the Fumadocs site's folder, its packages
// and their versions, its MDX configuration, content folder and docs route, and the files Get started edits.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { KEYS, loadConfig } from '../config/index.js';
import { parseToml } from '../config/toml.js';
import { isPlain } from '../config/merge.js';
import { FORD_DEFAULTS, fordSettings, readFordFile } from '../config/ford.js';
import { discover, readText, toPosix } from '../source/files.js';
import { resolveForm } from '../source/form.js';
import { HAS_CPP, lineCount } from '../source/command.js';
import { codeOf, constant, docsOf, entryOf, givenOf, linksOf, loaderOf, tells, uncommented } from './code.js';

/**
 * The HPC guards: the cpp names of OpenMP, OpenACC, MPI and CUDA builds. Those the sources test go into the config's
 * cpp.macros as 1, so that the pages show the code of those builds.
 */
export const HPC_GUARDS = Object.freeze(['_OPENMP', '_OPENACC', 'USE_MPI', 'MPI', '__MPI', 'HAVE_MPI', '__CUDA',
  'USE_CUDA', '_CUDA', 'USE_GPU']);

/** Over this many lines of sources, init prints the settings of Large references. */
export const LARGE_LINES = 200000;

/** The oldest fumadocs-core whose sites withFortran, fortranPageSchema and fortranPlugin are checked with. */
export const FUMADOCS_CORE_MIN = '16.18.4';

/** The config file loadConfig reads in place of the project's, so that only the layers below it are read. */
const EMPTY_CONFIG = fileURLToPath(new URL('./empty-config.js', import.meta.url));

const isDir = (p) => {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
};

const isFile = (p) => {
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
};

/** A file's text, or null when it cannot be read. */
export function readFile(file) {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

/** A JSON file's value, or null when it is missing or no JSON. */
function readJson(file) {
  const text = readFile(file);
  if (text === null) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------- the sources' cpp names

/** A conditional directive, its word, and the rest of its line. */
const CONDITIONAL = /^[ \t]*#[ \t]*(ifdef|ifndef|if|elifdef|elifndef|elif)(?!\w)(.*)$/;
/** The words of an #if expression that are no macro names. */
const NOT_NAMES = new Set(['defined', '__has_include', '__has_include_next']);
/**
 * OpenMP's conditional compilation, a line a compiler reads as code only with OpenMP on (_OPENMP), as the reader
 * finds it (src/source/reader.js): in free form `!$` first on the line, then a blank, `&` or the line's end; in fixed
 * form `!$`, `c$` or `*$` in columns 1 and 2, then blanks or digits in columns 3 to 5.
 */
const OMP_FREE = /^[ \t]*!\$(?:[ \t&]|$)/;
const OMP_FIXED = /^[cC*!]\$(?:[ \t0-9]{3}|[ \t0-9]{0,2}$)/;

/**
 * The cpp names a source's conditional directives test (#if, #ifdef, #ifndef, #elif, and C23's #elifdef and
 * #elifndef; in #if and #elif every name of the expression, those in defined() among them), each counted once per
 * directive, and its `!$` lines of OpenMP's conditional compilation.
 * @param {string} text
 * @param {'free'|'fixed'} [form]
 * @returns {{ names: Map<string, number>, ompLines: number }}
 */
export function scanCpp(text, form = 'free') {
  const names = new Map();
  let ompLines = 0;
  const lines = String(text).split('\n');
  const omp = form === 'fixed' ? OMP_FIXED : OMP_FREE;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].replace(/\r$/, '');
    if (omp.test(line)) {
      ompLines++;
      continue;
    }
    const m = CONDITIONAL.exec(line);
    if (!m) continue;
    let rest = m[2];
    while (rest.endsWith('\\') && i + 1 < lines.length) rest = `${rest.slice(0, -1)} ${lines[++i].replace(/\r$/, '')}`;
    const found = new Set();
    if (m[1].endsWith('def')) {
      const name = /^\s*([A-Za-z_]\w*)/.exec(rest)?.[1];
      if (name) found.add(name);
    } else {
      const expr = rest.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/.*$/, '');
      // a number's letters (0x1F, 1L) are no name
      for (const t of expr.match(/[A-Za-z_]\w*|\d[\w.]*/g) ?? []) {
        if (!/^\d/.test(t) && !NOT_NAMES.has(t)) found.add(t);
      }
    }
    for (const name of found) names.set(name, (names.get(name) ?? 0) + 1);
  }
  return { names, ompLines };
}

// ---------------------------------------------------------------- the project

/**
 * Where the sources come from, and the folders init writes into the config when no file below it names them:
 * `fpm-extra` (fpm.toml's [extra.fumadocs-fortran]), `extra-ford` (src_dir of fpm.toml's [extra.ford], `given` when it
 * sets one, else FORD's default ./src), `ford` (src_dir of the FORD project file), `fpm` ([library] source-dir),
 * `fpm-src` (fpm's default src/), and the two init writes: `src` and `root`.
 */
function sourcesOrigin(config, manifest, fordInfo, root) {
  const extra = isPlain(manifest?.extra) ? manifest.extra : {};
  const own = extra['fumadocs-fortran'];
  if (isPlain(own) && isPlain(own.sources) && own.sources.dirs !== undefined) return { from: 'fpm-extra' };
  if (fordInfo) return { from: fordInfo.extra ? 'extra-ford' : 'ford', given: fordInfo.settings.has('src_dir') };
  if (manifest) {
    const lib = isPlain(manifest.library) ? manifest.library : {};
    if (lib['source-dir'] !== undefined) return { from: 'fpm' };
    if (isDir(path.join(root, 'src'))) return { from: 'fpm-src' };
  }
  if (isDir(path.join(root, 'src'))) return { from: 'src', dirs: ['src'] };
  return { from: 'root', dirs: ['.'] };
}

/**
 * FORD's settings as FORD 7.0.13 reads them: those of fpm.toml's [extra.ford] when it has the table, else those of
 * the FORD project file; null without either. `keys` are the settings as written, `settings` their values converted.
 */
function fordOf(config, manifest) {
  const extra = isPlain(manifest?.extra) ? manifest.extra : {};
  if (isPlain(extra.ford)) {
    const { settings } = fordSettings({ toml: extra.ford }, 'fpm.toml [extra.ford]');
    return { extra: true, file: config.files.fpm, keys: Object.keys(extra.ford), settings };
  }
  if (!config.files.ford) return null;
  const { meta } = readFordFile(fs.readFileSync(config.files.ford, 'utf8'));
  const { settings } = fordSettings({ meta }, path.basename(config.files.ford));
  return { extra: false, file: config.files.ford, keys: [...meta.keys()], settings };
}

/**
 * The project as init reads it.
 * @param {{ cwd: string, root: string, ford?: string }} where `root` absolute; `ford`: the FORD project file that
 *   --from-ford names, against `cwd`
 * @returns {Promise<object>} `config`: loadConfig's result for the layers below a config file; `manifest`: fpm.toml
 *   parsed, or null; `ford`: FORD's settings, or null; `origin`: where the sources come from; `dirs`: the folders read
 *   (absolute); `sources`: a `{ path, form, lines, cpp }` per file (`path` against the root, `cpp` whether it has
 *   preprocessor directives); `lines`, `forms` ({ free, fixed }), `names` (cpp name → directives that test it),
 *   `ompLines`, `fypp`, the fypp sources that are not read (no fypp.command), and `repo`, when the settings give the
 *   repository's address (FORD's project_github): `{ url, given }` when they give repo.rev too (revGiven), else
 *   `{ url, branch }`, branch as gitBranch gives it
 */
export async function readProject({ cwd, root, ford }) {
  const config = await loadConfig({ cwd, config: EMPTY_CONFIG, ford, cli: { root } });
  delete config.files.config;
  const manifest = config.files.fpm ? parseToml(fs.readFileSync(config.files.fpm, 'utf8'), config.files.fpm) : null;
  const fordInfo = fordOf(config, manifest);
  const origin = sourcesOrigin(config, manifest, fordInfo, root);
  const g = config.generate;
  const dirs = origin.dirs ? origin.dirs.map((d) => path.resolve(root, d)) : g.sources ?? [root];
  const found = discover(dirs, { root, exclude: g.exclude, extensions: g.extensions, fypp: g.fypp });
  const formOptions = { form: g.form, fixedExtensions: g.fixedExtensions, freeExtensions: g.freeExtensions };
  const names = new Map();
  const forms = { free: 0, fixed: 0 };
  const sources = [];
  let lines = 0;
  let ompLines = 0;
  for (const file of found) {
    let text;
    try {
      text = readText(file);
    } catch {
      continue;
    }
    const form = resolveForm(file, text, formOptions);
    const scan = scanCpp(text, form);
    for (const [name, n] of scan.names) names.set(name, (names.get(name) ?? 0) + n);
    ompLines += scan.ompLines;
    const n = lineCount(text);
    lines += n;
    forms[form]++;
    sources.push({ path: toPosix(path.relative(root, file)), form, lines: n, cpp: HAS_CPP.test(text) });
  }
  const fypp = g.fypp ? 0 : discover(dirs, { root, exclude: g.exclude, extensions: ['fypp'] })
    .filter((f) => /\.fypp$/i.test(f)).length;
  const url = g.repo?.url;
  const given = url ? revGiven(manifest, g.repo?.rev) : null;
  const repo = url ? { url, ...(given ? { given } : { branch: gitBranch(root) }) } : null;
  return { config, manifest, ford: fordInfo, origin, dirs, sources, lines, forms, names, ompLines, fypp, repo };
}

/** repo.rev's default, which the defaults layer gives. */
const REV_DEFAULT = KEYS.find((k) => k.key === 'repo.rev').default;

/**
 * The repo.rev that the settings init reads already give, with where: `{ rev, where }`, or null when only the defaults
 * give one. fpm.toml's [extra.fumadocs-fortran] is asked by name, since it may give the default's own value; any other
 * layer shows by a rev other than the default.
 * @param {object | null} manifest fpm.toml parsed
 * @param {string | undefined} rev the merged configuration's repo.rev
 * @returns {{ rev: string, where: string } | null}
 */
function revGiven(manifest, rev) {
  const own = isPlain(manifest?.extra) ? manifest.extra['fumadocs-fortran'] : undefined;
  if (isPlain(own) && isPlain(own.repo) && typeof own.repo.rev === 'string') {
    return { rev: own.repo.rev, where: 'fpm.toml [extra.fumadocs-fortran]' };
  }
  return typeof rev === 'string' && rev !== REV_DEFAULT ? { rev, where: 'the settings' } : null;
}

/**
 * The branch source links lead to, as git gives it in the repository whose root is `root` (no folder above it is
 * asked): `{ rev, from: 'origin' }`, the default branch of the remote origin (refs/remotes/origin/HEAD); null when git
 * cannot tell (no git, no repository, no origin/HEAD). The branch checked out is never taken: it may be a feature
 * branch, which a merge deletes, and every source link would then lead nowhere.
 * @param {string} root absolute
 * @returns {{ rev: string, from: 'origin' } | null}
 */
export function gitBranch(root) {
  const r = spawnSync('git', ['-C', root, 'symbolic-ref', '--quiet', 'refs/remotes/origin/HEAD'], { encoding: 'utf8',
    timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'],
    env: { ...process.env, GIT_CEILING_DIRECTORIES: path.dirname(root) } });
  const origin = r.status === 0 ? String(r.stdout).trim().replace(/^refs\/remotes\/origin\//, '') : '';
  return origin && !origin.startsWith('refs/') ? { rev: origin, from: 'origin' } : null;
}

/** FORD's preprocessing as it would run: `preprocess`, its `preprocessor` command and its `fpp_extensions`. */
export function fordPreprocessing(settings) {
  const has = (k) => settings.has(k);
  return {
    preprocess: has('preprocess') ? settings.get('preprocess') !== false : true,
    preprocessor: has('preprocessor') ? String(settings.get('preprocessor')) : FORD_DEFAULTS.preprocessor,
    fppExtensions: (has('fpp_extensions') ? settings.get('fpp_extensions') : FORD_DEFAULTS.fpp_extensions)
      .map((e) => String(e).replace(/^\./, '')),
    fppGiven: has('fpp_extensions'),
  };
}

// ---------------------------------------------------------------- the site

/** The packages init looks for in a site. */
const PACKAGES = ['fumadocs-core', 'fumadocs-mdx', 'fumadocs-fortran', 'remark-math', 'rehype-katex', 'katex', 'pele',
  'fumadocs-feynman'];

/** A version's three numbers, from a version or a range's first version (`^16.18.4`, `npm:@x/y@16.19.4`); or null. */
export function versionOf(spec) {
  const m = /(\d+)\.(\d+)\.(\d+)/.exec(String(spec ?? '').split('@').pop());
  return m ? `${m[1]}.${m[2]}.${m[3]}` : null;
}

/** Versions compared by their three numbers: negative, zero or positive. */
export function compareVersions(a, b) {
  const x = a.split('.').map(Number);
  const y = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i];
  return 0;
}

/** Whether a path is a folder or a folder under it. */
const within = (p, dir) => {
  const r = path.relative(dir, p);
  return !r.startsWith('..') && !path.isAbsolute(r);
};

/**
 * The version of a package installed for a folder: in its node_modules, or in a parent's up to `top` (a workspace's
 * hoisted packages); or null.
 */
function installedVersion(dir, name, top) {
  for (let d = dir; ; d = path.dirname(d)) {
    const v = readJson(path.join(d, 'node_modules', name, 'package.json'))?.version;
    if (typeof v === 'string') return v;
    if (d === top || path.dirname(d) === d || !within(d, top)) return null;
  }
}

/** The first of some files of a folder that exists, as written (relative to it), or null. */
const firstFile = (dir, names) => names.find((n) => isFile(path.join(dir, n))) ?? null;

/** The file that a file of a site imports as `from`: by its path, or by the site's @/, its app/ in React Router's. */
function moduleFile(dir, file, from) {
  const bases = /^\.\.?(?:\/|$)/.test(from) ? [path.resolve(path.dirname(file), from)]
    : /^[@~]\//.test(from) ? ['', 'src', 'app'].map((d) => path.join(dir, d, from.slice(2))) : [];
  const names = ['.ts', '.tsx', '.mts', '.js', '.jsx', '.mjs'].map((ext) => (base) => base + ext);
  return bases.map((base) => base.replace(/\.[cm]?[jt]sx?$/, ''))
    .flatMap((base) => [...names.map((name) => name(base)), ...names.map((name) => name(path.join(base, 'index')))])
    .find(isFile) ?? null;
}

/**
 * The string that a file of a site has under a name that it imports: that of the constant in the module, or in one that
 * the module gets it from, as with `export * from './routes'`. Null or undefined where these do not tell.
 */
function importedString(dir, file, name, seen = new Set()) {
  const link = linksOf(readFile(file) ?? '').find((l) => l.kind === 'import' && l.as === name);
  return link && exportedString(dir, moduleFile(dir, file, link.from), link.name, seen);
}

/** The same of a name that a module exports: null for another value, and undefined where it exports none of that name. */
function exportedString(dir, file, name, seen) {
  const text = file && !seen.has(`${file} ${name}`) ? readFile(file) : null;
  if (text === null) return undefined;
  seen.add(`${file} ${name}`);
  const exports = linksOf(text).filter((l) => l.kind === 'export');
  const link = exports.find((l) => l.as === name);
  if (link?.from) return exportedString(dir, moduleFile(dir, file, link.from), link.name, seen);
  // one of its own, or with export { route as baseUrl } one that it imports, comes before those of an export *
  if (link || new RegExp(`\\bexport\\s+(?:const|let|var)\\s+${name}(?![\\w$])`).test(codeOf(text))) {
    const own = constant(text, link?.name ?? name);
    return own === undefined ? importedString(dir, file, link?.name, seen) ?? null : own;
  }
  for (const { as, from } of exports) {
    const string = as === '*' ? exportedString(dir, moduleFile(dir, file, from), name, seen) : undefined;
    if (string !== undefined) return string;
  }
  return undefined;
}

/** Whether a file's text imports Fumadocs MDX's macro API. */
const isMacro = (text) => /['"]fumadocs-mdx\/macro['"]/.test(uncommented(text ?? ''));

/**
 * The module, as lib/collections.ts, that a site's loader's file imports the docs collection from: `{ file, docs,
 * names }`, docs as docsOf gives them, names those that it imports from there; null for none, as for one that gets it
 * from another module and has a blog's, and for several. `text`: the file's; `reads`: what loaderOf gives of it.
 */
function docsModule(dir, file, text, reads) {
  const links = linksOf(text).filter((l) => l.kind === 'import' && l.from && reads && reads([l.as], true) !== false)
    .map((l) => ({ name: l.name, file: moduleFile(dir, file, l.from) }));
  const [found, another] = [...new Set(links.map((l) => l.file))].map((f) => ({ file: f, text: f && readFile(f) }))
    .filter((m) => isMacro(m.text)).map((m) => ({ file: m.file, docs: docsOf(m.text, reads, false),
      names: links.filter((l) => l.file === m.file).map((l) => l.name) }))
    .filter((m) => m.docs.isRead !== false);
  return found && !another ? found : null;
}

/**
 * A folder read as a Fumadocs site, or null when it is none: a site's package.json depends on fumadocs-mdx.
 * @param {string} dir absolute
 * @param {string} [top] the project's top folder: packages installed in the folders from `dir` up to it count
 * @returns {object|null} `dir`; `packages`: name → `{ spec, version }` of those of PACKAGES it depends on (`version`
 *   the installed one, else the one its range starts at, else null); `api`: `config` (source.config.ts) or `macro`
 *   (lib/source.ts, or a module that it imports, with fumadocs-mdx/macro), or null; `mdxFile`, the file that defines
 *   the docs collection, or null;
 *   `sourceConfig`, its source.config.ts; `startConfig`, the vite.config.ts of a TanStack Start site, or null;
 *   `loaderFile`, the one that calls loader(); `contentDir` and `docsRoute`, and
 *   in `told` whether the two files tell them, as the template's stand for them otherwise; `files`: the components, the
 *   global stylesheet and the root layout (each relative to the site, the template's name when the site has none);
 *   `scripts`, package.json's; `satteri`, whether Sätteri compiles the docs collection
 */
export function readSite(dir, top = dir) {
  const pkg = readJson(path.join(dir, 'package.json'));
  if (!isPlain(pkg)) return null;
  const deps = { ...pkg.peerDependencies, ...pkg.optionalDependencies, ...pkg.devDependencies, ...pkg.dependencies };
  if (deps['fumadocs-mdx'] === undefined) return null;
  const packages = {};
  for (const name of PACKAGES) {
    if (deps[name] === undefined) continue;
    packages[name] = { spec: String(deps[name]), version: installedVersion(dir, name, top) ?? versionOf(deps[name]) };
  }
  const sourceConfig = firstFile(dir, ['source.config.ts', 'source.config.mts', 'source.config.js',
    'source.config.mjs']);
  // here and in `files`, the places of Fumadocs' templates: Next.js's, then React Router's, TanStack Start's and Waku's
  const loaderFile = firstFile(dir, ['lib/source.ts', 'src/lib/source.ts', 'lib/source.tsx', 'src/lib/source.tsx',
    'lib/source.js', 'src/lib/source.js', 'app/lib/source.ts']);
  const loaderText = loaderFile ? readFile(path.join(dir, loaderFile)) : null;
  const configText = sourceConfig ? readFile(path.join(dir, sourceConfig)) : null;
  const { options, reads } = loaderOf(codeOf(loaderText ?? ''));
  // beside a lib/source.ts with the macro API, a source.config.ts can hold other collections, or only the MDX options
  // for them all. The docs are in the one whose collections come first here: those that the loader reads, content/docs,
  // a defineDocs, others, none; of two alike they are in lib/source.ts, whose loader reads its own. Where it does not,
  // they are in the module with the macro API that it imports them from
  const macro = isMacro(loaderText);
  const inModule = loaderFile ? docsModule(dir, path.join(dir, loaderFile), loaderText, reads) : null;
  // source.config.ts has none of the names that the loader imports from that module
  const others = reads && ((names) => reads(names.filter((name) => !inModule?.names.includes(name)), false));
  const [inConfig, inLoader] = [docsOf(configText ?? '', others, false), docsOf(loaderText ?? '', reads, true)];
  const several = [inConfig.isRead, inLoader.isRead, inModule].filter(Boolean).length > 1;
  const [api, mdxFile, docs] = inModule && !several
    ? ['macro', toPosix(path.relative(dir, inModule.file)), inModule.docs]
    : sourceConfig && (macro ? inConfig.rank > inLoader.rank : inConfig.rank || !loaderFile)
      ? ['config', sourceConfig, inConfig]
      : macro ? ['macro', loaderFile, inLoader] : [null, null, inConfig];
  // the docs' loader's baseUrl: a string, or a constant of the loader's file, or one that it imports (lib/shared.ts)
  const base = givenOf(loaderText ?? '', entryOf(options, 'baseUrl'));
  const docsRoute = base.string ?? (base.name && importedString(dir, path.join(dir, loaderFile), base.name));
  return {
    dir,
    packages,
    api,
    mdxFile,
    sourceConfig,
    startConfig: deps['@tanstack/react-start'] === undefined ? null
      : firstFile(dir, ['vite.config.ts', 'vite.config.mts', 'vite.config.js', 'vite.config.mjs']),
    loaderFile,
    contentDir: docs.dir ?? 'content/docs',
    docsRoute: docsRoute ?? '/docs',
    told: { contentDir: api ? docs.told && docs.dir !== undefined && !several : !loaderFile,
      docsRoute: loaderText === null || (!!docsRoute && tells(options, 'baseUrl')) },
    files: {
      components: firstFile(dir, ['components/mdx.tsx', 'src/components/mdx.tsx', 'mdx-components.tsx',
        'src/mdx-components.tsx', 'components/mdx.jsx', 'src/components/mdx.jsx', 'app/components/mdx.tsx'])
        ?? 'components/mdx.tsx',
      css: firstFile(dir, ['app/global.css', 'src/app/global.css', 'app/globals.css', 'src/app/globals.css',
        'styles/global.css', 'styles/globals.css', 'app/app.css', 'src/styles/app.css', 'src/styles/globals.css'])
        ?? 'app/global.css',
      layout: firstFile(dir, ['app/layout.tsx', 'src/app/layout.tsx', 'app/layout.jsx', 'src/app/layout.jsx',
        'app/[lang]/layout.tsx', 'src/app/[lang]/layout.tsx', 'app/[locale]/layout.tsx', 'src/app/[locale]/layout.tsx',
        'app/root.tsx', 'src/routes/__root.tsx', 'src/pages/_root.tsx']) ?? 'app/layout.tsx',
    },
    scripts: isPlain(pkg.scripts) ? pkg.scripts : {},
    satteri: docs.compiler === 'satteri',
  };
}

/**
 * The Fumadocs site: the folder --site names, else the top folder's docs/, else the working folder, whichever is a
 * site (readSite). `site` given and no site there: `{ dir, site: null }`; no site found: null.
 * @param {{ cwd: string, root: string, site?: string }} where
 */
export function findSite({ cwd, root, site }) {
  if (site !== undefined) {
    const dir = path.resolve(cwd, String(site));
    return { dir, site: readSite(dir, root) };
  }
  for (const dir of [path.join(root, 'docs'), path.resolve(cwd)]) {
    const found = readSite(dir, root);
    if (found) return { dir, site: found };
  }
  return null;
}
