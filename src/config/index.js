// The configuration: defineConfig, loadConfig, which finds the config file and merges its layers (the command line,
// the config file, fpm.toml's [extra.fumadocs-fortran], FORD's settings, fpm.toml itself and the defaults), and
// flatten, which turns the merged configuration into generate()'s options.

import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { linkProviders, wrappersOf } from '../emit/library.js';
import { KEYS, KEY, GROUPS, defaults, getPath } from './defaults.js';
import { deepMerge, mergeLayers, isPlain, clone, setOwn } from './merge.js';
import { parseToml, TomlError } from './toml.js';
import { fpmLayer } from './fpm.js';
import { readFordFile, fordSettings, fordLayer } from './ford.js';

export { KEYS } from './defaults.js';

/** The names a config file is found by, in each folder from the working folder up to the repository's root. */
export const CONFIG_FILES = ['fumadocs-fortran.config.mjs', 'fumadocs-fortran.config.js'];

/**
 * The codes of the errors loadConfig throws, each a setup error (exit 2): a named config file or FORD project file that
 * is missing, a config file that cannot be imported, an unknown key, a bad value, and a TOML or FORD file that cannot
 * be read.
 */
export const CONFIG_ERRORS = new Set(['config-missing', 'ford-missing', 'config-import', 'config-key', 'config-value',
  'config-toml', 'config-ford']);

/** An error of the configuration, with its code (one of CONFIG_ERRORS). */
export class ConfigError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'ConfigError';
    this.code = code;
  }
}

/** Returns its argument: for a config file in a folder that can import the package, which then has its types. */
export function defineConfig(config) {
  return config;
}

// ---------------------------------------------------------------- checking a layer

const show = (v) => (typeof v === 'string' ? JSON.stringify(v) : typeof v === 'function' ? 'a function'
  : JSON.stringify(v) ?? String(v));
const or = (xs) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} or ${xs.at(-1)}` : xs.join(''));
const isStrings = (v) => Array.isArray(v) && v.every((x) => typeof x === 'string');
const isRecord = (v, ok) => isPlain(v) && Object.values(v).every(ok);
const MARKS = ['docmark', 'predocmark', 'docmarkAlt', 'predocmarkAlt', 'postmark'];
const PROJECT = { version: 'string', license: 'string', authors: 'strings', maintainers: 'strings',
  copyright: 'string', badges: 'strings' };

/** Throws a ConfigError when `v` is no value of the key `row`. */
function checkValue(row, v, where) {
  const fail = (what) => {
    throw new ConfigError('config-value', `${where}: ${row.key} takes ${what}, not ${show(v)}`);
  };
  const keysOf = (allowed) => {
    const extra = Object.keys(v).find((k) => !allowed.includes(k));
    if (extra !== undefined) {
      throw new ConfigError('config-key', `${where}: unknown key ${row.key}.${extra}; the keys of ${row.key} are `
        + `${or(allowed)}`);
    }
  };
  switch (row.key) {
    case 'sources.fixedLength':
      if (!row.choices.includes(v)) fail(or(row.choices.map(String)));
      return;
    case 'output.display':
      if (!isStrings(v) || !v.length || v.some((x) => !row.choices.includes(x))) {
        fail(`a list of ${or(row.choices)}`);
      }
      return;
    case 'output.sourceMaxLines':
      if (typeof v !== 'number' || !(v >= 0)) fail('a number of lines');
      return;
    case 'output.graphs':
      if (typeof v === 'boolean' || row.choices.includes(v)) return;
      if (!isPlain(v)) fail(`${or(row.choices)}, true, false or { depth, maxNodes, calls }`);
      keysOf(['depth', 'maxNodes', 'calls']);
      if (v.depth !== undefined && !(Number.isInteger(v.depth) && v.depth >= 0)) fail('a depth that is a whole number');
      if (v.maxNodes !== undefined && !(Number.isInteger(v.maxNodes) && v.maxNodes > 0)) {
        fail('a maxNodes that is a whole number');
      }
      if (v.calls !== undefined && typeof v.calls !== 'boolean') fail('calls: true or false');
      return;
    case 'output.split':
      if (v === false) return;
      if (!isPlain(v)) fail('false or { maxBytes }');
      keysOf(['maxBytes']);
      if (v.maxBytes !== undefined && !(Number.isInteger(v.maxBytes) && v.maxBytes > 0)) {
        fail('a maxBytes that is a number of bytes');
      }
      return;
    case 'output.project':
      if (!isPlain(v)) fail('an object');
      keysOf(Object.keys(PROJECT));
      for (const [k, t] of Object.entries(PROJECT)) {
        if (v[k] !== undefined && !(t === 'string' ? typeof v[k] === 'string' : isStrings(v[k]))) {
          fail(`a ${k} that is ${t === 'string' ? 'a string' : 'a list of strings'}`);
        }
      }
      return;
    case 'docs.marks':
      if (!isPlain(v)) fail(`an object of ${or(MARKS)}`);
      keysOf(MARKS);
      if (Object.values(v).some((m) => typeof m !== 'string' || [...m].length > 1)) {
        fail('marks of one character each, or an empty string to switch one off');
      }
      return;
    case 'hpc.links':
      try {
        linkProviders(v, `${where}: hpc.links`);
      } catch (e) {
        throw new ConfigError('config-value', e.message);
      }
      return;
    case 'hpc.wrappers':
      try {
        wrappersOf(v);
      } catch (e) {
        throw new ConfigError('config-value', `${where}: ${e.message}`);
      }
      return;
    default:
  }
  switch (row.type) {
    case 'string':
      if (typeof v !== 'string') fail('a string');
      return;
    case 'string[]':
      if (!isStrings(v)) fail('a list of strings');
      return;
    case 'boolean':
      if (typeof v !== 'boolean') fail('true or false');
      return;
    case 'number':
      if (typeof v !== 'number' || Number.isNaN(v)) fail('a number');
      return;
    case 'string[] | string':
      if (!(typeof v === 'string' ? v.trim() : isStrings(v) && v.length)) fail('a command, as a string or a list');
      return;
    case 'Record<string, string>':
      if (!isRecord(v, (x) => typeof x === 'string')) fail('an object of strings');
      return;
    case 'Record<string, string | number | boolean>':
      if (!isRecord(v, (x) => ['string', 'number', 'boolean'].includes(typeof x))) {
        fail('an object of strings, numbers and booleans');
      }
      return;
    default:
      if (row.choices && !row.choices.includes(v)) fail(or(row.choices));
  }
}

/**
 * A layer checked and copied: its keys and values. An unknown key throws, or, with `ignore`, is left out and listed
 * there. `cli`: the layer of the command line, which may name the config file.
 */
function checkLayer(layer, { where, ignore = null, cli = false }) {
  if (!isPlain(layer)) throw new ConfigError('config-value', `${where}: the configuration is not an object`);
  const out = {};
  const unknown = (key, why) => {
    if (ignore) {
      ignore.push({ key, reason: why ?? 'not a key of the configuration' });
      return;
    }
    throw new ConfigError('config-key', `${where}: unknown key ${key}${why ? ` (${why})` : ''}`);
  };
  const take = (key, value) => {
    const row = KEY.get(key);
    if (!row || (row.cliOnly && !cli)) {
      unknown(key, row?.cliOnly ? 'the command line names the config file' : null);
      return;
    }
    if (value === undefined) return;
    checkValue(row, value, where);
    const parts = key.split('.');
    if (parts.length === 1) setOwn(out, key, clone(value));
    else {
      if (!Object.hasOwn(out, parts[0])) out[parts[0]] = {};
      setOwn(out[parts[0]], parts[1], clone(value));
    }
  };
  for (const [k, v] of Object.entries(layer)) {
    if (GROUPS.includes(k)) {
      if (v === undefined) continue;
      if (!isPlain(v)) throw new ConfigError('config-value', `${where}: ${k} takes an object, not ${show(v)}`);
      for (const [s, x] of Object.entries(v)) take(`${k}.${s}`, x);
    } else take(k, v);
  }
  return out;
}

// ---------------------------------------------------------------- paths

const isUrl = (s) => /^[a-z][a-z0-9+.-]*:\/\//i.test(s);
const toPosix = (p) => p.split(path.sep).join('/');

/**
 * A layer's paths made absolute against `base`, and its exclude globs made relative to `root` (a glob without a folder,
 * or one starting with `*`, matches at any depth and stays as it is).
 */
function resolveLayer(layer, base, root) {
  const out = clone(layer);
  const abs = (p) => path.resolve(base, p);
  for (const row of KEYS) {
    if (!row.path || row.key === 'root') continue;
    const [g, k] = row.key.includes('.') ? row.key.split('.') : [null, row.key];
    const holder = g ? out[g] : out;
    if (!holder || holder[k] === undefined) continue;
    holder[k] = Array.isArray(holder[k]) ? holder[k].map(abs) : abs(holder[k]);
  }
  if (out.sources?.exclude && base !== root) {
    out.sources.exclude = out.sources.exclude.map((g) => (!g.includes('/') || g.startsWith('*') ? g
      : toPosix(path.relative(root, path.resolve(base, g)))));
  }
  if (out.external) {
    for (const [k, v] of Object.entries(out.external)) setOwn(out.external, k, isUrl(v) ? v : abs(v));
  }
  return out;
}

// ---------------------------------------------------------------- files

const isFile = (p) => {
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
};

/** A path for a message: relative to the working folder when it is under it. */
function shown(file, cwd) {
  const rel = path.relative(cwd, file);
  return rel && !rel.startsWith('..') && !path.isAbsolute(rel) ? rel : file;
}

/**
 * The config file of the working folder or the nearest folder above it, up to the repository's root (a folder holding
 * `.git`, a folder or a worktree's file); null when there is none.
 */
export function findConfig(cwd = process.cwd()) {
  for (let dir = path.resolve(cwd); ;) {
    for (const name of CONFIG_FILES) {
      const file = path.join(dir, name);
      if (isFile(file)) return file;
    }
    if (fs.existsSync(path.join(dir, '.git'))) return null;
    const up = path.dirname(dir);
    if (up === dir) return null;
    dir = up;
  }
}

/**
 * A config file's default export, imported again when the file's bytes have changed (generate --watch reloads it): the
 * import is keyed on a hash of them, not on the file's time, which a file system with coarse times (1 or 2 s) leaves
 * unchanged by two saves within that time.
 */
async function importConfig(file, where) {
  let mod;
  try {
    const url = pathToFileURL(file);
    url.searchParams.set('sha1', createHash('sha1').update(fs.readFileSync(file)).digest('hex'));
    mod = await import(url.href);
  } catch (e) {
    throw new ConfigError('config-import', `${where}: ${String(e?.message ?? e).split('\n')[0]}`);
  }
  if (!isPlain(mod.default)) {
    throw new ConfigError('config-import', `${where}: export the configuration as its default export, an object `
      + '(export default { … })');
  }
  return mod.default;
}

// ---------------------------------------------------------------- loadConfig

/** The command line's keys whose lists add to those of the layers below it (its repeatable lists). */
const ADDING = KEYS.filter((k) => k.repeat && k.type === 'string[]').map((k) => k.key);

/**
 * Reads the configuration and merges its layers, highest first: `cli` (its paths against `cwd`); the config file
 * (`config`, against `cwd`, or the one findConfig finds); `[extra.fumadocs-fortran]` of the root's `fpm.toml`;
 * `[extra.ford]` of `fpm.toml`, or else the FORD project file (`ford`, against `cwd`, or the configuration's `ford`),
 * as FORD 7.0.13 chooses between them (load_settings in ford/__init__.py reads `[extra.ford]` through
 * load_toml_settings in ford/settings.py, and the project file's metadata only when `fpm.toml` has no `[extra.ford]`);
 * `fpm.toml` itself; the defaults. Objects merge key by key, and arrays replace, except that the command line's
 * repeatable lists (`sources.exclude`, `cpp.includeDirs`) add to those below them.
 * @param {{ cwd?: string, config?: string, ford?: string, cli?: object }} [options]
 */
export async function loadConfig({ cwd = process.cwd(), config, ford, cli } = {}) {
  cwd = path.resolve(cwd);
  const files = {};
  const ignored = [];
  const warnings = [];

  // the command line
  const cliChecked = cli ? checkLayer(cli, { where: 'the command line', cli: true }) : {};
  const named = config ?? cliChecked.config;
  delete cliChecked.config;
  const cliRoot = cliChecked.root !== undefined ? path.resolve(cwd, cliChecked.root) : undefined;

  // the config file
  let configFile = null;
  let fileLayer = {};
  if (named !== undefined) {
    configFile = path.resolve(cwd, named);
    if (!isFile(configFile)) throw new ConfigError('config-missing', `config file not found: ${named}`);
  } else configFile = findConfig(cwd);
  if (configFile) {
    files.config = configFile;
    const where = shown(configFile, cwd);
    fileLayer = checkLayer(await importConfig(configFile, where), { where });
  }
  const root = cliRoot ?? (configFile ? path.resolve(path.dirname(configFile), fileLayer.root ?? '.') : cwd);
  delete fileLayer.root;
  delete cliChecked.root;
  const configLayer = resolveLayer(fileLayer, root, root);
  const cliLayer = resolveLayer(cliChecked, cwd, root);

  // fpm.toml at the root: [extra.fumadocs-fortran], [extra.ford] and the manifest itself
  const fpmFile = path.join(root, 'fpm.toml');
  let manifest = null;
  if (isFile(fpmFile)) {
    files.fpm = fpmFile;
    try {
      manifest = parseToml(fs.readFileSync(fpmFile, 'utf8'), shown(fpmFile, cwd));
    } catch (e) {
      throw new ConfigError('config-toml', e instanceof TomlError ? e.message : `${shown(fpmFile, cwd)}: ${e.message}`);
    }
  }
  const extra = isPlain(manifest?.extra) ? manifest.extra : {};
  let extraLayer = {};
  if (extra['fumadocs-fortran'] !== undefined) {
    const skipped = [];
    const where = `${shown(fpmFile, cwd)} [extra.fumadocs-fortran]`;
    const checked = checkLayer(extra['fumadocs-fortran'], { where, ignore: skipped });
    if (checked.root !== undefined) {
      skipped.push({ key: 'root', reason: 'the root is the folder that holds fpm.toml' });
      delete checked.root;
    }
    for (const s of skipped) ignored.push({ file: fpmFile, key: `extra.fumadocs-fortran.${s.key}`, reason: s.reason });
    extraLayer = resolveLayer(checked, root, root);
  }

  // FORD: [extra.ford], else the project file named
  const fordFile = ford !== undefined ? path.resolve(cwd, ford)
    : cliLayer.ford ?? configLayer.ford ?? extraLayer.ford;
  let fordText = null;
  if (fordFile !== undefined) {
    if (!isFile(fordFile)) throw new ConfigError('ford-missing', `FORD project file not found: ${shown(fordFile, cwd)}`);
    files.ford = fordFile;
    fordText = fs.readFileSync(fordFile, 'utf8');
  }
  let fordPart = null;
  const fordError = (e) => new ConfigError('config-ford', e.message);
  if (extra.ford !== undefined) {
    const where = `${shown(fpmFile, cwd)} [extra.ford]`;
    if (!isPlain(extra.ford)) throw new ConfigError('config-ford', `${where}: a table of FORD's settings`);
    try {
      const { settings, unknown } = fordSettings({ toml: extra.ford }, where);
      const body = fordText === null ? undefined : readFordFile(fordText).body;
      fordPart = fordLayer(settings, { dir: root, root, file: fpmFile, unknown, body });
    } catch (e) {
      throw e instanceof ConfigError ? e : fordError(e);
    }
    for (const x of fordPart.ignored) x.key = `extra.ford.${x.key}`;
    if (fordText !== null && readFordFile(fordText).meta.size) {
      warnings.push(`${shown(fordFile, cwd)}: its settings are not read, as fpm.toml has [extra.ford], which FORD `
        + '7.0.13 reads instead');
    }
  } else if (fordText !== null) {
    const where = shown(fordFile, cwd);
    try {
      const { meta, body } = readFordFile(fordText);
      const { settings, unknown } = fordSettings({ meta }, where);
      fordPart = fordLayer(settings, { dir: path.dirname(fordFile), root, file: fordFile, unknown, body });
    } catch (e) {
      throw e instanceof ConfigError ? e : fordError(e);
    }
  }
  if (fordPart) {
    ignored.push(...fordPart.ignored);
    warnings.push(...fordPart.warnings);
  }
  const fpmPart = manifest ? fpmLayer(manifest, { root, file: fpmFile }) : null;
  if (fpmPart) {
    ignored.push(...fpmPart.ignored);
    warnings.push(...fpmPart.warnings);
  }

  // the layers, lowest first; the command line's lists add
  const base = resolveLayer(defaults(), root, root);
  const lower = mergeLayers([base, fpmPart?.layer, fordPart?.layer, extraLayer, configLayer]);
  const merged = deepMerge(lower, cliLayer, { adding: ADDING });
  merged.root = root;
  if (fordFile !== undefined) merged.ford = fordFile;
  else delete merged.ford;

  const out = merged.output ?? {};
  const resolved = {
    generate: flatten(merged),
    mode: out.mode ?? 'commit',
    strict: merged.strict === true,
    external: merged.external ?? {},
    extraMods: merged.extraMods ?? {},
    files,
    ignored,
    warnings,
  };
  if (merged.pages?.dir || merged.pages?.media) resolved.pages = pagesOf(merged.pages);
  if (out.public !== undefined) resolved.publicDir = out.public;
  if (out.siteUrl !== undefined) resolved.siteUrl = out.siteUrl;
  return resolved;
}

/** FORD's page_dir and media_dir, with the folder and URL the pages go to. */
const pagesOf = (p) => ({ ...(p.dir ? { dir: p.dir } : {}), out: p.out, baseUrl: p.baseUrl,
  ...(p.media ? { media: p.media } : {}) });

// ---------------------------------------------------------------- flatten

/** `output.graphs` as generate() takes it: mermaid → true, none → false, units → { calls: false }. */
function graphsOption(g) {
  if (g === undefined) return undefined;
  if (g === 'mermaid') return true;
  if (g === 'none') return false;
  if (g === 'units') return { calls: false };
  return clone(g);
}

/** The groups whose keys stay together, as objects of generate()'s options; the other groups' keys stand alone. */
const NESTED = new Set(['cpp', 'fypp', 'hpc', 'repo', 'pages']);
/** The keys whose option has another name. */
const RENAMED = { 'sources.dirs': 'sources', 'output.dir': 'out' };
/** The keys that are no option of generate(): the files to read and how the command line reports. */
const NOT_OPTIONS = new Set(['ford', 'config', 'strict', 'output.mode']);

/**
 * A configuration as generate()'s flat options, key by key of KEYS: each key becomes the option of its own name
 * (`output.title` → `title`, `docs.marks` → `marks`, `docs.includeRoot` → `includeRoot`), except `sources.dirs` →
 * `sources` and `output.dir` → `out`, and `output.graphs` as generate() takes it (`units` → `{ calls: false }`). The
 * keys of `cpp`, `fypp` (with a command), `hpc`, `repo` (with a URL) and `pages` (with a folder of pages or of media)
 * stay objects; `ford`, `strict` and `output.mode` are no options of generate(). Values are copied; paths stay as
 * they are.
 * @param {object} config
 * @returns {object}
 */
export function flatten(config) {
  const o = {};
  for (const row of KEYS) {
    if (NOT_OPTIONS.has(row.key)) continue;
    const v = getPath(config ?? {}, row.key);
    if (v === undefined) continue;
    const [group, key] = row.key.split('.');
    if (key === undefined) o[group] = clone(v);
    else if (NESTED.has(group)) (o[group] ??= {})[key] = clone(v);
    else o[RENAMED[row.key] ?? key] = row.key === 'output.graphs' ? graphsOption(v) : clone(v);
  }
  if (o.fypp && o.fypp.command === undefined) delete o.fypp;
  if (o.repo && o.repo.url === undefined) delete o.repo;
  if (o.pages && o.pages.dir === undefined && o.pages.media === undefined) delete o.pages;
  return o;
}
