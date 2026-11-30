// fpm.toml as a layer of the configuration: the package's name, description and the facts the overview shows, its
// library's folders, its source form, its cpp macros, and its metapackages as badges.

import fs from 'node:fs';
import path from 'node:path';
import { setOwn } from './merge.js';

/** fpm's metapackages, and the FortranBadge kind each gives (the others are shown as written). */
export const METAPACKAGES = {
  openmp: 'omp', mpi: 'mpi', blas: 'blas', stdlib: 'stdlib', minpack: 'minpack', hdf5: 'hdf5', netcdf: 'netcdf',
};

const isDir = (p) => {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
};

const strings = (v) => (Array.isArray(v) ? v : v === undefined ? [] : [v]).filter((x) => typeof x === 'string');

/**
 * The version fpm reads: the manifest's string, or, when it names a file of the package (`version = "VERSION"`), that
 * file's first line.
 */
function packageVersion(version, root) {
  if (typeof version !== 'string') return undefined;
  if (/^\d/.test(version)) return version;
  try {
    const text = fs.readFileSync(path.resolve(root, version), 'utf8').split(/\r?\n/)[0].trim();
    if (text) return text;
  } catch {
    // not a file: the version as written
  }
  return version;
}

/**
 * fpm.toml's layer, every path absolute.
 * @param {Record<string, any>} manifest the parsed fpm.toml
 * @param {{ root: string, file: string }} where
 * @returns {{ layer: object, ignored: Array<{ file: string, key: string, reason: string }>, warnings: string[] }}
 */
export function fpmLayer(manifest, { root, file }) {
  const layer = {};
  const output = {};
  const sources = {};
  const cpp = {};
  const ignored = [];
  const warnings = [];
  const m = manifest ?? {};

  if (typeof m.name === 'string') output.title = m.name;
  if (typeof m.description === 'string') output.description = m.description;
  const version = packageVersion(m.version, root);
  const project = {};
  if (version) project.version = version;
  if (typeof m.license === 'string') project.license = m.license;
  if (strings(m.author).length) project.authors = strings(m.author);
  if (strings(m.maintainer).length) project.maintainers = strings(m.maintainer);
  if (typeof m.copyright === 'string') project.copyright = m.copyright;
  const badges = [];
  for (const [dep, spec] of Object.entries(m.dependencies ?? {})) {
    if (Object.hasOwn(METAPACKAGES, dep) && spec === '*') badges.push(METAPACKAGES[dep]);
  }
  if (badges.length) project.badges = badges;
  if (Object.keys(project).length) output.project = project;

  // the library: source-dir (fpm's default src) and include-dir (default include), where they exist
  const lib = m.library && typeof m.library === 'object' ? m.library : {};
  const srcDirs = strings(lib['source-dir']);
  if (srcDirs.length) sources.dirs = srcDirs.map((d) => path.resolve(root, d));
  else if (isDir(path.join(root, 'src'))) sources.dirs = [path.join(root, 'src')];
  const incDirs = strings(lib['include-dir']);
  if (incDirs.length) cpp.includeDirs = incDirs.map((d) => path.resolve(root, d));
  else if (isDir(path.join(root, 'include'))) cpp.includeDirs = [path.join(root, 'include')];

  const form = m.fortran?.['source-form'];
  if (form === 'free' || form === 'fixed') sources.form = form;

  // [preprocess.cpp] macros: NAME or NAME=VALUE, where {version} is the package's version
  const pre = m.preprocess && typeof m.preprocess === 'object' ? m.preprocess : {};
  for (const [name, table] of Object.entries(pre)) {
    if (name !== 'cpp') {
      ignored.push({ file, key: `preprocess.${name}`, reason: 'fumadocs-fortran reads fpm\'s cpp settings only; give '
        + 'fypp.command or cpp.command' });
      continue;
    }
    for (const key of Object.keys(table ?? {})) {
      if (key === 'macros') continue;
      ignored.push({ file, key: `preprocess.cpp.${key}`, reason: 'the built-in cpp reads every file with '
        + 'preprocessor directives' });
    }
    const macros = {};
    for (const spec of strings(table?.macros)) {
      const s = spec.replaceAll('{version}', version ?? '');
      const eq = s.indexOf('=');
      if (eq < 0) setOwn(macros, s.trim(), true);
      else setOwn(macros, s.slice(0, eq).trim(), s.slice(eq + 1));
    }
    if (Object.keys(macros).length) cpp.macros = macros;
  }

  for (const [k, v] of [['output', output], ['sources', sources], ['cpp', cpp]]) {
    if (Object.keys(v).length) layer[k] = v;
  }
  return { layer, ignored, warnings };
}
