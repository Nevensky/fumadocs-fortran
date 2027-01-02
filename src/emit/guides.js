// FORD's page_dir as MDX pages (SPEC §2.9). Each Markdown page of the folder becomes an MDX page under pages.out, at
// the same relative place (index.md the folder's index.mdx), its FORD metadata (title, author, date) its front matter,
// and each folder that holds pages a meta.json that lists ordered_subpage first, then the other pages and folders by
// title. A page's body is read as FORD reads it: its {!file!} includes on every line, code included (markdown-include,
// from docs.includeRoot, FORD's md_base_dir, else from the page's own folder), then rendered as a FORD doc whose
// headings stay headings with ids, whose [[links]] and |aliases| go to the reference, and whose relative links to
// other pages (FORD's `other.html`) go to their URLs. The other files of a folder that holds pages, the folders that
// copy_subdir names, and the files a page links to are copied to the same relative place, where remark-image imports
// the images. FORD's media_dir goes to the reference's own folder, <output.dir>/media, as FORD puts it in
// <output_dir>/media, which |media| names (mediaFiles; buildOutputs copies it). A file that fumadocs-mdx would read as
// content (.md, .mdx, .json, .yaml, meta.js, meta.ts) is never copied into a content folder.

import fs from 'node:fs';
import path from 'node:path';
import { dedent, pageHash, pageLinker, renderDoc } from '../docs/index.js';
import { codeLines, codeSpans, inSpan, joinAddresses } from '../docs/markdown.js';
import { toPosix } from '../source/files.js';
import { escapeText, safeInline, yamlString } from './mdx.js';

/** The folder the converted pages go to, relative to the root, and its URL, when pages.out and pages.baseUrl are not
 * given: the defaults of the configuration's keys. */
export const GUIDES_OUT = 'content/docs/guide';
export const GUIDES_BASE_URL = '/docs/guide';

// FORD's page metadata (ford/utils.py's meta_preprocessor): `key: value` lines at the start, after an optional `---`
// line; a line 4 spaces in carries on the last key's value; a blank line, or a line that starts with --- or ..., ends
// them (and is dropped), and any other line ends them and stays
const META = /^ {0,3}([A-Za-z0-9_-]+):\s*(.*)$/;
const META_MORE = /^ {4,}(.*)$/;
const META_BEGIN = /^-{3}/;
const META_END = /^(?:-{3}|\.{3})/;
// the metadata keys renderDoc reads at the start of a FORD doc (FORD_META in src/docs/index.js): a page's body that
// starts with one of them is not metadata any more
const DOC_META = /^( {0,3}(?:author|date|version|license|copyright|category|deprecated|display|graph|proc_internals|source|summary|title|media_dir)\s*):/i;
// FORD's {!file!} include (markdown-include 0.7.2)
const INCLUDE = /\{!\s*(.+?)\s*!\}/g;
// how deep includes nest: markdown-include has no limit, and a file that includes itself would never end
const INCLUDE_DEPTH = 16;
// a Markdown image: its alt text, its destination and its title
const IMAGE = /!\[((?:[^\[\]\\]|\\.)*)\]\([ \t]*(<[^<>\n]*>|(?:[^\s()\\]|\\.|\([^\s()]*\))+)([ \t]+(?:"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'))?[ \t]*\)/g;
// an image lifted out of a page's text while renderDoc renders it (a mark of its own, as the maths and the tags have)
const LIFTED = /\uE050(\d+)\uE051/g;
// a destination that is no relative path: a URL, a site path, an anchor
const ABSOLUTE = /^(?:[A-Za-z][A-Za-z0-9+.-]*:|[/#])/;
// FORD's folders of the reference's pages, one folder up from page_dir (<output_dir>/page), and the kinds [[links]]
// name them by
const FORD_FOLDERS = {
  module: 'module', type: 'type', interface: 'interface', proc: 'procedure', program: 'program', blockdata: 'blockdata',
  sourcefile: 'sourcefile',
};

/**
 * Whether fumadocs-mdx reads a file of a content folder as a page or a meta file (its collections' default patterns:
 * `**\/*.{mdx,md}`, and `**\/{*.{json,yaml},meta{,.*}.{js,ts}}`): such a file is not copied into one.
 * @returns {'page' | 'meta' | null}
 */
export function contentKind(name) {
  if (/\.mdx?$/.test(name)) return 'page';
  if (/\.(?:json|yaml)$/.test(name) || /^meta(?:\..+)?\.(?:js|ts)$/.test(name)) return 'meta';
  return null;
}

/**
 * The note (info, `copy-skipped`) for a file that is not copied into a content folder, which fumadocs would read as a
 * page or a meta file there.
 * @param {string} file the file, relative to the root
 * @param {'page' | 'meta'} kind what fumadocs would read it as
 */
export function copySkipped(file, kind) {
  return { code: 'copy-skipped', severity: 'info', file, line: 0,
    message: `not copied: in a content folder fumadocs would read it as a ${kind === 'page' ? 'page' : 'meta file'}` };
}

/** `a/b` from a folder ('' at the top) and a name. */
const join = (dir, name) => (dir ? `${dir}/${name}` : name);

/** The URL of a page: the folder's URL and the page's place, each segment encoded as fumadocs encodes its slugs. */
const urlOf = (base, slug) => (slug ? `${base}/${slug.split('/').map((s) => encodeURI(s)).join('/')}` : base || '/');

/** A place's path relative to a folder it is under ('' for the folder itself), POSIX; null when it is not under it. */
function within(dir, abs) {
  const rel = path.relative(dir, abs);
  return rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel) ? null : toPosix(rel);
}

/** A path relative from one folder to a file or folder, as a Markdown destination: `./x` or `../x`. */
function relativeUrl(fromDir, to) {
  const rel = toPosix(path.relative(fromDir, to)) || '.';
  const enc = rel.split('/').map((s) => (s === '.' || s === '..' ? s : encodeURI(s))).join('/');
  return enc.startsWith('.') ? enc : `./${enc}`;
}

/**
 * A FORD page's metadata, as FORD reads it (ford/utils.py's meta_preprocessor): `key: value` lines at its start
 * (after an optional `---` line, up to a blank line or a `---` or `...` line), keys in lower case, each value the list
 * of its lines with their line numbers (a line 4 spaces in carries on the key above); `start` is the index of the
 * body's first line.
 * @param {string[]} lines
 * @returns {{ meta: Map<string, Array<{ value: string, line: number }>>, start: number }}
 */
export function pageMeta(lines) {
  const meta = new Map();
  let i = lines.length && META_BEGIN.test(lines[0]) ? 1 : 0;
  let key = null;
  for (; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim() || META_END.test(line)) return { meta, start: i + 1 };
    const m = META.exec(line);
    if (m) {
      key = m[1].toLowerCase();
      if (!meta.has(key)) meta.set(key, []);
      meta.get(key).push({ value: m[2].trim(), line: i + 1 });
      continue;
    }
    const more = key ? META_MORE.exec(line) : null;
    if (!more) break;
    meta.get(key).push({ value: more[1].trim(), line: i + 1 });
  }
  return { meta, start: i };
}

/** A metadata value as one line of text ('' when the key is not there). */
const metaText = (meta, key) => (meta.get(key) ?? []).map((x) => x.value).filter(Boolean).join(' ');

/** A metadata value as a list: its non-empty lines, with their line numbers. */
const metaList = (meta, key) => (meta.get(key) ?? []).filter((x) => x.value);

/**
 * The entries of a folder, sorted by name as FORD sorts them, without dot files and folders, editor backups (a name
 * that ends in ~), node_modules and the folders of `skip` (absolute paths); a symbolic link to a file counts as a file,
 * one to a folder not at all.
 */
function entries(dir, skip) {
  let list;
  try {
    list = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return { files: [], dirs: [] };
  }
  const files = [];
  const dirs = [];
  list.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  for (const e of list) {
    if (e.name.startsWith('.') || e.name.endsWith('~')) continue;
    const abs = path.join(dir, e.name);
    let kind = e.isDirectory() ? 'dir' : e.isFile() ? 'file' : null;
    if (e.isSymbolicLink()) {
      try {
        kind = fs.statSync(abs).isFile() ? 'file' : null;
      } catch {
        kind = null;
      }
    }
    if (kind === 'dir' && e.name !== 'node_modules' && !skip.has(abs)) dirs.push(e.name);
    else if (kind === 'file') files.push(e.name);
  }
  return { files, dirs };
}

/** A file's text with \n line endings and no byte order mark; '' when it cannot be read. */
function readLines(file) {
  let text = '';
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    // unreadable: an empty page
  }
  return text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
}

/**
 * @typedef {object} GuidePage
 * @property {string} file the Markdown file, relative to pages.dir (`specs/index.md`)
 * @property {string} abs the file's absolute path
 * @property {string} folder its folder, relative to pages.dir ('' at the top)
 * @property {string} name its name without .md
 * @property {boolean} index whether it is its folder's index.md
 * @property {string} path the MDX page, relative to pages.out (`specs/index.mdx`)
 * @property {string} url its URL: `<pages.baseUrl>/<folder>/<name>`, an index page's its folder's
 * @property {string} title its metadata's title; without one, its file's name (an index page's: its folder's)
 * @property {boolean} titled whether its metadata gives the title
 * @property {string} author
 * @property {string} date
 * @property {Array<{ value: string, line: number }>} ordered its ordered_subpage entries (an index page's are read)
 * @property {string[]} copySubdir its copy_subdir entries: folders beside it to copy as they are
 * @property {string[]} body its lines after the metadata
 * @property {number} start the line number of the body's first line
 */

/**
 * @typedef {object} GuideScan
 * @property {string} dir pages.dir, absolute
 * @property {string} baseUrl pages.baseUrl, without a trailing slash
 * @property {GuidePage[]} pages every page, in the order of their files
 * @property {Array<{ rel: string, pages: GuidePage[], folders: string[] }>} folders the folders that hold pages, or
 *   folders that do, from the top; `folders` their subfolders of that kind, relative to pages.dir
 * @property {Array<{ path: string, from: string }>} copies the files to copy, relative to pages.dir and absolute
 * @property {Array<{ path: string, from: string, kind: 'page' | 'meta' }>} skipped the files not copied: fumadocs
 *   would read them as content
 * @property {Array<{ file: string, title?: string }>} pageFiles the pages as buildPages' pageFiles takes them, for
 *   [[name(page)]]
 * @property {string[]} exclude the folders left out, absolute
 */

/**
 * Reads a folder of FORD pages (pages.dir): every `.md` file is a page (FORD's index.md is its folder's page), but in
 * a folder that copy_subdir names; the other files of a folder that holds a page, and every file of a folder that
 * copy_subdir names (in the metadata of a page of its parent folder, as FORD's writer reads it), are to be copied,
 * except those fumadocs would read as content. Dot files and folders, editor backups (name~), node_modules, the folders
 * of `exclude` and pages.media (which is copied on its own) are left out.
 * @param {{ dir: string, out?: string, baseUrl?: string, media?: string }} pages its paths absolute, or relative to the
 *   root
 * @param {{ root?: string, exclude?: Array<string | undefined> }} [options] `exclude`: folders not to read, such as the
 *   output folders, absolute or relative to the root
 * @returns {GuideScan}
 */
export function scanGuides(pages, { root = '.', exclude = [] } = {}) {
  const top = path.resolve(root, pages.dir);
  const base = String(pages.baseUrl ?? GUIDES_BASE_URL).replace(/\/$/, '');
  const skip = new Set([...exclude, pages.media].filter(Boolean).map((p) => path.resolve(root, p)));
  skip.delete(top);
  const list = [];
  const copies = [];
  const skipped = [];
  const copied = new Set(); // the folders copy_subdir names, relative to pages.dir
  const folders = [];
  const take = (rel, abs) => {
    const kind = contentKind(path.posix.basename(rel));
    if (kind) skipped.push({ path: rel, from: abs, kind });
    else copies.push({ path: rel, from: abs });
  };
  // a folder that copy_subdir names: every file, as it is
  const copyAll = (abs, rel) => {
    const { files, dirs } = entries(abs, skip);
    for (const f of files) take(join(rel, f), path.join(abs, f));
    for (const d of dirs) copyAll(path.join(abs, d), join(rel, d));
  };
  // a folder of pages: its pages, its other files when it holds a page, then its subfolders; the folders are listed
  // from the top, those that neither hold a page nor have a folder under them that does left out. True when it or a
  // folder under it holds a page
  const visit = (abs, rel) => {
    const { files, dirs } = entries(abs, skip);
    const folder = { rel, pages: [], folders: [] };
    for (const f of files.filter((x) => x.endsWith('.md'))) {
      const page = readPage(path.join(abs, f), join(rel, f), base, rel ? path.posix.basename(rel) : path.basename(top));
      folder.pages.push(page);
      list.push(page);
      for (const c of page.copySubdir) {
        const at = path.posix.normalize(join(rel, c)).replace(/\/+$/, '');
        if (at && at !== '.' && at !== '..' && !at.startsWith('../')) copied.add(at);
      }
    }
    if (folder.pages.length) {
      for (const f of files.filter((x) => !x.endsWith('.md'))) take(join(rel, f), path.join(abs, f));
    }
    const at = folders.length;
    folders.push(folder);
    for (const d of dirs) {
      const r = join(rel, d);
      if (copied.has(r)) copyAll(path.join(abs, d), r);
      else if (visit(path.join(abs, d), r)) folder.folders.push(r);
    }
    const holds = folder.pages.length > 0 || folder.folders.length > 0;
    // a folder that holds none has no folder listed after it
    if (!holds) folders.splice(at, 1);
    return holds;
  };
  visit(top, '');
  const pageFiles = list.map((p) => (p.titled ? { file: p.file, title: p.title } : { file: p.file }));
  return { dir: top, baseUrl: base, pages: list, folders, copies, skipped, pageFiles, exclude: [...skip] };
}

/** A page of pages.dir: its metadata, its place and URL, and its body. */
function readPage(abs, file, base, folderName) {
  const lines = dedent(readLines(abs));
  const { meta, start } = pageMeta(lines);
  const folder = path.posix.dirname(file) === '.' ? '' : path.posix.dirname(file);
  const name = path.posix.basename(file, '.md');
  const index = name === 'index';
  const title = metaText(meta, 'title');
  return {
    file,
    abs,
    folder,
    name,
    index,
    path: `${file.slice(0, -3)}.mdx`,
    url: urlOf(base, index ? folder : join(folder, name)),
    title: title || (index ? folderName : name),
    titled: !!title,
    author: metaText(meta, 'author'),
    date: metaText(meta, 'date'),
    ordered: index ? metaList(meta, 'ordered_subpage') : [],
    copySubdir: metaList(meta, 'copy_subdir').map((x) => x.value),
    body: lines.slice(start),
    start: start + 1,
  };
}

/**
 * The files of FORD's media_dir: every file under it (dot files and folders, editor backups and node_modules left
 * out), by its path relative to it; those fumadocs would read as content apart (`skipped`).
 * @param {string} dir absolute
 * @returns {{ files: Array<{ path: string, from: string }>, skipped: Array<{ path: string, from: string,
 *   kind: 'page' | 'meta' }> }}
 */
export function mediaFiles(dir) {
  const files = [];
  const skipped = [];
  const visit = (abs, rel) => {
    const found = entries(abs, new Set());
    for (const f of found.files) {
      const kind = contentKind(f);
      if (kind) skipped.push({ path: join(rel, f), from: path.join(abs, f), kind });
      else files.push({ path: join(rel, f), from: path.join(abs, f) });
    }
    for (const d of found.dirs) visit(path.join(abs, d), join(rel, d));
  };
  visit(dir, '');
  return { files, skipped };
}

/**
 * FORD's {!file!} includes, as markdown-include reads them: on every line, code included, each replaced by the file's
 * lines (their own includes read too, never a file inside itself), or by nothing when it cannot be read. `origins`
 * gives each line's number in the page: an included line has its include's.
 * @param {string[]} lines
 * @param {number} start the number of the first line
 * @param {(file: string) => string | null} read
 */
function expandIncludes(lines, start, read) {
  const out = [];
  const origins = [];
  const visit = (list, lineOf, chain) => {
    list.forEach((line, k) => {
      const where = lineOf(k);
      if (!line.includes('{!')) {
        out.push(line);
        origins.push(where);
        return;
      }
      let cur = '';
      let last = 0;
      for (const m of line.matchAll(INCLUDE)) {
        cur += line.slice(last, m.index);
        last = m.index + m[0].length;
        const file = m[1];
        const text = chain.length < INCLUDE_DEPTH && !chain.includes(file) ? read(file) : null;
        if (typeof text !== 'string') continue;
        const inner = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
        // a file's lines as Python's readlines gives them: a last line break opens no line
        if (inner.length > 1 && inner[inner.length - 1] === '') inner.pop();
        const before = out.length;
        visit(inner, () => where, [...chain, file]);
        const sub = out.splice(before);
        origins.splice(before);
        if (sub.length === 1) {
          cur += sub[0];
          continue;
        }
        out.push(cur + sub[0], ...sub.slice(1, -1));
        for (let j = 0; j < sub.length - 1; j++) origins.push(where);
        cur = sub[sub.length - 1];
      }
      out.push(cur + line.slice(last));
      origins.push(where);
    });
  };
  visit(lines, (k) => start + k, []);
  return { lines: out, origins };
}

/**
 * The destinations of a line's Markdown links and images (`[text](url "title")`, `![alt](url)`, `[label]: url`) and
 * of its HTML links' href and images' src, outside code spans: each with its place in the line.
 * @returns {Array<{ start: number, end: number, url: string }>}
 */
function destinations(line) {
  const spans = codeSpans(line);
  const out = [];
  for (const m of line.matchAll(/\]\([ \t]*/g)) {
    if (inSpan(spans, m.index) || line[m.index - 1] === '\\') continue;
    const at = m.index + m[0].length;
    let end = at;
    if (line[at] === '<') {
      end = line.indexOf('>', at);
      if (end < 0) continue;
      end++;
    } else {
      for (let depth = 0; end < line.length; end++) {
        const c = line[end];
        if (c === '\\') end++;
        else if (c === '(') depth++;
        else if (c === ')' && depth-- === 0) break;
        else if (c === ' ' || c === '\t') break;
      }
    }
    if (end > at) out.push({ start: at, end, url: line.slice(at, end) });
  }
  const def = /^( {0,3}\[(?:[^\]\\]|\\.)+\]:[ \t]*)(<[^<>]*>|\S+)/.exec(line);
  if (def && !/^ {0,3}\[\^/.test(line)) {
    out.push({ start: def[1].length, end: def[0].length, url: def[2] });
  }
  for (const tag of line.matchAll(/<(?:a|img)\b[^>]*>/gi)) {
    if (inSpan(spans, tag.index)) continue;
    for (const a of tag[0].matchAll(/(\s(?:href|src)\s*=\s*)("[^"]*"|'[^']*'|[^\s"'=<>`]+)/gi)) {
      const quoted = /^["']/.test(a[2]);
      const start = tag.index + a.index + a[1].length + (quoted ? 1 : 0);
      out.push({ start, end: start + a[2].length - (quoted ? 2 : 0), url: quoted ? a[2].slice(1, -1) : a[2] });
    }
  }
  return out;
}

/** An HTML attribute's value in a tag's attributes, or undefined. */
function attrOf(attrs, name) {
  const m = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'=<>\`]+))`, 'i').exec(attrs);
  return m ? (m[1] ?? m[2] ?? m[3]) : undefined;
}

/** A path as written in a destination, decoded where it can be. */
function decoded(url) {
  try {
    return decodeURI(url);
  } catch {
    return url;
  }
}

/** Whether a path is a file. */
const isFile = (p) => {
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
};

/**
 * @typedef {object} GuideOptions
 * @property {string} [root] the project's root (default: the working folder), which paths are relative to
 * @property {GuideScan} [scan] scanGuides' result for these pages; read again without it
 * @property {Array<string | undefined>} [exclude] folders scanGuides leaves out
 * @property {(name: string, child?: string, how?: { kind?: string, childKind?: string }) =>
 *   import('../docs/index.js').LinkTarget} [resolve] the reference's links (buildPages' resolve)
 * @property {Record<string, string>} [aliases] FORD's |name| aliases (buildPages' inventory.aliases); |media| is made
 *   the path from each page to the media
 * @property {(file: string) => string | null} [include] reads a {!file!} include as FORD does, relative to its
 *   md_base_dir (default: the root's files)
 * @property {(file: string) => string | null} [read] reads a file by its absolute path, for an include relative to the
 *   page's folder (default: only from under the root)
 * @property {string} [out] the reference's folder (output.dir), for FORD's links one folder up from page_dir
 * @property {string} [baseUrl] the reference's URL (default /docs/api)
 * @property {{ dir: string, files: Set<string> } | null} [media] the copied media: their folder (absolute) and their
 *   paths relative to it
 * @property {'katex' | 'code'} [math]
 * @property {string[]} [languages] buildPages' languages
 * @property {Array<{ file: string, title?: string, ids?: (links: object) => Set<string> }>} [pageFiles] guideFiles'
 *   answer for these pages, for the links to their headings (default: read here)
 */

/**
 * What converts the pages of a scan: `convert` gives a page's body and the ids on it, and `copies` holds the files to
 * copy with the pages, by their path relative to pages.dir, to which `convert` adds those a page links to. `convert`
 * takes one of scan.pages, `links` (the reference's `resolve` and the `aliases`) and `note`, called with each
 * diagnostic. It checks the places that links to the pages name with `files`, guideFiles' answer, and `toPage`, their
 * pageLinker, and leaves those links as they are without the two.
 */
function converter(pages, options) {
  const root = path.resolve(options.root ?? '.');
  const under = root.endsWith(path.sep) ? root : root + path.sep;
  const scan = options.scan ?? scanGuides(pages, { root, exclude: options.exclude });
  const outDir = path.resolve(root, pages.out ?? GUIDES_OUT);
  const apiBase = String(options.baseUrl ?? '/docs/api').replace(/\/$/, '') || '/';
  const media = options.media ?? null;
  const rel = (abs) => toPosix(path.relative(root, abs));
  const read = options.read ?? ((abs) => {
    if (!abs.startsWith(under)) return null;
    try {
      return fs.readFileSync(abs, 'utf8');
    } catch {
      return null;
    }
  });
  const include = options.include ?? ((file) => read(path.resolve(root, file)));
  const copies = new Map(scan.copies.map((c) => [c.path, c]));
  // the pages by their file without .md, for relative links; pages.media's place in pages.dir, when it is there
  const byStem = new Map(scan.pages.map((p) => [p.file.slice(0, -3), p]));
  const mediaIn = (pages.media && within(scan.dir, path.resolve(root, pages.media))) || null;

  const convert = (page, { links, note, files, toPage }) => {
    const { resolve } = links;
    const file = rel(page.abs);
    const here = path.dirname(path.join(outDir, page.path));
    const pageDir = path.dirname(page.abs);
    const report = (line, message) => note({ code: 'link-unresolved', severity: 'warning', file, line, message });
    // ---- the includes: from md_base_dir, as FORD reads them, else from the page's folder
    const whole = expandIncludes(page.body, page.start, (f) => {
      const text = include(f);
      return typeof text === 'string' ? text : read(path.resolve(pageDir, f));
    });
    const expanded = joinAddresses(whole.lines, whole.origins);
    // ---- the relative links: to a page, its URL; to a file of pages.dir, copied with the page; FORD's one folder up
    const mediaUrl = (rest, suffix, line, written) => {
      if (!media?.files.has(rest)) {
        report(line, `${written} links to nothing: no file ${rest} in pages.media`);
        return null;
      }
      return relativeUrl(here, path.join(media.dir, ...rest.split('/'))) + suffix;
    };
    const target = (written, line) => {
      if (!written || /^[#/]/.test(written) || /^[A-Za-z][A-Za-z0-9+.-]*:/.test(written) || /[|{}\\]/.test(written)) {
        return null;
      }
      const [, raw, suffix] = /^([^?#]*)(.*)$/.exec(written);
      if (!raw) return null;
      let t = path.posix.normalize(join(page.folder, decoded(raw)));
      // FORD's page_dir is <output_dir>/page: one folder up is the reference
      if (t === '..' || t.startsWith('../')) {
        const r = t === '..' ? '' : t.slice(3);
        if (r === '..' || r.startsWith('../')) {
          report(line, `${written} links to nothing: it leads out of FORD's output folder`);
          return null;
        }
        // FORD's lists (lists/modules.html, lists/procedures.html, …): the overview lists them
        if (r === '' || r === 'index.html' || /^lists\/[^/]+\.html$/.test(r)) return apiBase + suffix;
        if (r.startsWith('media/')) {
          if (media) return mediaUrl(r.slice(6), suffix, line, written);
          report(line, `${written} links to nothing: pages.media is not set`);
          return null;
        }
        const api = /^([a-z]+)\/(.+)\.html$/.exec(r);
        if (api && FORD_FOLDERS[api[1]]) {
          const kind = FORD_FOLDERS[api[1]];
          const hit = resolve?.(api[2], undefined, { kind });
          const url = typeof hit === 'string' ? hit : hit && !hit.unresolved ? hit.url : null;
          if (url) return url + suffix;
          // a source file of the project has no page without repo.url
          if (hit && typeof hit === 'object' && !hit.unresolved) {
            report(line, `${written} links to nothing: source files have no page without repo.url`);
          } else report(line, `${written} links to nothing: no ${kind} ${api[2]} in the project`);
          return null;
        }
        if (!r.startsWith('page/') && r !== 'page') {
          report(line, `${written} links to nothing: no page of the reference at ${r}`);
          return null;
        }
        t = r.slice(5);
      }
      t = t.replace(/\/+$/, '');
      if (t === '.') t = '';
      if (mediaIn !== null && media && (t === mediaIn || t.startsWith(`${mediaIn}/`))) {
        return mediaUrl(t.slice(mediaIn.length + 1), suffix, line, written);
      }
      // a page (x.html, x.md, x), or a folder's index page (x/, x/index.html, x when there is no x.md)
      const stem = t.replace(/\.(?:html|md)$/, '');
      const folderIndex = byStem.get(join(stem, 'index'));
      const hit = (raw.endsWith('/') && folderIndex) || byStem.get(stem) || folderIndex;
      if (hit) {
        const [, query, hash] = /^([^#]*)(.*)$/.exec(suffix);
        const to = files ? pageHash(files[scan.pages.indexOf(hit)], { hash, written, links }) : { hash };
        if (to.unresolved) report(line, to.unresolved);
        return hit.url + query + to.hash;
      }
      const abs = path.join(scan.dir, ...t.split('/'));
      if (t && isFile(abs) && !(scan.exclude ?? []).some((x) => abs.startsWith(x + path.sep))) {
        if (!copies.has(t) && !contentKind(path.posix.basename(t))) copies.set(t, { path: t, from: abs });
        return null;
      }
      report(line, `${written} links to nothing: no page or file ${t || '.'} in pages.dir`);
      return null;
    };
    const code = codeLines(expanded.lines);
    const lines = expanded.lines.map((line, k) => {
      if (code[k] || !/[\]<]/.test(line)) return line;
      // read from the left, so that the diagnostics come in the line's order, and put in from the right
      const edits = [];
      for (const d of destinations(line).sort((a, b) => a.start - b.start)) {
        const angle = d.url.startsWith('<') && d.url.endsWith('>');
        const url = target(angle ? d.url.slice(1, -1) : d.url, expanded.origins[k]);
        if (url !== null) edits.push({ ...d, url: angle ? `<${url}>` : url });
      }
      let text = line;
      for (const d of edits.reverse()) text = text.slice(0, d.start) + d.url + text.slice(d.end);
      return text;
    });
    // ---- the images: renderDoc shows an image with a relative path as its alt text (in the reference, its file would
    // not import), so those whose file is copied with the page, or into the media, are lifted out while it renders
    // and put back after; an HTML image with a relative path becomes a Markdown one, which remark-image imports
    const aliases = media ? { ...links.aliases, media: relativeUrl(here, media.dir) } : links.aliases;
    const shipped = (url) => {
      const abs = path.resolve(here, decoded(url.replace(/[?#].*$/, '')));
      const inPages = within(outDir, abs);
      const inMedia = media ? within(media.dir, abs) : null;
      return (!!inPages && copies.has(inPages)) || (!!inMedia && media.files.has(inMedia));
    };
    const images = [];
    for (let k = 0; k < lines.length; k++) {
      if (code[k] || !/!\[|<img\b/i.test(lines[k])) continue;
      const spans = codeSpans(lines[k]);
      lines[k] = lines[k].replace(/<img\b([^>]*?)\/?>/gi, (m, attrs, at) => {
        const src = attrOf(attrs, 'src');
        if (inSpan(spans, at) || !src || ABSOLUTE.test(src)) return m;
        const title = attrOf(attrs, 'title');
        return `![${(attrOf(attrs, 'alt') ?? '').replace(/[[\]\\]/g, '\\$&')}](<${src}>${title
          ? ` "${title.replace(/["\\]/g, '\\$&')}"` : ''})`;
      });
      const now = codeSpans(lines[k]);
      lines[k] = lines[k].replace(IMAGE, (m, alt, dest, title, at) => {
        if (inSpan(now, at)) return m;
        const url = (dest.startsWith('<') ? dest.slice(1, -1) : dest)
          .replace(/\|([^ |][^|]*?)\|/g, (a, name) => (Object.hasOwn(aliases, name) ? aliases[name] : a));
        if (ABSOLUTE.test(url) || url.includes('|') || !shipped(url)) return m;
        images.push(`![${safeInline(alt)}](${/[\s<>]/.test(url) ? `<${url}>` : url}${title ?? ''})`);
        return `\uE050${images.length - 1}\uE051`;
      });
    }
    // a body that starts with a key renderDoc reads as metadata (Summary: …) keeps it as text
    const first = lines.findIndex((l) => l.trim());
    if (first >= 0 && !code[first]) lines[first] = lines[first].replace(DOC_META, '$1\\:');
    // ---- the body, a FORD doc, with |media| the path from this page to the media
    const ids = new Set();
    const doc = renderDoc([{ dir: 'before', line: page.start, lines }], {
      style: 'ford', resolve, aliases, math: options.math, languages: options.languages, headings: { ids },
      // (a link to ../page/x.html that is left is one that `target` found broken)
      page: toPage && ((at, hash, written) => (written.startsWith('|') ? toPage(at, hash, written) : { url: written })),
      report: (d) => note({ code: d.code, severity: d.severity, file,
        line: expanded.origins[d.line - page.start] ?? page.start, message: d.message }),
    });
    for (const [tag] of doc.body.matchAll(/<[a-z][^<>]*>/gi)) {
      const places = /^<a\s/i.test(tag) ? /\s(?:id|name)="([^"]*)"/gi : /\sid="([^"]*)"/gi;
      for (const m of tag.matchAll(places)) ids.add(m[1]);
    }
    return { body: doc.body.replace(LIFTED, (m, n) => images[Number(n)] ?? ''), ids };
  };
  return { scan, convert, copies, rel };
}

/**
 * The pages as buildPages' pageFiles takes them, each with `ids`: what its headings and its HTML are anchored by, for
 * the links that name one. It is read once, when such a link asks for it, with the `resolve` and `aliases` that the
 * pages are rendered with, as a heading can hold a [[link]] or an alias.
 * @param {{ dir: string, out?: string, baseUrl?: string, media?: string }} pages
 * @param {GuideOptions} [options]
 * @returns {Array<{ file: string, title?: string, ids: (links: object) => Set<string> }>}
 */
export function guideFiles(pages, options = {}) {
  const { scan, convert } = converter(pages, options);
  return scan.pageFiles.map((f, k) => {
    let ids = null;
    return { ...f, ids: (links) => (ids ??= convert(scan.pages[k], { links, note: () => {} }).ids) };
  });
}

/**
 * Converts a folder of FORD pages (pages.dir) into MDX pages under pages.out (SPEC §2.9). Each page gets front matter
 * with its metadata's title, author and date, the banner that names its file, a quiet line with the author and date,
 * and its body: includes read as FORD reads them (on every line, code included, from md_base_dir, else from the
 * page's folder, only from under the root), relative links to other pages (FORD's `other.html`, `other.md`, a folder)
 * at their URLs, FORD's links one folder up (`../index.html`, `../lists/x.html`, `../media/x`, `../module/name.html`)
 * where the reference has them, then rendered as a FORD doc (renderDoc) whose headings stay headings with ids unique
 * on the page, made as FORD makes them.
 * `metas` holds each folder's meta.json: the index page's title, and the pages and folders in ordered_subpage's order,
 * then by title. `copies` holds the files to copy to the same relative place (the files a page links to among them).
 * `diagnostics`: link-unresolved (a [[link]], a relative link to no page or file, or one to a place that its page
 * lacks, which then leads to the page) and alias-unknown, at the page's file and line; subpage-missing (an
 * ordered_subpage entry that is not there); copy-skipped (a file fumadocs would read as content, not copied).
 * @param {{ dir: string, out?: string, baseUrl?: string, media?: string }} pages
 * @param {GuideOptions} [options]
 * @returns {{ pages: Array<{ path: string, url: string, title: string, mdx: string }>,
 *   metas: Array<{ path: string, data: { title?: string, pages: string[] } }>,
 *   copies: Array<{ path: string, from: string }>,
 *   diagnostics: Array<{ code: string, severity: 'warning' | 'info', file: string, line: number, message: string }> }}
 */
export function buildGuides(pages, options = {}) {
  const { scan, convert, copies, rel } = converter(pages, options);
  // the diagnostics, once each
  const found = new Map();
  const note = (d) => {
    const key = `${d.code}\0${d.file}\0${d.line}\0${d.message}`;
    if (!found.has(key)) found.set(key, d);
  };
  for (const s of scan.skipped) note(copySkipped(rel(s.from), s.kind));
  const links = { resolve: options.resolve, aliases: options.aliases ?? {} };
  const files = options.pageFiles ?? guideFiles(pages, { ...options, scan });
  const how = { links, note, files, toPage: pageLinker(files, scan.baseUrl, links) };
  const out = scan.pages.map((page) => {
    const body = convert(page, how).body;
    const front = [`title: ${yamlString(page.title)}`];
    if (page.author) front.push(`author: ${yamlString(page.author)}`);
    if (page.date) front.push(`date: ${yamlString(page.date)}`);
    const byline = [page.author && `Author: ${escapeText(page.author, { links: false })}`,
      page.date && `Date: ${escapeText(page.date, { links: false })}`].filter(Boolean).join(' · ');
    const banner = `{/* Generated by fumadocs-fortran from ${rel(page.abs).replace(/\*\//g, '* /')}. Do not edit. */}`;
    const text = [byline && `<small>${byline}</small>`, body].filter(Boolean).join('\n\n');
    return {
      path: page.path, url: page.url, title: page.title,
      mdx: `---\n${front.join('\n')}\n---\n\n${banner}\n\n${text ? `${text}\n` : ''}`,
    };
  });

  // ---- each folder's meta.json: ordered_subpage first, then the pages and folders by title
  const byFolder = new Map(scan.folders.map((f) => [f.rel, f]));
  const metas = [];
  const order = (a, b) => {
    const x = a.title.toLowerCase();
    const y = b.title.toLowerCase();
    return x < y ? -1 : x > y ? 1 : a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
  };
  for (const folder of scan.folders) {
    const index = folder.pages.find((p) => p.index);
    const items = [
      ...folder.pages.filter((p) => !p.index).map((p) => ({ slug: p.name, title: p.title, file: `${p.name}.md` })),
      ...folder.folders.map((r) => {
        const sub = byFolder.get(r)?.pages.find((p) => p.index);
        return { slug: path.posix.basename(r), title: sub?.title ?? path.posix.basename(r), folder: true };
      }),
    ];
    const first = [];
    for (const o of index?.ordered ?? []) {
      const name = o.value.replace(/\/+$/, '');
      if (name === 'index.md') continue;
      const item = items.find((x) => (x.folder ? x.slug === name : x.file === name || x.slug === name));
      if (item) {
        if (!first.includes(item)) first.push(item);
        continue;
      }
      note({ code: 'subpage-missing', severity: 'warning', file: rel(index.abs), line: o.line,
        message: `ordered_subpage names ${name}: no page or folder of pages of that name is next to this index.md` });
    }
    const rest = items.filter((x) => !first.includes(x)).sort(order);
    metas.push({
      path: join(folder.rel, 'meta.json'),
      data: { ...(index?.titled ? { title: index.title } : {}), pages: [...first, ...rest].map((x) => x.slug) },
    });
  }

  const byPlace = (a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : a.line - b.line);
  return { pages: out, metas, copies: [...copies.values()], diagnostics: [...found.values()].sort(byPlace) };
}
