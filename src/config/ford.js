// FORD project files and [extra.ford]: FORD 7.0.13's settings as a layer of the configuration. The settings, their
// types and defaults are FORD's (ford/settings.py, ProjectSettings); a project file's metadata is read as FORD's
// meta_preprocessor (ford/utils.py) reads it, and its values converted as convert_setting does; paths are against the
// project file's folder, as ProjectSettings.normalise_paths makes them, and files are excluded as find_all_files
// (ford/fortran_project.py) excludes them. FORD keeps nothing of the settings it does not know, and neither does this:
// they are listed as ignored, with the reason.

import fs from 'node:fs';
import path from 'node:path';
import { setOwn } from './merge.js';

/**
 * FORD 7.0.13's settings (ProjectSettings) by their type: `str` (a string, or a Path FORD does not resolve), `path`
 * (resolved against the project file's folder), `list`, `paths`, `bool`, `int` and `dict` (with its separator in a
 * project file).
 */
export const FORD_FIELDS = {
  alias: 'dict', author: 'str', author_description: 'str', author_pic: 'str', bitbucket: 'str', coloured_edges: 'bool',
  copy_subdir: 'paths', creation_date: 'str', css: 'path', dbg: 'bool', directory: 'path', display: 'list',
  doc_license: 'str', docmark: 'str', doxygen: 'bool', docmark_alt: 'str', email: 'str', encoding: 'str',
  exclude: 'list', exclude_dir: 'paths', extensions: 'list', external: 'dict', externalize: 'bool',
  extra_filetypes: 'dict', extra_mods: 'dict', extra_vartypes: 'list', facebook: 'str', favicon: 'path',
  fixed_extensions: 'list', fixed_length_limit: 'bool', force: 'bool', fpp_extensions: 'list', github: 'str',
  gitlab: 'str', gitter_sidecar: 'str', google_plus: 'str', graph: 'bool', graph_dir: 'path', graph_maxdepth: 'int',
  graph_maxnodes: 'int', hide_undoc: 'bool', html_template_dir: 'paths', incl_src: 'bool', include: 'paths',
  license: 'str', linkedin: 'str', lower: 'bool', macro: 'list', mathjax_config: 'path', max_frontpage_items: 'int',
  md_base_dir: 'path', md_extensions: 'list', media_dir: 'path', output_dir: 'path', page_dir: 'path',
  parallel: 'int', predocmark: 'str', predocmark_alt: 'str', preprocess: 'bool', preprocessor: 'str',
  print_creation_date: 'bool', privacy_policy_url: 'str', proc_internals: 'bool', project: 'str',
  project_bitbucket: 'str', project_download: 'str', project_github: 'str', project_gitlab: 'str',
  project_sourceforge: 'str', project_url: 'str', project_website: 'str', quiet: 'bool', relative: 'bool',
  revision: 'str', search: 'bool', show_proc_parent: 'bool', sort: 'str', source: 'bool', src_dir: 'paths',
  summary: 'str', terms_of_service_url: 'str', twitter: 'str', version: 'str', warn: 'bool', website: 'str',
  year: 'str',
};

/** The separator between a dict setting's key and value, one per line of a project file (OPTION_SEPARATORS). */
const SEPARATORS = { alias: '=', external: '=', extra_mods: ':', extra_filetypes: ' ' };

/** FORD 7.0.13's defaults that the import uses. */
export const FORD_DEFAULTS = {
  src_dir: ['./src'],
  extensions: ['f90', 'f95', 'f03', 'f08', 'f15'],
  fpp_extensions: ['F90', 'F95', 'F03', 'F08', 'F15', 'F', 'FOR'],
  fixed_extensions: ['f', 'for', 'F', 'FOR'],
  preprocessor: 'pcpp -D__GFORTRAN__ --passthru-comments',
};

const SITE = "the site's own layout and pages take the place of FORD's HTML theme";
const AUTHOR = "the site's own pages present the authors";
const RUN = "a FORD run option: fumadocs-fortran prints every diagnostic and runs no part of FORD's";
const FOOTER = "FORD's page footer: the site's layout has its own";

/**
 * Why each FORD setting that maps to nothing is ignored, as the From FORD guide gives it. A setting not here and not
 * in FORD_FIELDS is not FORD's.
 */
export const FORD_IGNORED = {
  author: AUTHOR,
  author_description: AUTHOR,
  author_pic: AUTHOR,
  bitbucket: AUTHOR,
  email: AUTHOR,
  facebook: AUTHOR,
  github: AUTHOR,
  gitlab: AUTHOR,
  google_plus: AUTHOR,
  linkedin: AUTHOR,
  twitter: AUTHOR,
  website: AUTHOR,
  coloured_edges: 'the graphs are Mermaid diagrams, coloured by style.css',
  graph_dir: 'the graphs are Mermaid blocks in the pages, not image files',
  show_proc_parent: 'the graphs name procedures as their pages do',
  copy_subdir: 'the files of a folder of pages, and those a page links to, are copied with the pages; copy_subdir in a '
    + "page's metadata is read",
  creation_date: FOOTER,
  print_creation_date: FOOTER,
  year: FOOTER,
  css: SITE,
  favicon: SITE,
  gitter_sidecar: SITE,
  html_template_dir: SITE,
  mathjax_config: "maths is rendered by the site's KaTeX (remark-math and rehype-katex)",
  max_frontpage_items: SITE,
  privacy_policy_url: SITE,
  terms_of_service_url: SITE,
  dbg: RUN,
  force: RUN,
  parallel: RUN,
  quiet: RUN,
  warn: RUN,
  directory: "FORD sets it to the project file's folder",
  relative: 'FORD derives it from project_url',
  doc_license: "the site's own pages state the documentation's licence",
  license: "the site's own pages state the licence (fpm.toml's license is shown on the overview)",
  doxygen: 'Doxygen comments are always read',
  encoding: 'sources are read as UTF-8, or as Latin-1 when they are not valid UTF-8',
  externalize: "modules.json is written when output.siteUrl is set",
  extra_filetypes: 'only Fortran sources are read',
  extra_vartypes: 'a declaration starts with one of Fortran\'s types',
  hide_undoc: 'undocumented entities are always listed (doctor reports them)',
  incl_src: 'output.source chooses between source blocks and links to the lines',
  lower: 'names keep the case they are written in',
  md_extensions: "Python-Markdown's extensions: the site's remark plugins take their place",
  output_dir: "the reference is MDX in the site's content folder (output.dir)",
  proc_internals: 'internal procedures are always listed with their hosts',
  project_bitbucket: 'source links take GitHub\'s form (repo.url)',
  project_download: "a link of FORD's navigation bar: the site's layout has its own",
  project_gitlab: 'source links take GitHub\'s form (repo.url)',
  project_sourceforge: 'source links take GitHub\'s form (repo.url)',
  project_url: "the reference's address comes from output.siteUrl and output.baseUrl",
  project_website: "a link of FORD's navigation bar: the site's layout has its own",
  revision: "not shown: output.project's version is",
  search: "the site's search indexes the pages (output.search sets each page's level)",
  sort: 'the entities of a page keep a fixed order',
  version: "not shown: output.project's version is (fpm.toml gives it)",
};

/** The reason for a setting FORD does not know. */
export const NOT_FORD = 'not a FORD 7.0.13 setting';

// ---------------------------------------------------------------- the project file

/**
 * A FORD project file's metadata and the rest of its text, as FORD's meta_preprocessor reads them: an optional first
 * line starting with `---`, then `key: value` lines (keys lower-cased; up to 3 blanks before a key), each followed by
 * its continuation lines (indented by 4 or more), up to the first blank line or a line starting with `---` or `...`.
 * @param {string} text
 * @returns {{ meta: Map<string, string[]>, body: string }}
 */
export function readFordFile(text) {
  const lines = String(text).replace(/^﻿/, '').split(/\r\n|\r|\n/);
  const meta = new Map();
  let i = 0;
  if (lines.length && /^-{3}/.test(lines[0])) i++;
  let key = null;
  for (; i < lines.length; i++) {
    const line = lines[i];
    if (line.trim() === '' || /^(-{3}|\.{3})/.test(line)) {
      i++;
      break;
    }
    const m = /^[ ]{0,3}([A-Za-z0-9_-]+):\s*(.*)/.exec(line);
    if (m) {
      key = m[1].toLowerCase().trim();
      if (!meta.has(key)) meta.set(key, []);
      meta.get(key).push(m[2].trim());
      continue;
    }
    const more = /^[ ]{4,}(.*)/.exec(line);
    if (more && key) {
      meta.get(key).push(more[1].trim());
      continue;
    }
    break;
  }
  return { meta, body: lines.slice(i).join('\n') };
}

/**
 * The overview's introduction from a project file's text: the lines that hold only `[TOC]` dropped, with the blank lines
 * around them, and the blank lines at its ends trimmed.
 */
export function fordIntro(body) {
  const text = String(body).split('\n').filter((l) => l.trim() !== '[TOC]').join('\n')
    .replace(/\n[ \t]*\n(?:[ \t]*\n)+/g, '\n\n').replace(/^(?:[ \t]*\n)+|\s+$/g, '');
  return text.trim() ? text : undefined;
}

// ---------------------------------------------------------------- values

const bad = (where, key, what, value) => new Error(`${where}: ${key} takes ${what}, not ${JSON.stringify(value)}`);

/**
 * A project file's values (a list of lines per key) as FORD's convert_setting converts them: one string (its lines
 * joined), a list, a boolean, an integer or a dict.
 */
function fromLines(key, type, lines, where) {
  switch (type) {
    case 'str':
    case 'path':
      return lines.join('\n');
    case 'list':
    case 'paths':
      return [...lines];
    case 'bool': {
      if (lines.length !== 1) throw bad(where, key, 'one value, true or false', lines);
      return toBool(lines[0], key, where);
    }
    case 'int': {
      if (!/^[+-]?\d+$/.test(lines[0] ?? '')) throw bad(where, key, 'an integer', lines[0]);
      return Number(lines[0]);
    }
    case 'dict':
      return toDict(lines.filter(Boolean), key, where);
    default:
      return lines;
  }
}

/** A value of `[extra.ford]`, as ProjectSettings takes it: a list setting given one value becomes a list of it. */
function fromToml(key, type, value, where) {
  switch (type) {
    case 'str':
    case 'path':
      if (typeof value !== 'string') throw bad(where, key, 'a string', value);
      return value;
    case 'list':
    case 'paths': {
      const items = Array.isArray(value) ? value : [value];
      if (items.some((x) => typeof x !== 'string')) throw bad(where, key, 'strings', value);
      return items;
    }
    case 'bool':
      return typeof value === 'boolean' ? value : toBool(value, key, where);
    case 'int':
      if (!Number.isInteger(value)) throw bad(where, key, 'an integer', value);
      return value;
    case 'dict': {
      if (Array.isArray(value)) return toDict(value.filter(Boolean), key, where);
      if (value === null || typeof value !== 'object') throw bad(where, key, 'a table', value);
      const out = {};
      for (const [k, v] of Object.entries(value)) {
        if (typeof v !== 'string') throw bad(where, `${key}.${k}`, 'a string', v);
        setOwn(out, k, v);
      }
      return out;
    }
    default:
      return value;
  }
}

/** `true` or `false`, in any case, as FORD's str_to_bool reads them. */
function toBool(value, key, where) {
  const t = String(value).toLowerCase();
  if (t === 'true') return true;
  if (t === 'false') return false;
  throw bad(where, key, 'true or false', value);
}

/** `name = value` lines (`name: url` for extra_mods), split at the first separator, as FORD's _parse_to_dict does. */
function toDict(lines, key, where) {
  const sep = SEPARATORS[key] ?? '=';
  const out = {};
  for (const line of lines) {
    if (typeof line !== 'string') throw bad(where, key, `"name ${sep} value" strings`, line);
    const at = sep === ' ' ? line.search(/\s/) : line.indexOf(sep);
    if (at < 0) throw new Error(`${where}: ${key} expects '${sep}' in ${JSON.stringify(line)}`);
    setOwn(out, line.slice(0, at).trim(), line.slice(at + sep.length).trim());
  }
  return out;
}

/**
 * FORD's settings, converted: from a project file's metadata (`meta`, a list of lines per key) or from
 * `[extra.ford]` (`toml`). The values of the settings that map to nothing (FORD_IGNORED) are kept as they are, unread,
 * and the settings FORD does not know are kept apart.
 * @returns {{ settings: Map<string, unknown>, unknown: string[] }}
 */
export function fordSettings({ meta, toml }, where) {
  const settings = new Map();
  const unknown = [];
  const entries = meta ? [...meta] : Object.entries(toml ?? {});
  for (const [key, value] of entries) {
    const type = Object.hasOwn(FORD_FIELDS, key) ? FORD_FIELDS[key] : null;
    if (!type) unknown.push(key);
    else if (Object.hasOwn(FORD_IGNORED, key)) settings.set(key, value);
    else settings.set(key, meta ? fromLines(key, type, value, where) : fromToml(key, type, value, where));
  }
  return { settings, unknown };
}

// ---------------------------------------------------------------- the preprocessor

/**
 * What a FORD `preprocessor` command is: `fypp` (fypp, or a Python running it), `cpp` (cpp, pcpp, gcc -E or
 * gfortran -E: the built-in cpp stands in for it) or `command` (any other, run as cpp.command).
 * @param {string} command
 */
export function preprocessorKind(command) {
  const argv = String(command).trim().split(/\s+/).filter(Boolean);
  const name = (a) => path.basename(a ?? '').toLowerCase();
  const prog = name(argv[0]).replace(/-\d+(?:\.\d+)*$/, '');
  if (argv.slice(0, 3).some((a) => /^fypp(?:\.py)?$/.test(name(a)))) return { kind: 'fypp', argv, prog };
  if (prog === 'cpp' || prog === 'pcpp' || ((prog === 'gcc' || prog === 'gfortran') && argv.includes('-E'))) {
    return { kind: 'cpp', argv, prog };
  }
  return { kind: 'command', argv, prog };
}

/** The -D, -U and -I of a preprocessor's arguments, in order: `{ macros, includes }` (an -U gives `false`). */
export function foldFlags(argv) {
  const macros = {};
  const includes = [];
  const define = (spec) => {
    const eq = spec.indexOf('=');
    if (eq < 0) setOwn(macros, spec, true);
    else setOwn(macros, spec.slice(0, eq), spec.slice(eq + 1));
  };
  for (let i = 1; i < argv.length; i++) {
    const a = argv[i];
    if ((a === '-D' || a === '-U' || a === '-I') && i + 1 < argv.length) {
      const v = argv[++i];
      if (a === '-D') define(v);
      else if (a === '-U') setOwn(macros, v, false);
      else includes.push(v);
    } else if (a.startsWith('-D') && a.length > 2) define(a.slice(2));
    else if (a.startsWith('-U') && a.length > 2 && a !== '-undef') setOwn(macros, a.slice(2), false);
    else if (a.startsWith('-I') && a.length > 2) includes.push(a.slice(2));
  }
  return { macros, includes };
}

// ---------------------------------------------------------------- the layer

const isUrl = (s) => /^[a-z][a-z0-9+.-]*:\/\//i.test(s);

/** `$NAME` and `${NAME}` from the environment, as Python's os.path.expandvars expands them (unknown ones stay). */
function expandVars(p) {
  return String(p).replace(/\$(\w+)|\$\{([^}]+)\}/g, (m, a, b) => process.env[a ?? b] ?? m);
}

const toPosix = (p) => p.split(path.sep).join('/');

/**
 * An `exclude` pattern of FORD's as a glob of `sources.exclude` (relative to the root, `*` within a folder and `**`
 * across them): FORD matches it with fnmatch, whose `*` crosses folders, against the file's path relative to where FORD
 * runs (taken as the project file's folder), after making a pattern that is no file, whose folder is not a source
 * folder's name and that has no `*` into `**` + `/` + the pattern.
 */
function excludeGlob(pattern, { dir, root, srcNames }) {
  const p = toPosix(String(pattern).trim()).replace(/^\.\//, '');
  if (!p) return null;
  if (!p.includes('/')) return p;
  const parent = path.posix.basename(path.posix.dirname(p));
  if (!p.includes('*') && !fs.existsSync(path.resolve(dir, p)) && !srcNames.includes(parent)) return `**/${p}`;
  if (p.startsWith('*')) return p.replace(/\*+/g, '**');
  const rel = toPosix(path.relative(root, path.resolve(dir, p)));
  return rel.replace(/\*+/g, '**');
}

/** A FORD macro, `NAME` or `NAME=VALUE`, into `macros`. */
function addMacro(macros, spec) {
  const s = String(spec).trim();
  if (!s) return;
  const eq = s.indexOf('=');
  if (eq < 0) setOwn(macros, s, true);
  else setOwn(macros, s.slice(0, eq), s.slice(eq + 1));
}

/**
 * FORD's settings as a layer of the configuration, every path absolute.
 * @param {Map<string, unknown>} settings from fordSettings
 * @param {{ dir: string, root: string, file: string, unknown?: string[], body?: string }} where `dir`: the folder FORD's
 *   paths are against (the project file's); `file`: the file named in `ignored` and the warnings
 * @returns {{ layer: object, ignored: Array<{ file: string, key: string, reason: string }>, warnings: string[] }}
 */
export function fordLayer(settings, { dir, root, file, unknown = [], body }) {
  const has = (k) => settings.has(k);
  const get = (k) => settings.get(k);
  const abs = (p) => path.resolve(dir, expandVars(p));
  const layer = {};
  const sources = {};
  const cpp = {};
  const docs = {};
  const output = {};
  const pages = {};
  const ignored = [];
  const warnings = [];
  const name = path.basename(file);

  if (has('project')) output.title = get('project');
  if (has('summary')) output.description = get('summary');
  if (has('project_github')) layer.repo = { url: get('project_github') };

  // the sources: src_dir (default ./src), exclude and exclude_dir
  const srcDirs = (has('src_dir') ? get('src_dir') : FORD_DEFAULTS.src_dir).map(abs);
  sources.dirs = srcDirs;
  const srcNames = srcDirs.map((d) => path.basename(d));
  const exclude = [];
  for (const p of has('exclude') ? get('exclude') : []) {
    const g = excludeGlob(p, { dir, root, srcNames });
    if (g) exclude.push(g);
  }
  for (const d of has('exclude_dir') ? get('exclude_dir') : []) {
    const rel = toPosix(path.relative(root, abs(d)));
    exclude.push(rel ? `${rel}/**` : '**');
  }
  if (exclude.length) sources.exclude = exclude;

  // extensions: FORD reads extensions, fpp_extensions and fixed_extensions (ProjectSettings.__post_init__ joins the
  // first two; find_all_files adds the third)
  const exts = (k) => (has(k) ? get(k) : FORD_DEFAULTS[k]).map((e) => String(e).replace(/^\./, ''));
  if (has('extensions') || has('fpp_extensions') || has('fixed_extensions')) {
    sources.extensions = [...new Set([...exts('extensions'), ...exts('fpp_extensions'), ...exts('fixed_extensions')])];
  }
  if (has('fixed_extensions')) sources.fixedExtensions = exts('fixed_extensions');
  if (has('fixed_length_limit')) sources.fixedLength = get('fixed_length_limit') ? 72 : 0;

  // the preprocessor: FORD runs `preprocessor` with -D for each macro and -I for each include folder on the files
  // whose extension is in fpp_extensions (FortranReader); with preprocess: false, on none
  const macros = {};
  const includeDirs = has('include') ? get('include').map(abs) : [];
  const preprocess = has('preprocess') ? get('preprocess') : true;
  const pre = preprocessorKind(has('preprocessor') ? get('preprocessor') : FORD_DEFAULTS.preprocessor);
  if (preprocess) {
    // its own -D, -U and -I, before those of macro and include, as on FORD's command line
    const folded = foldFlags(pre.argv);
    for (const [k, v] of Object.entries(folded.macros)) setOwn(macros, k, v);
    includeDirs.unshift(...folded.includes.map(abs));
    // gfortran -E defines __GFORTRAN__ itself; FORD's default command defines it with -D
    if (pre.kind === 'cpp' && pre.prog === 'gfortran' && !Object.hasOwn(macros, '__GFORTRAN__')) {
      setOwn(macros, '__GFORTRAN__', true);
    }
  } else cpp.keepAllBranches = true;
  for (const m of has('macro') ? get('macro') : []) addMacro(macros, m);
  if (Object.keys(macros).length) cpp.macros = macros;
  if (includeDirs.length) cpp.includeDirs = [...new Set(includeDirs)];
  const forCommand = [
    ...(has('macro') ? get('macro') : []).map((m) => String(m).trim()).filter(Boolean).map((m) => `-D${m}`),
    ...(has('include') ? get('include') : []).map((d) => `-I${abs(d)}`),
  ];
  if (preprocess && pre.kind === 'fypp') {
    layer.fypp = { command: [...pre.argv, ...forCommand], extensions: exts('fpp_extensions') };
  } else if (preprocess && pre.kind === 'command') {
    cpp.command = [...pre.argv, ...forCommand];
    warnings.push(`${name}: preprocessor: FORD runs ${pre.argv[0]} on the files whose extension is in fpp_extensions; `
      + 'fumadocs-fortran runs it, as cpp.command, on the files with preprocessor directives, and reads the line '
      + 'markers of its output');
  }
  if (preprocess && pre.kind !== 'fypp' && has('fpp_extensions')) {
    warnings.push(`${name}: fpp_extensions: FORD preprocesses only the files with these extensions and keeps every #if `
      + 'branch of the others; fumadocs-fortran evaluates the #if branches of every file');
  }

  // doc comments
  const marks = {};
  for (const [ford, ours] of [['docmark', 'docmark'], ['predocmark', 'predocmark'], ['docmark_alt', 'docmarkAlt'],
    ['predocmark_alt', 'predocmarkAlt']]) {
    if (!has(ford)) continue;
    const mark = get(ford);
    if (mark.length > 1) {
      warnings.push(`${name}: ${ford}: a mark is one character; ${JSON.stringify(mark)} is left out`);
      continue;
    }
    marks[ours] = mark;
  }
  if (Object.keys(marks).length) docs.marks = marks;
  if (has('alias')) docs.aliases = get('alias');
  docs.includeRoot = has('md_base_dir') ? abs(get('md_base_dir')) : dir;

  // what the pages show
  if (has('display')) {
    const levels = get('display').map((x) => String(x).toLowerCase());
    const known = levels.filter((x) => ['public', 'protected', 'private'].includes(x));
    for (const x of levels) {
      if (!known.includes(x)) warnings.push(`${name}: display: ${x} is not an access level; left out`);
    }
    if (known.length) output.display = [...new Set(known)];
  }
  if (has('source')) output.source = get('source') ? 'embed' : 'link';
  if (has('graph') || has('graph_maxdepth') || has('graph_maxnodes')) {
    if (has('graph') && get('graph') === false) output.graphs = 'none';
    else {
      const g = {};
      if (has('graph_maxdepth')) g.depth = get('graph_maxdepth');
      if (has('graph_maxnodes')) g.maxNodes = get('graph_maxnodes');
      output.graphs = Object.keys(g).length ? g : 'mermaid';
    }
  }

  // pages, external projects and modules
  if (has('page_dir')) pages.dir = abs(get('page_dir'));
  if (has('media_dir')) pages.media = abs(get('media_dir'));
  if (has('extra_mods')) layer.extraMods = get('extra_mods');
  if (has('external')) {
    const ext = {};
    for (const [k, v] of Object.entries(get('external'))) setOwn(ext, k, isUrl(v) ? v : abs(v));
    layer.external = ext;
  }
  if (body !== undefined) {
    const intro = fordIntro(body);
    if (intro) output.intro = intro;
  }

  for (const [k, v] of [['sources', sources], ['cpp', cpp], ['docs', docs], ['output', output], ['pages', pages]]) {
    if (Object.keys(v).length) layer[k] = v;
  }
  for (const key of settings.keys()) {
    if (Object.hasOwn(FORD_IGNORED, key)) ignored.push({ file, key, reason: FORD_IGNORED[key] });
  }
  for (const key of unknown) ignored.push({ file, key, reason: NOT_FORD });
  return { layer, ignored, warnings };
}
