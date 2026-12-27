// init's writing (SPEC §2.4, §1.4): the plan of the config file, from what init detected; the config file's text, an
// `export default {…}` with a JSDoc @type and no import; the lines init adds to .gitignore files and, in prebuild mode,
// the scripts it adds to the site's package.json; and what it says about FORD's settings. It edits no TypeScript:
// src/init/edits.js gives the edits to the site's files, which init prints.

import fs from 'node:fs';
import path from 'node:path';
import { isPlain } from '../config/merge.js';
import { preprocessorKind } from '../config/ford.js';
import { MANIFEST, OutputError } from '../emit/generate.js';
import { toPosix } from '../source/files.js';
import { HPC_GUARDS, LARGE_LINES, fordPreprocessing, readFile } from './detect.js';

/** The config file init writes into the top folder. */
export const CONFIG_FILE = 'fumadocs-fortran.config.mjs';

/** The folder of fumadocs-fortran's cache under the root (external projects' modules.json), which git ignores. */
export const CACHE_ENTRY = '.fumadocs-fortran-cache/';

/** A number as init writes it: 1,234,567. */
export const number = (n) => n.toLocaleString('en-GB');

const plural = (n, one, many = `${one}s`) => `${number(n)} ${n === 1 ? one : many}`;
const and = (xs) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}` : xs.join(''));
const strings = (v) => (Array.isArray(v) ? v : v === undefined ? [] : [v]).filter((x) => typeof x === 'string');

const isDir = (p) => {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
};

/** Whether a folder holds nothing, or fumadocs-fortran's own output (its manifest): one the generator may write. */
function freeFolder(dir) {
  if (!isDir(dir)) return true;
  if (fs.existsSync(path.join(dir, MANIFEST))) return true;
  try {
    return fs.readdirSync(dir).filter((n) => n !== '.DS_Store').length === 0;
  } catch {
    return false;
  }
}

/**
 * A folder of the site's content folder for generated pages, and its URL: the first of `names` that is free (no folder,
 * an empty one, or one the generator wrote), else the first; `taken` when that one holds other files.
 */
function contentFolder(site, names) {
  const content = path.resolve(site.dir, site.contentDir);
  const route = site.docsRoute.replace(/\/+$/, '');
  const pick = names.find((n) => freeFolder(path.join(content, n)));
  const name = pick ?? names[0];
  return { dir: path.join(content, name), baseUrl: `${route}/${name}`, taken: !pick };
}

// ---------------------------------------------------------------- the plan

/** Where the sources come from, as the config's comment and init's summary say it. */
function originText(origin, project) {
  const fordName = project.ford && !project.ford.extra ? path.basename(project.ford.file) : null;
  switch (origin.from) {
    case 'fpm-extra':
      return "fpm.toml's [extra.fumadocs-fortran]";
    case 'extra-ford':
      return origin.given ? "src_dir of fpm.toml's [extra.ford]" : "FORD's default src_dir, for fpm.toml's [extra.ford]";
    case 'ford':
      return origin.given ? `src_dir of ${fordName}` : `FORD's default src_dir, for ${fordName}`;
    case 'fpm':
      return "fpm.toml's [library] source-dir";
    case 'fpm-src':
      return "fpm's default source folder";
    case 'src':
      return 'the src folder';
    default:
      return 'the top folder, as it has no src folder';
  }
}

/** `3 files, 540 lines: 2 in free form, 1 in fixed form`, or `all in free form`. */
function sourcesText(project) {
  const n = project.sources.length;
  if (!n) return 'no Fortran source';
  const { free, fixed } = project.forms;
  const forms = !fixed ? 'all in free form' : !free ? 'all in fixed form'
    : `${number(free)} in free form, ${number(fixed)} in fixed form`;
  return `${plural(n, 'file')}, ${plural(project.lines, 'line')}: ${forms}`;
}

/**
 * The cpp part of the plan: the HPC guards the sources test (OpenMP's `!$` lines count for _OPENMP), those defined as
 * 1 (`define`), the names the layers below the config set already (`set`, with the file: the guards, then the
 * others), and the other names with their counts, most first. With every branch kept (cpp.keepAllBranches) no name is
 * defined, and every other name is listed.
 */
function cppPlan(project) {
  const below = project.config.generate.cpp?.macros ?? {};
  const keepAll = project.config.generate.cpp?.keepAllBranches === true;
  const uses = (name) => (project.names.get(name) ?? 0);
  const guards = HPC_GUARDS.filter((n) => uses(n) > 0 || (n === '_OPENMP' && project.ompLines > 0));
  const fpmTable = project.manifest?.preprocess?.cpp;
  const fpmMacros = strings(isPlain(fpmTable) ? fpmTable.macros : undefined).map((s) => s.split('=')[0].trim());
  const fordName = project.ford ? (project.ford.extra ? "fpm.toml's [extra.ford]" : path.basename(project.ford.file))
    : null;
  const by = (n) => (fpmMacros.includes(n) || !fordName ? 'fpm.toml' : fordName);
  const set = guards.filter((n) => Object.hasOwn(below, n)).map((n) => ({ name: n, by: by(n) }));
  const define = keepAll ? [] : guards.filter((n) => !Object.hasOwn(below, n));
  // the other names: those the layers define already (FORD's gfortran -E defines __GFORTRAN__) are set, not to define
  const sorted = [...project.names].filter(([n]) => !HPC_GUARDS.includes(n))
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  const others = keepAll ? sorted : sorted.filter(([n]) => !Object.hasOwn(below, n));
  if (!keepAll) for (const [n] of sorted) if (Object.hasOwn(below, n)) set.push({ name: n, by: by(n) });
  const count = (n) => (n !== '_OPENMP' || !project.ompLines ? number(uses(n))
    : uses(n) ? `${number(uses(n))} and ${plural(project.ompLines, '!$ line')}` : plural(project.ompLines, '!$ line'));
  return { guards, define, set, keepAll, others, count };
}

/**
 * What init writes into the config, and the lines of its summary.
 * @param {{ project: object, site: object, root: string, mode?: 'commit'|'prebuild', ford?: string }} input `ford`:
 *   the FORD project file --from-ford names (absolute)
 */
export function makePlan({ project, site, root, mode = 'commit', ford }) {
  const rel = (p) => toPosix(path.relative(root, p)) || '.';
  const has = (name) => Object.hasOwn(site.packages, name);
  const math = has('remark-math') && has('rehype-katex');
  const graphs = has('pele');
  const languages = has('fumadocs-feynman') ? ['feynman'] : [];
  const output = contentFolder(site, ['api', 'fortran', 'fortran-api']);
  // FORD's page_dir: its pages go into the site's content folder. media_dir alone needs no folder of pages: generate
  // copies the media into the reference's folder, <output.dir>/media, FORD's place
  const pages = project.config.pages?.dir ? contentFolder(site, ['guide', 'guides', 'fortran-guide']) : null;
  const media = project.config.pages?.media;
  // a media_dir that names no folder has nothing to copy (generate says so too, as a pages-folder warning)
  const missing = !!media && !isDir(media);
  const dirs = project.origin.dirs ?? project.dirs.map(rel);
  return {
    ford: ford ? rel(ford) : undefined,
    sources: {
      write: project.origin.dirs,
      dirs,
      origin: originText(project.origin, project),
      text: sourcesText(project),
    },
    cpp: cppPlan(project),
    fypp: project.fypp,
    output: {
      dir: rel(output.dir),
      abs: output.dir,
      baseUrl: output.baseUrl,
      taken: output.taken,
      mode,
      math,
      languages,
      graphs,
    },
    pages: pages ? { out: rel(pages.dir), abs: pages.dir, baseUrl: pages.baseUrl } : null,
    media: media ? { dir: rel(media), to: `${rel(output.dir)}/media`, ...(missing ? { missing } : {}) } : null,
    large: project.lines > LARGE_LINES ? project.lines : 0,
    repo: project.repo ?? null,
  };
}

// ---------------------------------------------------------------- the config file's text

const WIDTH = 120;
const IDENT = /^[A-Za-z_$][\w$]*$/;
/** A string as JavaScript writes it, in single quotes. */
const str = (s) => `'${String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '\\n')}'`;
const keyOf = (k) => (IDENT.test(k) ? k : str(k));
const list = (xs) => `[${xs.map(str).join(', ')}]`;

/** Text as `// ` comment lines of at most WIDTH columns, at an indent. */
function comment(indent, text, lead = '') {
  const room = WIDTH - indent.length - 3 - lead.length;
  const lines = [];
  let cur = '';
  for (const word of String(text).split(/\s+/).filter(Boolean)) {
    if (cur && cur.length + 1 + word.length > room) {
      lines.push(cur);
      cur = word;
    } else cur = cur ? `${cur} ${word}` : word;
  }
  if (cur) lines.push(cur);
  return lines.map((l) => `${indent}// ${lead}${l}`);
}

/**
 * The config file's text: `export default {…}` with a JSDoc @type and no import (SPEC §2.2), its keys those of the
 * plan, with comments that say where each value comes from.
 * @param {ReturnType<typeof makePlan>} plan
 */
export function configText(plan) {
  const out = ["/** @type {import('fumadocs-fortran').Config} */", 'export default {'];
  const I = '  ';
  const II = '    ';
  if (plan.ford) out.push(`${I}ford: ${str(plan.ford)},`);

  // the sources
  const s = plan.sources;
  if (s.write) {
    out.push(`${I}sources: {`, ...comment(II, s.text), `${II}dirs: ${list(s.write)},`, `${I}},`);
  } else out.push(...comment(I, `the sources: ${dirsText(s.dirs)}, from ${s.origin}: ${s.text}`));

  // cpp: the HPC guards defined, the other names in a comment
  const c = plan.cpp;
  if (c.guards.length || c.others.length || c.set.length) {
    out.push(`${I}cpp: {`);
    const counts = (names) => names.map((n) => `${n}: ${c.count(n)}`);
    if (c.keepAll) {
      out.push(...comment(II, "every #if branch is kept (cpp.keepAllBranches, as FORD's preprocess: false), so no "
        + "name is defined. The names the sources' #if, #ifdef, #ifndef and #elif test, with the number of "
        + 'directives that test each:'));
      out.push(...comment(II, counts(c.guards).concat(c.others.map(([n, k]) => `${n}: ${number(k)}`)).join(', '),
        '  '));
    } else {
      if (c.define.length) {
        out.push(...comment(II, 'the HPC guards the sources test, with the number of directives that test each '
          + `(${counts(c.define).join(', ')}), defined so that the pages show the code of those builds`));
        out.push(`${II}macros: { ${c.define.map((n) => `${keyOf(n)}: 1`).join(', ')} },`);
      }
      for (const x of c.set) out.push(...comment(II, `${x.name} (${c.count(x.name)}): set by ${x.by}`));
      if (c.others.length) {
        out.push(...comment(II, "the other names the sources' #if, #ifdef, #ifndef and #elif test, with the number of "
          + 'directives that test each; define in macros those of the build to document:'));
        out.push(...comment(II, c.others.map(([n, k]) => `${n}: ${number(k)}`).join(', '), '  '));
      }
    }
    out.push(`${I}},`);
  }
  if (plan.fypp) {
    const one = plan.fypp === 1;
    out.push(...comment(I, `${plural(plan.fypp, 'fypp source')} (.fypp) ${one ? 'is' : 'are'} read only with the `
      + `command that runs fypp on ${one ? 'it' : 'them'}, such as:`));
    out.push(`${I}// fypp: { command: 'fypp' },`);
  }

  // the output
  const o = plan.output;
  out.push(`${I}output: {`, `${II}dir: ${str(o.dir)},`, `${II}baseUrl: ${str(o.baseUrl)},`);
  if (o.mode === 'prebuild') {
    out.push(...comment(II, 'the site generates the reference before each build and dev run; git ignores it'));
    out.push(`${II}mode: 'prebuild',`);
  }
  if (!o.math) {
    out.push(...comment(II, 'the site has no remark-math and rehype-katex: maths shown as code'));
    out.push(`${II}math: 'code',`);
  }
  if (o.languages.length) {
    out.push(...comment(II, "the site has fumadocs-feynman, which draws the doc comments' ```feynman blocks"));
    out.push(`${II}languages: ${list(o.languages)},`);
  }
  if (!o.graphs) {
    out.push(...comment(II, 'the site has no pele, which draws the graphs: none'));
    out.push(`${II}graphs: 'none',`);
  }
  if (plan.large) {
    out.push(...comment(II, `${number(plan.large)} lines of sources: Large references suggests links to the source `
      + `lines in place of source blocks${o.graphs ? ", and no call graphs for a reference of stdlib's size" : ''}:`));
    out.push(`${II}// source: 'link',`);
    if (o.graphs) out.push(`${II}// graphs: 'units',`);
  }
  out.push(`${I}},`);
  // the repository's address comes from the settings below; its branch from them too when they give one, else from
  // origin's default branch, else main (repo.rev's default)
  const b = plan.repo?.branch;
  if (plan.repo?.given) {
    const { rev, where } = plan.repo.given;
    out.push(...comment(I, `source links lead to the files on ${rev}, as ${where} sets repo.rev`));
  } else if (b) {
    out.push(...comment(I, `source links lead to the files on ${b.rev}, the default branch of git's remote origin`));
    out.push(`${I}repo: { rev: ${str(b.rev)} },`);
  } else if (plan.repo) {
    out.push(...comment(I, 'source links lead to the files on main (repo.rev); set rev when the repository\'s default '
      + 'branch is another:'));
    out.push(`${I}// repo: { rev: 'master' },`);
  }
  if (plan.pages) {
    out.push(...comment(I, "FORD's page_dir: the pages and the files they use go into the site's content folder"));
    out.push(`${I}pages: {`, `${II}out: ${str(plan.pages.out)},`, `${II}baseUrl: ${str(plan.pages.baseUrl)},`, `${I}},`);
  }
  if (plan.media && !plan.media.missing) {
    const { dir, to } = plan.media;
    out.push(...comment(I, `FORD's media_dir (${dir}): copied into the reference's folder, ${to}`));
  }
  out.push('};');
  return `${out.join('\n')}\n`;
}

/** Folders against the root, as init says them: `.` is the top folder. */
export const dirsText = (dirs) => dirs.map((d) => (d === '.' ? 'the top folder' : d)).join(', ');

/** The lines of init's summary of the config it wrote. */
export function summaryLines(plan) {
  const lines = [];
  if (plan.ford) lines.push(`ford: ${plan.ford}`);
  const s = plan.sources;
  lines.push(`sources: ${dirsText(s.dirs)}${s.write ? '' : ` (${s.origin})`}, ${s.text}`);
  const c = plan.cpp;
  if (c.keepAll && (c.guards.length || c.others.length)) {
    lines.push("cpp: every #if branch kept (FORD's preprocess: false); the names the sources test in a comment");
  } else {
    if (c.define.length) lines.push(`cpp.macros: ${and(c.define)}, the HPC guards the sources test`);
    for (const x of c.set) lines.push(`cpp: ${x.name} set by ${x.by}`);
    if (c.others.length) {
      const shownNames = c.others.slice(0, 8).map(([n, k]) => `${n} (${number(k)})`);
      const more = c.others.length > 8 ? `, and ${number(c.others.length - 8)} more` : '';
      lines.push(`other cpp names, in a comment: ${shownNames.join(', ')}${more}`);
    }
  }
  if (plan.fypp) {
    lines.push(`fypp: ${plural(plan.fypp, 'fypp source')}, read only with fypp.command (a comment shows it)`);
  }
  const o = plan.output;
  const notes = [o.mode === 'prebuild' ? 'prebuild mode' : null, o.math ? null : 'maths as code',
    o.languages.length ? `${and(o.languages)} blocks kept` : null, o.graphs ? null : 'no graphs'].filter(Boolean);
  lines.push(`output: ${o.dir} at ${o.baseUrl}${notes.length ? `, ${notes.join(', ')}` : ''}`);
  if (plan.pages) lines.push(`pages: ${plan.pages.out} at ${plan.pages.baseUrl} (FORD's page_dir)`);
  if (plan.media) {
    lines.push(`media: ${plan.media.dir} (FORD's media_dir), ${plan.media.missing ? 'no such folder: nothing to copy'
      : `copied into ${plan.media.to}`}`);
  }
  return lines;
}

// ---------------------------------------------------------------- FORD's settings

/**
 * What init says about FORD's settings: the file or table, how many settings it has, those ignored with the reason,
 * and where the reference differs from FORD's (preprocess, the preprocessor, fpp_extensions, and the configuration's
 * other warnings about them). Null without FORD settings.
 * @param {object} project readProject's result
 * @param {string} cwd
 */
export function fordReport(project, cwd) {
  const ford = project.ford;
  if (!ford) return null;
  const label = ford.extra ? "fpm.toml's [extra.ford]" : shownPath(ford.file, cwd);
  const prefix = ford.extra ? 'extra.ford.' : '';
  const ignored = project.config.ignored.filter((x) => x.file === ford.file && x.key.startsWith(prefix))
    .map((x) => ({ key: x.key.slice(prefix.length), reason: x.reason }));
  const name = path.basename(ford.file);
  const p = fordPreprocessing(ford.settings);
  const differences = [];
  if (!p.preprocess) {
    differences.push('preprocess: false: FORD runs no preprocessor and reads every #if branch; fumadocs-fortran keeps '
      + 'every branch too (cpp.keepAllBranches), and marks the code under each condition with it');
  } else {
    const pre = preprocessorKind(p.preprocessor);
    const cmd = pre.argv.join(' ');
    if (pre.kind === 'fypp') {
      differences.push(`preprocessor ${cmd}: fypp.command runs it on the fypp sources, and the built-in cpp reads the `
        + 'directives fypp leaves');
    } else {
      const defines = project.config.generate.cpp?.macros ?? {};
      const gfortran = pre.kind === 'cpp' && Object.hasOwn(defines, '__GFORTRAN__') ? ', with __GFORTRAN__ defined' : '';
      differences.push(pre.kind === 'cpp'
        ? `preprocessor ${cmd}: the built-in cpp stands in for it${gfortran}`
        : `preprocessor ${cmd}: cpp.command runs it on every file with preprocessor directives, and reads the line `
          + 'markers of its output');
      const others = project.sources.filter((f) => f.cpp && !p.fppExtensions.includes(path.extname(f.path).slice(1)));
      const exts = `${p.fppExtensions.join(', ')}${p.fppGiven ? '' : ", FORD's default"}`;
      differences.push(`fpp_extensions (${exts}): FORD preprocesses only the files with these extensions, and reads `
        + "the others' code as it is, every #if branch kept; fumadocs-fortran preprocesses every file with directives: "
        + (others.length ? `here ${plural(others.length, 'file')} with directives `
          + `${others.length === 1 ? 'has' : 'have'} another extension, such as ${others[0].path}`
          : 'here no file with directives has another extension'));
    }
  }
  // the configuration's other warnings about FORD's settings (those about the preprocessor and fpp_extensions are
  // said above, with the files they concern)
  const said = [`${name}: preprocessor:`, `${name}: fpp_extensions:`];
  for (const w of project.config.warnings) if (!said.some((s) => w.startsWith(s))) differences.push(w);
  return { label, keys: ford.keys.length, ignored, differences };
}

/**
 * A word for a shell command, quoted when it holds a blank or a quote: in double quotes, which sh and cmd.exe (npm's
 * shell on Windows) both read, when nothing in it expands there in sh; else in single quotes, which sh reads as is.
 */
export const shellWord = (s) => (/^[\w./@:=+-]+$/.test(s) ? s : !/[$`"\\!]/.test(s) ? `"${s}"`
  : `'${s.replace(/'/g, "'\\''")}'`);

/** A path for init's output: relative to the working folder when it is under it. */
export function shownPath(file, cwd) {
  const r = path.relative(cwd, file);
  return r && !r.startsWith('..') && !path.isAbsolute(r) ? toPosix(r) : file;
}

// ---------------------------------------------------------------- the files init edits

/** Writes a file, or throws an OutputError (a setup error: exit 2). */
export function writeFile(file, text) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  } catch (e) {
    throw new OutputError(file, e);
  }
}

/** A .gitignore line as the path it ignores: without a leading `/`, a trailing `/`, `/*` or `/**`. */
const ignoredPath = (line) => line.trim().replace(/^\//, '').replace(/\/\*{1,2}$/, '').replace(/\/$/, '');

/**
 * The text of a .gitignore with `entry` added, after a blank line and a `# comment`; null when a line there ignores
 * that path already.
 * @param {string} text the file's text ('' for none)
 * @param {string} entry
 * @param {string} [note] the comment's text
 */
export function ignoreText(text, entry, note) {
  const want = ignoredPath(entry);
  if (text.split(/\r?\n/).some((l) => !l.trim().startsWith('#') && ignoredPath(l) === want)) return null;
  const head = !text ? '' : text.endsWith('\n\n') ? text : text.endsWith('\n') ? `${text}\n` : `${text}\n\n`;
  return `${head}${note ? `# ${note}\n` : ''}${entry}\n`;
}

/** Adds `entry` to a .gitignore (made when missing) unless it ignores that path already: 'added' or 'present'. */
export function addIgnore(file, entry, note) {
  const text = ignoreText(readFile(file) ?? '', entry, note);
  if (text === null) return 'present';
  writeFile(file, text);
  return 'added';
}

/**
 * A package.json's text with scripts added, each right before the script it runs before (`prebuild` before `build`),
 * else after the last. Each goes in as a line of its own, the rest of the text kept as it is (its line ends and one-line
 * arrays included), when each script of the object is on a line of its own; else the file is written out again, with
 * its indentation. A script of that name already there is left as it is: `present` when it runs fumadocs-fortran, else
 * in `kept`, with what it runs.
 * @param {string|null} text the file's text
 * @param {Record<string, string>} scripts name → command
 * @returns {{ text?: string, added: string[], present: string[], kept: Array<{ name: string, current: string }>,
 *   error?: string }} `text` when one was added; `error` when the file is missing or no JSON object
 */
export function scriptsText(text, scripts) {
  const result = { added: [], present: [], kept: [] };
  if (text === null) return { ...result, error: 'there is no package.json' };
  let pkg;
  try {
    pkg = JSON.parse(text);
  } catch (e) {
    return { ...result, error: `it is no JSON (${e.message})` };
  }
  if (!isPlain(pkg) || (pkg.scripts !== undefined && !isPlain(pkg.scripts))) {
    return { ...result, error: 'it has no scripts object' };
  }
  const old = pkg.scripts ?? {};
  const pending = new Map();
  for (const [name, command] of Object.entries(scripts)) {
    if (!Object.hasOwn(old, name)) {
      pending.set(name, command);
      result.added.push(name);
    } else if (/\bfumadocs-fortran\b/.test(String(old[name]))) result.present.push(name);
    else result.kept.push({ name, current: String(old[name]) });
  }
  if (!pending.size) return result;
  const next = {};
  for (const [name, command] of Object.entries(old)) {
    const before = `pre${name}`;
    if (pending.has(before)) {
      next[before] = pending.get(before);
      pending.delete(before);
    }
    next[name] = command;
  }
  for (const [name, command] of pending) next[name] = command;
  pkg.scripts = next;
  const inserted = insertScripts(text, scripts, result.added);
  if (inserted !== null && JSON.stringify(JSON.parse(inserted)) === JSON.stringify(pkg)) return { ...result, text: inserted };
  const indent = /\n([ \t]+)"/.exec(text)?.[1] ?? '  ';
  return { ...result, text: `${JSON.stringify(pkg, null, indent)}${text.endsWith('\n') ? '\n' : ''}` };
}

/** Where a JSON string that starts at `i` ends (the index after its closing quote). */
function stringEnd(text, i) {
  let j = i + 1;
  while (j < text.length && text[j] !== '"') j += text[j] === '\\' ? 2 : 1;
  return j + 1;
}

/**
 * The entries of the JSON object whose `{` is at `open`: each key's name and where it starts, and where the object's
 * `}` is.
 */
function objectEntries(text, open) {
  const entries = [];
  let depth = 0;
  let expectKey = true;
  for (let i = open; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      const end = stringEnd(text, i);
      if (depth === 1 && expectKey) {
        entries.push({ name: JSON.parse(text.slice(i, end)), at: i });
        expectKey = false;
      }
      i = end - 1;
    } else if (c === '{' || c === '[') depth++;
    else if (c === '}' || c === ']') {
      depth--;
      if (depth === 0) return { entries, close: i };
    } else if (c === ',' && depth === 1) expectKey = true;
  }
  return null;
}

/**
 * package.json's text with the scripts `names` inserted as lines of their own, as scriptsText orders them; null when
 * the scripts object is not one script to a line.
 */
function insertScripts(text, scripts, names) {
  const top = text.indexOf('{');
  const root = top < 0 ? null : objectEntries(text, top);
  const key = root?.entries.find((e) => e.name === 'scripts');
  if (!key) return null;
  const open = text.indexOf('{', stringEnd(text, key.at));
  if (open < 0 || text.slice(stringEnd(text, key.at), open).replace(/[\s:]/g, '')) return null;
  const obj = objectEntries(text, open);
  if (!obj?.entries.length) return null;
  const lineStart = (i) => text.lastIndexOf('\n', i - 1) + 1;
  // one script to a line: only blanks before each key on its line, and the } on a line of its own
  if (obj.entries.some((e) => text.slice(lineStart(e.at), e.at).trim())) return null;
  if (text.slice(lineStart(obj.close), obj.close).trim()) return null;
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const first = obj.entries[0];
  const indent = text.slice(lineStart(first.at), first.at);
  const line = (name) => `${indent}${JSON.stringify(name)}: ${JSON.stringify(scripts[name])}`;
  const inserts = [];
  const last = [];
  for (const name of names) {
    const base = obj.entries.find((e) => `pre${e.name}` === name);
    if (base) inserts.push({ at: lineStart(base.at), text: `${line(name)},${eol}` });
    else last.push(name);
  }
  if (last.length) {
    // after the last script's value: back from the } over blanks
    let end = obj.close;
    while (end > open && /\s/.test(text[end - 1])) end--;
    inserts.push({ at: end, text: last.map((n) => `,${eol}${line(n)}`).join('') });
  }
  let out = text;
  for (const x of inserts.sort((a, b) => b.at - a.at)) out = `${out.slice(0, x.at)}${x.text}${out.slice(x.at)}`;
  return out;
}

/** Adds scripts to a package.json as scriptsText says, and writes it when one was added. */
export function addScripts(file, scripts) {
  const r = scriptsText(readFile(file), scripts);
  if (r.text !== undefined) writeFile(file, r.text);
  return r;
}
