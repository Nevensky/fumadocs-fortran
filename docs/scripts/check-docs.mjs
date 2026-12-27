// Checks the documentation's pages against the code they describe and against the house rules, before a build (the
// site's prebuild) and in npm test (test/site.test.mjs). Some have checks of their own, which the prebuild runs beside
// this one: Command line (check-cli.mjs), JavaScript API (check-api.mjs), the examples of Doc comments and the generated
// tables (gen-examples.mjs --check), and the README and the contributor guide (check-readme.mjs). A page is read with
// the Markdown partials it includes. This one checks:
// - Components (reference/components.mdx) against types/react.d.ts, types/mermaid.d.ts and style.css: each
//   component's "Props of" table holds the props its interface declares and no other, with required: true on those
//   that are not optional, and the default a prop's doc comment gives as a value; each kind of FortranBadgeKind is
//   drawn live and named in the kind prop; Styling names every --fdf-* custom property the stylesheet sets, and none it
//   lacks;
// - Doc-comment syntax (agents/doc-comments.mdx) against src/docs/index.js: each keyword of its lists (FORD_META, DOXY
//   and ENV, then MIDLINE, DROPPED, FORD's environments and the commands renderDoxygen and INLINE_RE read) is a word
//   of the page's code, and so are \f$ and \f[ (docKeywords, which gen-examples' keyword table shares);
// - Reading and preprocessing (agents/reading.mdx) against src/source/reader.js: its Directives section (#directives)
//   names the sentinels of SENTINEL, FIXED_SENTINEL, VENDOR and FIXED_VENDOR, and no other directive (checkSentinels,
//   which the generate phase shares);
// - the model's schema against the IR section of Low-level API and model (check-ir.mjs's checkIR);
// - the versions: the table of tested versions on Limits (agents/limits.mdx, #versions) gives docs/package.json's for
//   this site, those of ci.yml's Shiki job for the grammars' tests and Get started's for create-fumadocs-app (the
//   contributor guide links that table); every create-fumadocs-app version is the one Get started runs;
// - the pages of Complete rules (agents/) say the version they describe: package.json's, or a later one marked
//   (unreleased); they are plain Markdown, with no component but the partials they include, and an explicit id on
//   every heading;
// - the root meta.json's description is appDescription (docs/lib/shared.ts);
// - Get started's steps end, by their cd commands, in the top folder they start in, where the guides' commands run;
// - every hand-written page: a title without code font; a description of at most 107 characters, quoted when it holds
//   ': '; no heading of depth 1, as the title is the page's h1 (lib/source.ts drops those of the files a page
//   includes); no code font in a heading; a step heading (## 1. Create the site) with its explicit [#id], which
//   remarkSteps needs; shell blocks of one command each, with no $ prompt; a deep dive (<Accordion>) inside
//   <Accordions>, as fumadocs-ui's Accordion throws at render outside one, which fails the build; no link to a page
//   that moved (movedPages in docs/lib/shared.ts), but to its new address; each link to a heading, [text](#id) or
//   (/docs/page#id) and href="…" alike, names an id its hand-written page has (headingIds: github-slugger's slugs, as
//   Fumadocs makes them, and explicit [#id] ids; a generated page's links are check-links'); and, on the pages, the
//   README and the contributor guide, no fumadocs-fortran command that the help lacks;
// - the meta files: each entry names a page or a folder (a path such as ../reference/doc-comments lists a page of
//   another folder), each separator has a page under it, and each page and folder is listed by some meta file (or
//   taken by "..."), so that none goes missing from the sidebar, but a page that moved, whose file goes; a folder
//   counts when it holds a page or a meta file, so a folder of images (a FORD project's media) needs no entry;
// - the pages that moved (movedPages): each moves to a heading of a page that exists, and its own file is gone;
// - the table of contents' column: the docs pages' component (app/docs/[[...slug]]/page.tsx) renders, before
//   DocsPage, a hidden element with the class that gives fumadocs-ui's layout its TOC column, on the pages where
//   DocsPage shows a TOC (those that are not full), so that a long page has the column from its first paint rather
//   than from its TOC, which comes after the article; the class is fumadocs-ui's own, when the site's packages are
//   installed;
// - the brief (agents/index.mdx) against Troubleshooting: its Failures and fixes (#failures) links every entry of
//   guides/troubleshooting.mdx (each ### heading's id);
// - the house style (DOCS-PLAN §4.6), which fails the check (STYLE_FAILS; warnings while it was false): each page's
//   prose words within its budget (failing at 10% over) and its deep dives' within a quarter of it; none of the words
//   the style drops; no paragraph over 80 words and at most 5% of sentences over 30, outside tables, code and Complete
//   rules; at most one Callout, none titled Status. STYLE_EXCEPTIONS holds the exceptions, each with its reason.
// The 120-character rule for prose lines is test/site.test.mjs's. report-repeats.mjs lists the passages two pages share
// (one home per fact), and each page's words against its budget, for an editor to judge.
//
//   node docs/scripts/check-docs.mjs [repository root]
//
// It needs no packages: fumadocs-ui's table of contents is read as a file, and only when the site has it installed. It
// exits 1 when it finds a problem, printing one line per problem with its file and line, after the style's warnings.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { docDefault, parseDts } from './check-api.mjs';
import { CODE_SPAN, codeSpans, parseHelp, readBlocks, withIncludes } from './check-cli.mjs';
import { checkIR } from './check-ir.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const CONTENT = 'docs/content/docs';
const SHARED = 'docs/lib/shared.ts';
const SHELL = new Set(['bash', 'sh', 'shell', 'console', 'zsh']);
/** The files the README rules of check-readme.mjs cover, whose commands this checks too. */
const MARKDOWN = ['README.md', 'docs/CONTRIBUTING.md'];
/** The docs pages' component, whose DocsPage shows the table of contents. */
const DOCS_PAGE = 'docs/app/docs/[[...slug]]/page.tsx';
/** The pages of Complete rules, and the three whose sections the code binds. */
const AGENTS = 'agents/';
const KEYWORDS_PAGE = 'agents/doc-comments.mdx';
const READING_PAGE = 'agents/reading.mdx';
const LIMITS_PAGE = 'agents/limits.mdx';
/** The brief, whose Failures and fixes (#failures) links every entry of Troubleshooting. */
const BRIEF = { page: 'agents/index.mdx', section: 'failures', troubleshooting: 'guides/troubleshooting.mdx' };
/** The page that creates the site and installs the package, whose create-fumadocs-app version the others repeat. */
const GET_STARTED = 'get-started.mdx';
/**
 * A class that sets the docs layout's TOC column, xl:layout:[--fd-toc-width:268px]: fumadocs-ui's layout variant
 * (#nd-docs-layout:has(> &), from its css/lib/base.css) with its breakpoint and the column's width.
 */
const TOC_COLUMN = /(?<![\w:-])(?:[\w-]+:)*layout:\[--fd-toc-width:[^\]\s"'`]+\]/;

/**
 * fumadocs-ui's table of contents for the docs layout, as the site resolves it from docs/: the file, its version and
 * the column classes of #nd-toc and #nd-toc-placeholder (null for an element it lacks, '' for one without the class),
 * or null when the site's packages are not installed.
 */
function fumadocsToc(root) {
  let file;
  try {
    file = createRequire(path.join(root, 'docs', 'package.json')).resolve('fumadocs-ui/layouts/docs/page/slots/toc');
  } catch {
    return null;
  }
  const text = fs.readFileSync(file, 'utf8');
  let version = null;
  try {
    const dir = file.slice(0, file.lastIndexOf(`${path.sep}dist${path.sep}`));
    version = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).version ?? null;
  } catch {
    // the version only names it in the messages
  }
  const columnOf = (id) => {
    const at = text.search(new RegExp(`\\bid:\\s*"${id}"`));
    if (at < 0) return null;
    const cls = /className:\s*(?:cn\(\s*)?"([^"]*)"/.exec(text.slice(at, at + 2000));
    return cls ? (TOC_COLUMN.exec(cls[1])?.[0] ?? '') : '';
  };
  return { file, version, toc: columnOf('nd-toc'), placeholder: columnOf('nd-toc-placeholder') };
}

/**
 * Whether a page under content/docs is generated: lib/source.ts's isGenerated, every page under showcase/ but its index
 * (the showcases' references and the sources page).
 */
export const generated = (rel) => rel.startsWith('showcase/') && rel !== 'showcase/index.mdx';

/**
 * The lines of a Markdown or MDX text, each with whether it lies in a code block: fence is 'open', 'in' or 'close' for
 * a block's lines, '' outside, 'front' in the front matter; lang is the block's language.
 */
export function scan(text) {
  const out = [];
  const lines = text.split('\n');
  let i = 0;
  if (lines[0] === '---') {
    const end = lines.indexOf('---', 1);
    for (; i <= end; i++) out.push({ line: lines[i], n: i + 1, fence: 'front', lang: '' });
  }
  let fence = '';
  let lang = '';
  for (; i < lines.length; i++) {
    const line = lines[i];
    const t = line.trim();
    const open = /^(`{3,}|~{3,})(.*)$/.exec(t);
    if (fence) {
      if (open && open[1][0] === fence[0] && open[1].length >= fence.length && !open[2].trim()) {
        out.push({ line, n: i + 1, fence: 'close', lang });
        fence = '';
      } else out.push({ line, n: i + 1, fence: 'in', lang });
      continue;
    }
    // a backtick fence's info string holds no backtick (CommonMark): ```` ```mermaid ```` in a line is inline code
    if (open && !(open[1][0] === '`' && open[2].includes('`'))) {
      fence = open[1];
      lang = open[2].trim().split(/\s+/)[0].toLowerCase();
      out.push({ line, n: i + 1, fence: 'open', lang });
    } else out.push({ line, n: i + 1, fence: '', lang: '' });
  }
  return out;
}

/** A string constant of a module, `export const name = '…'`, with its escapes read, or null. */
function constant(text, name) {
  const m = new RegExp(`export const ${name}\\s*=\\s*(['"\`])((?:\\\\.|(?!\\1)[^\\\\])*)\\1`).exec(text ?? '');
  return m ? m[2].replace(/\\(.)/g, '$1') : null;
}

/** The line of an offset in a text. */
const lineAt = (text, offset) => text.slice(0, offset).split('\n').length;

/** The pages (.mdx and .md) under a folder, as paths from it, sorted. */
export function pagesUnder(dir, rel = '') {
  const out = [];
  let entries;
  try {
    entries = fs.readdirSync(path.join(dir, rel), { withFileTypes: true });
  } catch {
    return out;
  }
  for (const d of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const p = rel ? `${rel}/${d.name}` : d.name;
    if (d.isDirectory()) out.push(...pagesUnder(dir, p));
    else if (/\.mdx?$/.test(d.name)) out.push(p);
  }
  return out;
}

/** The section of a page under a heading of the given text (without its [#id]), up to the next heading as deep. */
function sectionOf(text, heading) {
  const lines = text.split('\n');
  const at = lines.findIndex((l) => /^#{1,6}\s/.test(l) && l.replace(/\s*\[#[^\]]+\]\s*$/, '').replace(/^#+\s+/, '')
    === heading);
  if (at < 0) return null;
  const depth = /^#+/.exec(lines[at])[0].length;
  let end = at + 1;
  while (end < lines.length && !(new RegExp(`^#{1,${depth}}\\s`).test(lines[end]))) end++;
  return { text: lines.slice(at, end).join('\n'), line: at + 1 };
}

/**
 * The props of a TypeTable: the keys of its type={{ … }} object, each with its line, whether its own object says
 * required: true, and its default when that is a string. Strings are passed over whole, so a description may hold
 * anything.
 */
function typeTableProps(src, firstLine) {
  const at = src.search(/\btype=\{\{/);
  if (at < 0) return null;
  const props = new Map();
  const re = /'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|`(?:\\.|[^`\\])*`|([A-Za-z_$][\w$]*)\s*:|[{}]/g;
  re.lastIndex = src.indexOf('{', at) + 1;
  let depth = 0;
  let current = null;
  for (let m = re.exec(src); m; m = re.exec(src)) {
    if (m[0] === '{') depth++;
    else if (m[0] === '}') {
      depth--;
      if (depth === 0) break;
      if (depth === 1) current = null;
    } else if (m[1] && depth === 1) {
      current = m[1];
      props.set(current, { required: false, line: firstLine + lineAt(src, m.index) - 1 });
    } else if (m[1] === 'required' && depth === 2 && current) {
      props.get(current).required = /^\s*true\b/.test(src.slice(re.lastIndex));
    } else if (m[1] === 'default' && depth === 2 && current) {
      const s = /^\s*(['"`])((?:\\.|(?!\1)[^\\])*)\1/.exec(src.slice(re.lastIndex));
      if (s) props.get(current).default = s[2].replace(/\\(.)/g, '$1');
    }
  }
  return props;
}

/** A value as code, without the quotes of a string. */
const bare = (s) => String(s).trim().replace(/^(['"])(.*)\1$/, '$2');

/** How many folders below the one it starts in a page's shell blocks leave the reader, by their cd commands. */
function cdDepth(text) {
  let depth = 0;
  for (const { line, fence, lang } of scan(text)) {
    const m = fence === 'in' && SHELL.has(lang) ? /^\s*cd\s+(\S+)\s*$/.exec(line) : null;
    if (!m) continue;
    for (const part of m[1].split('/').filter((p) => p && p !== '.')) depth += part === '..' ? -1 : 1;
  }
  return depth;
}

/** A dependency's exact version as package.json gives it: ^1.2.3, 1.2.3 and npm:@scope/name@1.2.3 give 1.2.3. */
const pinOf = (spec) => /(\d+\.\d+\.\d+)\s*$/.exec(String(spec ?? ''))?.[1] ?? null;

/**
 * The table of tested versions: the first table of Limits' section #versions, a row a package and the version it is
 * tested at, whose third column says by what: "this site" (docs/package.json), "CI's grammar tests" (ci.yml's Shiki
 * job) or "Get started" (its create-fumadocs-app command).
 */
const VERSIONS = { page: LIMITS_PAGE, section: 'versions' };
const versionsAgainst = (by) => (/\bsite\b/i.test(by) ? 'site' : /grammar|shiki/i.test(by) ? 'ci'
  : /get started/i.test(by) ? 'scaffold' : null);

/** A section of a page by its explicit id: the heading's line, and its text up to the next heading as deep. */
function sectionById(text, id) {
  const lines = text.split('\n');
  const at = lines.findIndex((l) => new RegExp(`^#{1,6}\\s.*\\[#${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\]\\s*$`)
    .test(l));
  if (at < 0) return null;
  const depth = /^#+/.exec(lines[at])[0].length;
  let end = at + 1;
  while (end < lines.length && !(new RegExp(`^#{1,${depth}}\\s`).test(lines[end]))) end++;
  return { text: lines.slice(at, end).join('\n'), line: at + 1 };
}

/**
 * github-slugger's slugs, which Fumadocs' remarkHeading gives a page's headings: lower case, without the characters
 * that are not letters, marks, digits, connectors, hyphens or spaces, each space a hyphen; a repeat takes -1, -2.
 */
export function slugger() {
  const seen = new Map();
  return (text) => {
    const base = text.toLowerCase().replace(/[^\p{L}\p{M}\p{N}\p{Pc}\- ]/gu, '').replace(/ /g, '-');
    let slug = base;
    while (seen.has(slug)) {
      seen.set(base, seen.get(base) + 1);
      slug = `${base}-${seen.get(base)}`;
    }
    seen.set(slug, 0);
    return slug;
  };
}

/**
 * A heading's text as remarkHeading reads it: links (inline, [text][ref] and [text]), code and emphasis reduced to their
 * words, tags dropped. An underscore inside a word opens no emphasis (CommonMark), so media_dir keeps its own.
 */
const headingText = (s) => s
  .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
  .replace(/!?\[([^\]]*)\]\[[^\]]*\]/g, '$1')
  .replace(/\[([^\]]*)\]/g, '$1')
  .replace(/`([^`]*)`/g, '$1')
  .replace(/(\*\*|\*)(?=\S)([^*]*?\S)\1/g, '$2')
  .replace(/(?<![\p{L}\p{N}])(__?)(?=\S)(.+?\S)\1(?![\p{L}\p{N}])/gu, '$2')
  .replace(/<[^>]+>/g, '')
  .trim();

/**
 * The ids of a page's headings outside its code, as Fumadocs gives them: each explicit [#id], or the heading's text as
 * github-slugger's slug, counted in the page's order so that a repeat takes -1; and each id="…" attribute.
 */
export function headingIds(text) {
  const slug = slugger();
  const ids = new Set();
  for (const { line, fence } of scan(text)) {
    if (fence) continue;
    const h = /^#{1,6}\s+(.*?)\s*$/.exec(line);
    if (h) {
      const id = /\s*\[#([^\]\s]+)\]$/.exec(h[1]);
      if (id) {
        slug(id[1]);
        ids.add(id[1]);
      } else ids.add(slug(headingText(h[1])));
    }
    for (const m of line.matchAll(/\bid=["']([^"']+)["']/g)) ids.add(m[1]);
  }
  return ids;
}

/**
 * The keyword lists of src/docs/index.js, each with its words: FORD's metadata keys (FORD_META), the commands that
 * make a comment Doxygen's (DOXY), the environments (ENV, and FORD's @note … @endnote), the commands that start a
 * section mid-line (MIDLINE), those left out (DROPPED), those renderDoxygen reads, with the blocks of code (BLOCK), and
 * the inline ones (INLINE_RE).
 * A regex alternation's word with an optional last letter gives both (returns? gives return and returns). `problems`
 * names a list that was not found. gen-examples writes the lists into the keyword table of Doc-comment syntax.
 * @param {string} engine src/docs/index.js
 */
export function docKeywords(engine) {
  const problems = [];
  const lists = [];
  const list = (id, label, words) => lists.push({ id, label, words: [...new Set(words)] });
  const grab = (re, what) => {
    const m = re.exec(engine);
    if (!m) problems.push(`src/docs/index.js: ${what} not found, so its keywords are not checked: change check-docs.mjs`);
    return m?.[1] ?? '';
  };
  const expand = (alt) => alt.split('|').flatMap((w) => {
    const t = w.replace(/\\s\+\\S\+|\\s\+\(\?:.*$|\\b.*$|\\s.*$/g, '').replace(/[()^$\\]/g, '');
    if (!/^[a-z_]+s?\??$/i.test(t)) return [];
    return t.endsWith('?') ? [t.slice(0, -2), t.slice(0, -1)] : [t];
  });
  const alternations = (re) => [...re.matchAll(/\(([a-z|?]+)\)/g)].flatMap((g) => expand(g[1]));
  const allWords = (re) => [...alternations(re), ...[...re.matchAll(/(?<!\\)\b[a-z]{2,}\b/g)].map((m) => m[0])];
  list('FORD_META', "FORD's metadata keys, the key: value lines that open a FORD doc comment",
    [...grab(/const FORD_META = new Set\(\[([\s\S]*?)\]\)/, 'FORD_META').matchAll(/'([^']+)'/g)].map((m) => m[1]));
  list('DOXY', "Doxygen's commands: one of them makes a comment Doxygen's", alternations(grab(/const DOXY = \/(.*)\/m;/,
    'DOXY')));
  list('ENV', 'Environments, shown as callouts', [...grab(/const ENV = \{(.*)\};/, 'ENV').matchAll(/(\w+): \[/g)]
    .map((m) => m[1]));
  list('FORD_ENV', "FORD's environments, @note to @endnote", allWords(grab(/const NOTE = \/\^\\s\*@\((note[^)]*)\)/,
    "FORD's environments")));
  list('MIDLINE', 'Commands that start a section in the middle of a line', allWords(grab(/const MIDLINE = \/(.*)\/;/,
    'MIDLINE')));
  list('DROPPED', "Commands left out, which steer Doxygen's own output", allWords(grab(/const DROPPED = \/(.*)\/;/,
    'DROPPED')));
  // \verbatim and \code, each with its end mark
  const blocks = expand(grab(/const BLOCK = \/\[@\\\\\]\(([a-z|]+)\)/, 'BLOCK'));
  const at = engine.indexOf('function renderDoxygen');
  if (at < 0) problems.push('src/docs/index.js: renderDoxygen not found, so its commands are not checked: change check-docs.mjs');
  const doxygen = at < 0 ? '' : engine.slice(at, engine.indexOf('/** Author, date and version'));
  list('renderDoxygen', "Doxygen's commands read", [
    ...blocks.flatMap((w) => [w, `end${w}`]),
    ...[...doxygen.matchAll(/\[@\\\\\]\(([a-z|?]+)\)/g)].flatMap((m) => expand(m[1])),
    ...[...doxygen.matchAll(/\[@\\\\\]([a-z]+)(\??)/g)].flatMap((m) => (m[2] ? [m[1].slice(0, -1), m[1]] : [m[1]])),
  ]);
  const from = engine.indexOf('const INLINE_RE');
  if (from < 0) problems.push('src/docs/index.js: INLINE_RE not found, so its commands are not checked: change check-docs.mjs');
  const inline = from < 0 ? '' : engine.slice(from, engine.indexOf("].join('|'), 'g');", from));
  list('INLINE_RE', 'Inline commands', [
    ...[...inline.matchAll(/\(\?<\w+>([a-z|]+)\)/g)].flatMap((m) => expand(m[1])),
    ...[...inline.matchAll(/\[@\\\\\]([a-z]+)\\\\s/g)].map((m) => m[1]),
  ]);
  return { lists, problems };
}

/** Doxygen's maths, which the keyword table and the page's code name. */
export const DOXYGEN_MATHS = ['\\f$', '\\f['];

/**
 * The directives src/source/reader.js reads, as Reading and preprocessing lists them: free form !$omp and its kin
 * (SENTINEL), fixed form c$omp, *$omp and !$omp and their kin (FIXED_SENTINEL), and the vendors' !dir$ and kin in free
 * form (VENDOR) and dir$ and kin after c, C, * or ! in fixed form (FIXED_VENDOR); `known`, besides them, the other code
 * the section may name: OpenMP's conditional lines, the continuation marks, the sentinels' words alone and the flags
 * and config keys that make !$ lines code. Null when a list is not found.
 * @param {string} reader src/source/reader.js
 */
export function readerSentinels(reader) {
  const alternatives = (name) => {
    const m = new RegExp(`const ${name} = /([^\\n]*)/[a-z]*;`).exec(reader);
    const group = m && /\(([a-z|]+)\)/.exec(m[1]);
    return group ? group[1].split('|') : null;
  };
  const lists = {
    free: alternatives('SENTINEL'), fixed: alternatives('FIXED_SENTINEL'),
    vendor: alternatives('VENDOR'), fixedVendor: alternatives('FIXED_VENDOR'),
  };
  if (!Object.values(lists).every(Boolean)) return null;
  const want = {
    free: lists.free.map((w) => `!$${w}`),
    fixed: lists.fixed.flatMap((w) => [`c$${w}`, `*$${w}`, `!$${w}`]),
    vendor: lists.vendor.map((w) => `!${w}$`),
    fixedVendor: lists.fixedVendor.map((w) => `${w}$`),
  };
  const all = [...new Set(Object.values(want).flat())];
  const known = new Set([...all, ...Object.values(lists).flat(), '!$', 'c$', '*$', '&', '0', 'c', 'C', '*', '!',
    '-D _OPENMP', '-fopenmp', 'cpp.macros', 'cpp.command', '--all-branches', '!$cuf kernel do']);
  return { lists, want, all, known };
}

/**
 * Reading and preprocessing's Directives section (#directives, with the partials it includes) against
 * src/source/reader.js: every sentinel it reads named as code, and no other directive. Returns the problems, each with
 * its file and line, and `count`, the sentinels checked. The generate phase of test-get-started runs it too.
 * @param {string} [root] the repository
 */
export function checkSentinels(root = ROOT) {
  const problems = Object.assign([], { count: 0 });
  const rel = `${CONTENT}/${READING_PAGE}`;
  const file = path.join(root, rel);
  if (!fs.existsSync(file)) {
    problems.push(`${rel}: missing, so the directives src/source/reader.js reads are not checked`);
    return problems;
  }
  const page = withIncludes(file, { base: root });
  const section = sectionById(page.text, 'directives');
  const sentinels = readerSentinels(fs.readFileSync(path.join(root, 'src/source/reader.js'), 'utf8'));
  if (!section) problems.push(`${rel}: no section with the id directives (## … [#directives]), which lists the directives read`);
  else if (!sentinels) {
    problems.push('src/source/reader.js: SENTINEL, FIXED_SENTINEL, VENDOR or FIXED_VENDOR not found: change check-docs.mjs');
  } else {
    const named = new Set(codeSpans(section.text));
    const where = page.where(section.line);
    for (const w of sentinels.all) {
      problems.count++;
      if (!named.has(w)) problems.push(`${where}: the directives lack ${w}, which src/source/reader.js reads`);
    }
    for (const s of named) {
      if (!sentinels.known.has(s)) problems.push(`${where}: the directives name ${s}, which src/source/reader.js does not read`);
    }
  }
  return problems;
}

/**
 * The pages that moved, as docs/lib/shared.ts's movedPages gives them, read as text (it is TypeScript): old slug →
 * new address. Empty when the file or the map is not there.
 * @param {string} [root] the repository
 */
export function movedPages(root = ROOT) {
  const out = new Map();
  let text = '';
  try {
    text = fs.readFileSync(path.join(root, SHARED), 'utf8');
  } catch {
    return out;
  }
  const body = /export const movedPages\b[^=]*=\s*\{([\s\S]*?)\};/.exec(text)?.[1] ?? '';
  for (const m of body.matchAll(/(['"])([^'"]+)\1\s*:\s*(['"])([^'"]+)\3/g)) out.set(m[2], m[4]);
  return out;
}

/** The version a page of Complete rules says it describes: `Describes fumadocs-fortran X`, maybe (unreleased). */
const VERSION_LINE = /^Describes fumadocs-fortran (\d+\.\d+\.\d+)( \(unreleased\))?\.?$/m;
/** Whether version a comes after version b. */
const later = (a, b) => {
  const x = a.split('.').map(Number);
  const y = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
};

// ---------------------------------------------------------------- the house style (DOCS-PLAN §4.6)

/**
 * Whether the style's findings fail the check: false while the docs were rewritten, when they were warnings; true
 * since DOCS-PLAN §8's Batch C.
 */
export const STYLE_FAILS = true;

/**
 * The prose words each page may have (DOCS-PLAN §3.1), by its path under content/docs, or from the repository's top
 * folder for the files outside it; a page that is not here has no budget. A budget fails at 10% over, and its deep
 * dives (Accordion) may take a quarter of it.
 */
export const BUDGETS = {
  'index.mdx': 350, 'get-started.mdx': 900, 'guides/site-setup.mdx': 450, 'guides/preprocessing.mdx': 600,
  'guides/generate.mdx': 800, 'reference/doc-comments.mdx': 1000, 'guides/embed.mdx': 400,
  'guides/from-ford-doxygen.mdx': 900, 'guides/github-pages.mdx': 700, 'guides/large-references.mdx': 900,
  'guides/troubleshooting.mdx': 1800, 'reference/cli.mdx': 2000, 'reference/configuration.mdx': 1000,
  'reference/javascript.mdx': 2000, 'reference/components.mdx': 2000, 'reference/highlighting.mdx': 700,
  'reference/generated-files.mdx': 900, 'how-it-works.mdx': 900, 'showcase/index.mdx': 200, 'agents/index.mdx': 1000,
  'README.md': 250, 'docs/README.md': 300, 'docs/CONTRIBUTING.md': 2000,
};
/** Budgets that pages share: the five pages of complete rules, mostly tables. */
export const SHARED_BUDGETS = [{
  name: 'the five pages of complete rules', budget: 5000,
  pages: ['agents/doc-comments.mdx', 'agents/reading.mdx', 'agents/api.mdx', 'agents/ford-doxygen.mdx', 'agents/limits.mdx'],
}];
/** The words and phrases the style drops (W2), matched on word boundaries, in any case; and "step N" in prose. */
const DROPPED_WORDS = ['you can', 'simply', 'just', 'easily', 'please', 'note that', 'in other words', 'it is worth',
  'this page', 'the following', 'see below', 'the table above', 'now', 'currently'];
/**
 * The exceptions to the style's rules, each with its reason: { file (under content/docs, or from the top folder),
 * rule ('budget', 'deep-dives', 'words', 'paragraph', 'sentences', 'callouts'), words (for 'words': those allowed),
 * reason }.
 */
export const STYLE_EXCEPTIONS = [
  { file: 'changelog.mdx', rule: '*', reason: 'it includes CHANGELOG.md, whose entries record each release as written' },
  { file: 'contributing.mdx', rule: '*', reason: 'it includes docs/CONTRIBUTING.md, which is checked as itself' },
];
/** The JSX elements whose text is prose: callouts, deep dives, steps, tabs and cards. */
const PROSE_ELEMENTS = new Set(['Callout', 'Accordion', 'Accordions', 'Steps', 'Step', 'Tabs', 'Tab', 'Cards', 'Card']);

/**
 * A page's prose, line for line: its text with what is no prose blanked (front matter, code blocks, tables, MDX
 * comments, includes, JSX tags and expressions, and the text of elements other than PROSE_ELEMENTS), inline code
 * kept; and, line for line too, the text inside an Accordion (a deep dive). With `tables`, a table's rows are kept as
 * prose, their pipes with them, and only its delimiter row is blanked (report-repeats.mjs reads the cells).
 */
export function proseOf(text, { tables = false } = {}) {
  const out = text.split('');
  const deep = new Array(text.length).fill(false);
  const blank = (from, to) => {
    for (let k = from; k < to && k < out.length; k++) if (out[k] !== '\n') out[k] = ' ';
  };
  // the front matter
  let i = 0;
  if (text.startsWith('---\n')) {
    const end = text.indexOf('\n---', 4);
    i = end < 0 ? text.length : end + 4;
    blank(0, i);
  }
  const stack = [];
  const lineStart = (k) => k === 0 || text[k - 1] === '\n';
  while (i < text.length) {
    if (lineStart(i)) {
      const rest = text.slice(i, text.indexOf('\n', i) < 0 ? text.length : text.indexOf('\n', i));
      const fence = /^\s*(`{3,}|~{3,})(.*)$/.exec(rest);
      if (fence && !(fence[1][0] === '`' && fence[2].includes('`'))) {
        // to the closing fence's line end
        const close = new RegExp(`\\n\\s*\\${fence[1][0]}{${fence[1].length},}\\s*(?=\\n|$)`, 'g');
        close.lastIndex = i + rest.length;
        const m = close.exec(text);
        const end = m ? m.index + m[0].length : text.length;
        blank(i, end);
        i = end;
        continue;
      }
      if (/^\s*\|/.test(rest) && (!tables || /^\s*\|?(?:\s*:?-+:?\s*\|)+\s*:?-*:?\s*$/.test(rest))) {
        blank(i, i + rest.length);
        i += rest.length;
        continue;
      }
    }
    const c = text[i];
    if (c === '`') {
      // inline code: its text is prose, and no JSX
      const run = /^`+/.exec(text.slice(i))[0];
      const close = text.indexOf(run, i + run.length);
      const para = text.indexOf('\n\n', i);
      if (close > 0 && (para < 0 || close < para)) {
        const inside = stack.every((e) => PROSE_ELEMENTS.has(e));
        if (!inside) blank(i, close + run.length);
        for (let k = i; k < close + run.length; k++) deep[k] = stack.includes('Accordion');
        i = close + run.length;
        continue;
      }
    }
    if (c === '{') {
      // an MDX comment or expression, to its closing brace
      let depth = 0;
      let k = i;
      for (; k < text.length; k++) {
        const d = text[k];
        if (d === '"' || d === "'" || d === '`') k = Math.max(k, text.indexOf(d, k + 1));
        else if (d === '{') depth++;
        else if (d === '}' && --depth === 0) break;
      }
      blank(i, k + 1);
      i = k + 1;
      continue;
    }
    if (c === '<' && /^<\/?[A-Za-z]/.test(text.slice(i, i + 3))) {
      // a JSX tag: to its >, past quoted values and {…} expressions
      let k = i + 1;
      let depth = 0;
      for (; k < text.length; k++) {
        const d = text[k];
        if (depth === 0 && (d === '"' || d === "'")) k = Math.max(k, text.indexOf(d, k + 1));
        else if (d === '{') depth++;
        else if (d === '}') depth--;
        else if (d === '>' && depth === 0) break;
      }
      const tag = text.slice(i, k + 1);
      const name = /^<\/?([A-Za-z][\w.]*)/.exec(tag)[1];
      if (name === 'include' && !tag.startsWith('</')) {
        const end = text.indexOf('</include>', k);
        k = end < 0 ? k : end + '</include>'.length - 1;
      } else if (tag.startsWith('</')) {
        const at = stack.lastIndexOf(name);
        if (at >= 0) stack.splice(at);
      } else if (!tag.endsWith('/>')) stack.push(name);
      blank(i, k + 1);
      i = k + 1;
      continue;
    }
    if (c !== '\n') {
      if (!stack.every((e) => PROSE_ELEMENTS.has(e))) out[i] = ' ';
      else deep[i] = stack.includes('Accordion');
    }
    i++;
  }
  const prose = out.join('');
  const lines = prose.split('\n');
  let at = 0;
  const deepLines = lines.map((l) => {
    let s = '';
    for (let k = 0; k < l.length; k++) s += deep[at + k] ? l[k] : ' ';
    at += l.length + 1;
    return s;
  });
  return { lines, deep: deepLines };
}

/** Markdown prose as its words: link targets, image, heading and list markup, ids and emphasis left out. */
export function proseWords(line) {
  return line
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\s*\[#[^\]]+\]\s*$/, '')
    .replace(/^\s*(?:#{1,6}|[-*+]|\d+\.)\s+/, ' ')
    .replace(/[*_]{1,3}(?=\S)|(?<=\S)[*_]{1,3}/g, '')
    .split(/\s+/)
    .filter((w) => /[\p{L}\p{N}]/u.test(w));
}

/**
 * The style's warnings for one page or file: its words against its budget, its deep dives', the words the style
 * drops, long paragraphs and sentences (not on Complete rules), and its callouts. `key` is its path under
 * content/docs, or from the top folder; `rel`, how a message names it. Returns { warnings, words }.
 */
export function styleOf(text, key, rel) {
  const warnings = [];
  const excepted = (rule, word) => STYLE_EXCEPTIONS.some((e) => e.file === key
    && (e.rule === '*' || (e.rule === rule && (!word || (e.words ?? []).includes(word)))));
  if (excepted('*')) return { warnings, words: 0 };
  const { lines, deep } = proseOf(text);
  const count = (ls) => ls.reduce((n, l) => n + proseWords(l).length, 0);
  const words = count(lines);
  const deepWords = count(deep);
  const budget = BUDGETS[key];
  if (budget && words > budget * 1.1 && !excepted('budget')) {
    warnings.push(`${rel}: ${words} prose words, past ${budget}, its budget, by more than 10%`);
  }
  if (budget && deepWords > budget / 4 && !excepted('deep-dives')) {
    warnings.push(`${rel}: ${deepWords} words in deep dives (Accordion), past a quarter of its budget, ${budget / 4}`);
  }
  // the words the style drops, and "step N", outside inline code
  lines.forEach((l, k) => {
    const t = l.replace(/(`+)[^`]*?\1/g, ' ');
    for (const w of DROPPED_WORDS) {
      if (new RegExp(`\\b${w.replace(/ /g, '\\s+')}\\b`, 'i').test(t) && !excepted('words', w)) {
        warnings.push(`${rel}:${k + 1}: "${w}", a word the style drops`);
      }
    }
    const step = /\bstep \d+\b/i.exec(t);
    if (step && !excepted('words', 'step N')) warnings.push(`${rel}:${k + 1}: "${step[0]}": name the step, or link it`);
  });
  if (!key.startsWith(AGENTS)) {
    // paragraphs: runs of prose lines, a list item starting one of its own; headings are none
    let para = null;
    const paras = [];
    lines.forEach((l, k) => {
      const t = l.trim();
      if (!t || /^#{1,6}\s/.test(t)) {
        para = null;
        return;
      }
      if (!para || /^([-*+]|\d+\.)\s/.test(t)) {
        para = { line: k + 1, text: '' };
        paras.push(para);
      }
      para.text += ` ${l}`;
    });
    let sentences = 0;
    let long = 0;
    for (const p of paras) {
      const n = proseWords(p.text).length;
      if (n > 80 && !excepted('paragraph')) warnings.push(`${rel}:${p.line}: a paragraph of ${n} words, past 80`);
      // sentences, without inline code, URLs, versions and file names, split at . ? and ! before a capital
      const plain = p.text.replace(/(`+)[^`]*?\1/g, ' ').replace(/\bhttps?:\/\/\S+/g, ' ')
        .replace(/\b\d+(?:\.\d+)+\b/g, ' ').replace(/\b[\w-]+(?:\/[\w.-]+)*\.[a-z]{1,5}\b/g, ' ');
      for (const s of plain.split(/(?<=[.?!])\s+(?=[A-Z])/)) {
        const w = proseWords(s).length;
        if (!w) continue;
        sentences++;
        if (w > 30) long++;
      }
    }
    if (sentences && long / sentences > 0.05 && !excepted('sentences')) {
      warnings.push(`${rel}: ${long} of its ${sentences} sentences are over 30 words, past 5%`);
    }
  }
  const code = text.replace(/^\s*(`{3,}|~{3,})[^\n]*\n[\s\S]*?\n\s*\1[ \t]*$/gm, '');
  const callouts = [...code.matchAll(/<Callout\b([^>]*)>/g)];
  if (callouts.length > 1 && !excepted('callouts')) warnings.push(`${rel}: ${callouts.length} callouts, past one`);
  if (callouts.some((c) => /\btitle=["']Status["']/.test(c[1])) && !excepted('callouts')) {
    warnings.push(`${rel}: a callout titled Status: the footer carries the status sentence`);
  }
  return { warnings, words };
}

/** Every check, for the repository at `root`; returns the problems found, each with its file and line. */
export function checkDocs(root = ROOT) {
  const problems = [];
  // the house style's findings, which fail the check only once STYLE_FAILS is true
  const warnings = [];
  // what was checked, for the summary line
  const counts = { pages: 0, meta: 0, props: 0, kinds: 0, properties: 0, keywords: 0, sentinels: 0, versions: 0,
    irObjects: 0, anchors: 0, tocColumn: null, warnings: 0 };
  const say = (where, message) => problems.push(`${where}: ${message}`);
  const read = (rel) => {
    try {
      return fs.readFileSync(path.join(root, rel), 'utf8');
    } catch {
      return null;
    }
  };
  const need = (rel) => {
    const text = read(rel);
    if (text === null) say(rel, 'missing');
    return text;
  };
  const content = path.join(root, CONTENT);
  const pages = pagesUnder(content);
  const own = pages.filter((p) => !generated(p));
  const texts = new Map(pages.map((p) => [p, read(`${CONTENT}/${p}`) ?? '']));
  const moved = movedPages(root);
  // a moved page's old path under content/docs (new-site.mdx), whose file goes once its text has moved
  const movedFile = (p) => moved.has(p.replace(/\.mdx?$/, '').replace(/\/index$/, ''));
  const pkg = JSON.parse(read('package.json') ?? '{}');
  // each hand-written page's prose words, for the budgets pages share
  const styleWords = new Map();

  // ---------------------------------------------------------------- every hand-written page
  let help = null;
  const r = spawnSync(process.execPath, [path.join(root, 'bin', 'fumadocs-fortran.js'), '--help'], { encoding: 'utf8' });
  if (r.status === 0) help = parseHelp(r.stdout);
  else say('bin/fumadocs-fortran.js', `--help exited with ${r.status}, so the commands on the pages are not checked`);
  const commandNames = new Set(help?.commands.map((c) => c.name) ?? []);
  // `fumadocs-fortran X` as a command runs it: at the start of a line or code span, after npx (--yes), after npm exec's
  // --, after && or a quote; `node bin/fumadocs-fortran.js X` too. Not in prose (`Generated by fumadocs-fortran from`).
  const RUNS = new RegExp('(?:^|\\s--\\s|&&\\s*|[;|("\'`]\\s*|\\bnpx\\s+(?:--yes\\s+)?|\\bnode\\s+)'
    + '(?:fumadocs-fortran|bin/fumadocs-fortran\\.js)\\s+([a-z][\\w-]*)', 'g');
  const commands = (rel, text) => {
    if (!help) return;
    const check = (code, n) => {
      for (const m of code.matchAll(RUNS)) {
        if (!commandNames.has(m[1])) {
          say(`${rel}:${n}`, `fumadocs-fortran ${m[1]}: the help has no such command (it has ${[...commandNames].join(', ')})`);
        }
      }
    };
    const lines = scan(text);
    for (const { line, n, fence, lang } of lines) {
      if (fence === 'in' && SHELL.has(lang)) check(line.trim(), n);
    }
    // the inline code of the prose, each span with its line
    const prose = lines.map(({ line, fence }) => (fence ? '' : line)).join('\n');
    for (const m of prose.matchAll(CODE_SPAN)) check(m[2].replace(/\n/g, ' ').trim(), lineAt(prose, m.index));
  };
  // a link to a page that moved, in the prose: [text](/docs/new-site#…), href="/docs/new-site"
  const movedLinks = (rel, text) => {
    if (!moved.size) return;
    const lines = scan(text);
    const prose = lines.map(({ line, fence }) => (fence ? '' : line)).join('\n')
      .replace(CODE_SPAN, (m) => m.replace(/[^\n]/g, ' '));
    for (const m of prose.matchAll(/(?:\]\(|\bhref=["'])\/docs\/([^)\s"'#?]*?)\/?(?=[)\s"'#?])/g)) {
      if (moved.has(m[1])) {
        say(`${rel}:${lineAt(prose, m.index)}`, `/docs/${m[1]} moved to ${moved.get(m[1])}: link to its new address`);
      }
    }
  };
  // a link to a heading of a hand-written page, in the prose: [text](#id), [text](/docs/page#id), href="…#id"; one to a
  // generated page, or to a page that is not there or moved, is check-links' or movedLinks'
  const pageIds = new Map();
  const idsOfPage = (q) => {
    if (!pageIds.has(q)) pageIds.set(q, headingIds(withIncludes(path.join(content, q), { base: root }).text));
    return pageIds.get(q);
  };
  const anchorLinks = (p, text) => {
    const prose = scan(text).map(({ line, fence }) => (fence ? '' : line)).join('\n')
      .replace(CODE_SPAN, (m) => m.replace(/[^\n]/g, ' '));
    for (const m of prose.matchAll(/(?:\]\(|\bhref=["'])(\/docs(?:\/[^)\s"'#?]*)?)?#([^)\s"'?]+)/g)) {
      let target = p;
      if (m[1] !== undefined) {
        const slug = m[1].replace(/^\/docs\/?/, '').replace(/\/$/, '');
        if (moved.has(slug)) continue;
        target = [`${slug}.mdx`, `${slug}.md`, `${slug}${slug ? '/' : ''}index.mdx`].find((q) => texts.has(q));
        if (!target || generated(target)) continue;
      }
      let id = m[2];
      try {
        id = decodeURIComponent(id);
      } catch {
        // kept as written
      }
      counts.anchors++;
      if (!idsOfPage(target).has(id)) {
        say(`${CONTENT}/${p}:${lineAt(prose, m.index)}`, `#${id} is no heading of ${CONTENT}/${target}`);
      }
    }
  };
  const version = pkg.version ?? null;

  for (const p of own) {
    const rel = `${CONTENT}/${p}`;
    const text = texts.get(p);
    const lines = scan(text);
    counts.pages++;
    // the front matter
    const front = lines.filter((l) => l.fence === 'front').slice(1, -1);
    if (!front.length) say(rel, 'no front matter: a page needs a title');
    let title = false;
    front.forEach(({ line, n }, k) => {
      const m = /^(title|description):[ \t]*(.*)$/.exec(line);
      if (!m) return;
      const [, key, raw] = m;
      let value = raw;
      for (let j = k + 1; j < front.length && /^\s+\S/.test(front[j].line); j++) value += ` ${front[j].line.trim()}`;
      const quoted = /^(['"]).*\1$/.test(value.trim());
      const plain = quoted ? value.trim().slice(1, -1).replace(/\\(["\\])/g, '$1').replace(/''/g, "'") : value.trim();
      if (key === 'title') {
        title = !!plain;
        if (plain.includes('`')) say(`${rel}:${n}`, 'code font in the title');
        return;
      }
      if (/^[>|]/.test(raw.trim())) say(`${rel}:${n}`, 'a description as a block scalar: write it on one line');
      if (plain.length > 107) say(`${rel}:${n}`, `a description of ${plain.length} characters, past 107`);
      if (!quoted && plain.includes(': ')) say(`${rel}:${n}`, "a description that holds ': ' unquoted, which YAML misreads");
    });
    if (front.length && !title) say(rel, 'no title in the front matter');
    // headings and shell blocks
    let shell = null;
    for (const { line, n, fence, lang } of lines) {
      const t = line.trim();
      if (fence === 'open') {
        shell = SHELL.has(lang) ? { n, commands: 0, continued: false } : null;
        continue;
      }
      if (fence === 'close') {
        if (shell && shell.commands > 1) say(`${rel}:${shell.n}`, `a shell block with ${shell.commands} commands: one a block`);
        shell = null;
        continue;
      }
      if (fence === 'in') {
        if (!shell) continue;
        if (/^\$\s/.test(t)) say(`${rel}:${n}`, 'a $ prompt in a shell block: write the command alone');
        if (t && !t.startsWith('#') && !shell.continued) shell.commands++;
        shell.continued = t.endsWith('\\');
        continue;
      }
      if (fence) continue;
      const h = /^ {0,3}(#{1,6})\s+(.*?)\s*$/.exec(line);
      if (!h) continue;
      const [, hashes, body] = h;
      const id = /\s*\[#([^\]\s]+)\]$/.exec(body);
      const label = id ? body.slice(0, id.index) : body;
      if (hashes.length === 1) {
        say(`${rel}:${n}`, 'a heading of depth 1: the title is the page\'s h1, and lib/source.ts drops the others');
      }
      if (label.includes('`')) say(`${rel}:${n}`, 'code font in a heading');
      if (/^\d+\.\s/.test(label) && !id) {
        say(`${rel}:${n}`, 'a step heading without its [#id]: remarkSteps runs after the ids are made, so it would get '
          + 'one with its number in it');
      }
    }
    commands(rel, text);
    if (!movedFile(p)) {
      movedLinks(rel, text);
      anchorLinks(p, text);
    }
    // a deep dive inside <Accordions>: fumadocs-ui's Accordion (Base UI's Accordion.Item) throws 'AccordionRootContext
    // is missing' at render outside one, which fails the build, and a check that only compiles the page passes it
    const unfenced = lines.map(({ line, fence }) => (fence ? '' : line)).join('\n')
      .replace(CODE_SPAN, (m) => m.replace(/[^\n]/g, ' '));
    let accordions = 0;
    for (const m of unfenced.matchAll(/<(\/?)(Accordions?)\b[^>]*?(\/?)>/g)) {
      const [, closing, name, selfClosing] = m;
      if (name === 'Accordions') {
        if (closing) accordions = Math.max(0, accordions - 1);
        else if (!selfClosing) accordions++;
      } else if (!closing && !accordions) {
        say(`${rel}:${lineAt(unfenced, m.index)}`, '<Accordion> outside <Accordions>: fumadocs-ui\'s Accordion throws at '
          + 'render without the Accordions around it, which fails the build');
      }
    }
    // a page of Complete rules is plain Markdown, which its .md copy keeps whole: no component but the partials it
    // includes, and an explicit id on every heading, which guides and agents link to
    if (p.startsWith(AGENTS)) {
      for (const { line, n, fence } of lines) {
        if (fence) continue;
        const tag = /^\s*<([A-Z][\w.]*)/.exec(line);
        if (tag) say(`${rel}:${n}`, `<${tag[1]}> on a page of Complete rules, whose Markdown copy loses it: write Markdown`);
        const h = /^ {0,3}#{1,6}\s+(.*?)\s*$/.exec(line);
        if (h && !/\[#[^\]\s]+\]$/.test(h[1])) say(`${rel}:${n}`, 'a heading without its explicit [#id] on a page of Complete rules');
      }
    }
    // the version a page of Complete rules describes: package.json's, or a later one not released yet
    if (p.startsWith(AGENTS) && version) {
      const said = VERSION_LINE.exec(scan(text).map(({ line, fence }) => (fence ? '' : line)).join('\n'));
      if (!said) say(rel, `no line "Describes fumadocs-fortran ${version}", the version it describes (package.json's)`);
      else if (said[2] && !later(said[1], version)) {
        say(`${rel}:${lineAt(text, said.index)}`, `${said[1]} is released (package.json has ${version}): drop "(unreleased)"`);
      } else if (!said[2] && said[1] !== version) {
        say(`${rel}:${lineAt(text, said.index)}`, `it describes ${said[1]}, where package.json has ${version}; a later `
          + 'version not released yet takes "(unreleased)"');
      }
    }
    // the house style, on the page as written (the partials it includes are generated)
    const style = styleOf(text, p, rel);
    warnings.push(...style.warnings);
    styleWords.set(p, style.words);
  }
  for (const rel of MARKDOWN) {
    const text = read(rel);
    if (text !== null) commands(rel, text);
  }
  for (const rel of [...MARKDOWN, 'docs/README.md']) {
    const text = read(rel);
    if (text !== null) warnings.push(...styleOf(text, rel, rel).warnings);
  }
  for (const group of SHARED_BUDGETS) {
    const words = group.pages.reduce((n, p) => n + (styleWords.get(p) ?? 0), 0);
    if (words > group.budget * 1.1) {
      warnings.push(`${CONTENT}/${AGENTS}: ${words} prose words on ${group.name}, past ${group.budget}, their budget, by `
        + 'more than 10%');
    }
  }

  // ---------------------------------------------------------------- the meta files
  // every entry of every meta file, as a path under content/docs: a page listed from another folder counts there
  const metas = fs.existsSync(content) ? metaFiles(content) : [];
  const listed = new Set();
  const rest = new Set();
  const parsed = [];
  for (const metaRel of metas) {
    const rel = `${CONTENT}/${metaRel}`;
    const dir = path.dirname(path.join(content, metaRel));
    counts.meta++;
    let meta;
    try {
      meta = JSON.parse(read(rel));
    } catch (e) {
      say(rel, `not JSON: ${e.message}`);
      continue;
    }
    const entries = Array.isArray(meta.pages) ? meta.pages : null;
    parsed.push({ rel, dir, entries });
    if (!entries) {
      rest.add(dir);
      continue;
    }
    // the separator open, and whether a page came under it
    let separator = null;
    const close = () => {
      if (separator && !separator.pages) say(rel, `the separator ${separator.name} has no page under it`);
    };
    for (const e of entries) {
      if (typeof e !== 'string') continue;
      if (/^---.*---$/.test(e)) {
        close();
        separator = { name: e, pages: 0 };
        continue;
      }
      if (/^(?:external:)?\[.*\]\(.*\)$/.test(e)) {
        if (separator) separator.pages++;
        continue;
      }
      if (e === '...' || e === 'z...a') {
        rest.add(dir);
        if (separator) separator.pages++;
        continue;
      }
      const exclude = e.startsWith('!');
      const extract = e.startsWith('...');
      const name = e.replace(/^!|^\.\.\./, '');
      const target = path.join(dir, name);
      const isDir = fs.existsSync(target) && fs.statSync(target).isDirectory();
      const isPage = fs.existsSync(`${target}.mdx`) || fs.existsSync(`${target}.md`);
      if (extract ? !isDir : !(isDir || isPage) || !target.startsWith(content)) {
        say(rel, `${JSON.stringify(e)} names no ${extract ? 'folder' : 'page or folder'} of ${path.relative(root, dir)}`);
        continue;
      }
      listed.add(target);
      if (!exclude && separator) separator.pages++;
    }
    close();
  }
  for (const { dir } of parsed) {
    if (rest.has(dir)) continue;
    const names = fs.readdirSync(dir, { withFileTypes: true })
      .filter((d) => (d.isDirectory() ? !d.name.startsWith('.') && hasPages(path.join(dir, d.name))
        : /\.mdx?$/.test(d.name)))
      .map((d) => (d.isDirectory() ? d.name : d.name.replace(/\.mdx?$/, '')));
    for (const name of names) {
      const under = path.relative(content, path.join(dir, name)).split(path.sep).join('/');
      if (name === 'index' || listed.has(path.join(dir, name)) || moved.has(under)) continue;
      say(`${path.relative(root, dir).split(path.sep).join('/')}/meta.json`, `${name} is in `
        + `${path.relative(root, dir)} and no meta file lists it, so it is missing from the sidebar`);
    }
  }

  // ---------------------------------------------------------------- the pages that moved
  // each moves to a page of the docs, and to one of its headings; its own file goes once its text has moved there
  for (const [slug, to] of moved) {
    const m = /^\/docs(?:\/([^#?]*?))?\/?(?:#([^?]*))?$/.exec(to);
    const base = m?.[1] ?? '';
    const target = m && [`${base}.mdx`, `${base}.md`, `${base}${base ? '/' : ''}index.mdx`].find((p) => texts.has(p));
    if (!target) {
      say(SHARED, `movedPages sends /docs/${slug} to ${to}, which is no page of ${CONTENT}`);
      continue;
    }
    if (m[2]) {
      const ids = headingIds(withIncludes(path.join(content, target), { base: root }).text);
      if (!ids.has(m[2])) say(`${CONTENT}/${target}`, `no heading #${m[2]}, where movedPages sends /docs/${slug}`);
    }
    const old = [`${slug}.mdx`, `${slug}.md`, `${slug}/index.mdx`].find((p) => texts.has(p));
    if (old) say(`${CONTENT}/${old}`, `it moved to ${to} (movedPages in ${SHARED}): delete it once its text is there`);
  }

  // ---------------------------------------------------------------- the site's description
  const shared = need(SHARED);
  const description = constant(shared, 'appDescription');
  try {
    const rootMeta = JSON.parse(read(`${CONTENT}/meta.json`));
    if (description && rootMeta.description !== description) {
      say(`${CONTENT}/meta.json`, `its description, which llms.txt gives, differs from appDescription in ${SHARED}`);
    }
  } catch {
    // reported with the meta files
  }

  // ---------------------------------------------------------------- where Get started leaves the reader
  // the guides' commands run in the top folder, where Get started starts, so its steps end there too
  const left = cdDepth(texts.get(GET_STARTED) ?? '');
  if (left !== 0) {
    say(`${CONTENT}/${GET_STARTED}`, `its steps end ${Math.abs(left)} folder${Math.abs(left) === 1 ? '' : 's'} `
      + `${left > 0 ? 'below' : 'above'} the top folder, where the guides' commands run: end them with a cd back to it`);
  }

  // ---------------------------------------------------------------- the brief's failures against Troubleshooting
  // an agent finds a message's fix from the brief's table, so the table links every entry, and only ids that exist
  const briefRel = `${CONTENT}/${BRIEF.page}`;
  const troubleRel = `${CONTENT}/${BRIEF.troubleshooting}`;
  if (texts.has(BRIEF.page) && texts.has(BRIEF.troubleshooting)) {
    const brief = texts.get(BRIEF.page);
    const trouble = texts.get(BRIEF.troubleshooting);
    const failures = sectionById(brief, BRIEF.section);
    // each link's id is checked with every page's links (anchorLinks)
    const linkRe = /\/docs\/guides\/troubleshooting\/?#([\w-]+)/g;
    if (!failures) say(briefRel, `no section ## … [#${BRIEF.section}], whose table links Troubleshooting's entries`);
    else {
      const linked = new Set([...failures.text.matchAll(linkRe)].map((m) => m[1]));
      for (const { line, n, fence } of scan(trouble)) {
        const id = fence ? null : /^###\s+.*\[#([^\]\s]+)\]\s*$/.exec(line)?.[1];
        if (id && !linked.has(id)) {
          say(`${troubleRel}:${n}`, `the entry #${id} has no row in the brief's Failures and fixes (${briefRel} `
            + `#${BRIEF.section}), from which an agent finds a fix`);
        }
      }
    }
  }

  // ---------------------------------------------------------------- the versions
  const docsPkg = JSON.parse(need('docs/package.json') ?? '{}');
  const site = {
    'fumadocs-core': pinOf(docsPkg.dependencies?.['fumadocs-core']),
    'fumadocs-ui': pinOf(docsPkg.dependencies?.['fumadocs-ui']),
    'fumadocs-mdx': pinOf(docsPkg.dependencies?.['fumadocs-mdx']),
    'Next.js': pinOf(docsPkg.dependencies?.next),
  };
  const ciText = need('.github/workflows/ci.yml') ?? '';
  const shikiJob = /^ {2}shiki:\n([\s\S]*?)(?=^ {2}\w|$(?![\s\S]))/m.exec(ciText)?.[1] ?? '';
  const ci = {
    Shiki: /\bshiki@(\d+\.\d+\.\d+)/.exec(shikiJob)?.[1] ?? null,
    // one for each of its highlighters, Shiki and Highlights
    'fumadocs-core': [...shikiJob.matchAll(/\bfumadocs-core@(\d+\.\d+\.\d+)/g)].map((m) => m[1]).join(' and ') || null,
  };
  // the version Get started runs, which makes the site it adds the reference to
  const scaffold = /create-fumadocs-app@(\d+\.\d+\.\d+)/.exec(texts.get(GET_STARTED) ?? '')?.[1];
  if (!scaffold) say(`${CONTENT}/${GET_STARTED}`, 'no create-fumadocs-app@VERSION command, which creates the site');
  for (const p of own) {
    const text = texts.get(p);
    for (const m of text.matchAll(/create-fumadocs-app`?(?:@|\s+)(\d+\.\d+\.\d+)/g)) {
      if (scaffold && m[1] !== scaffold) {
        say(`${CONTENT}/${p}:${lineAt(text, m.index)}`, `create-fumadocs-app ${m[1]}, where Get started runs ${scaffold}`);
      }
    }
  }
  const pins = { site, ci, scaffold: { 'create-fumadocs-app': scaffold ?? null } };
  const named = { site: 'docs/package.json pins', ci: "ci.yml's Shiki job installs", scaffold: 'Get started runs' };
  const versionsRel = `${CONTENT}/${VERSIONS.page}`;
  const limits = texts.has(VERSIONS.page) ? withIncludes(path.join(root, versionsRel), { base: root }) : null;
  const versionsSection = limits && sectionById(limits.text, VERSIONS.section);
  const versionsTable = versionsSection && readBlocks(versionsSection.text).find((b) => b.type === 'table');
  if (!versionsTable) {
    say(versionsRel, `no table under ## … [#${VERSIONS.section}], the tested versions (| Package | Version | Tested by |)`);
  } else {
    const seen = new Set();
    for (const row of versionsTable.rows) {
      const pkgName = row.cells[0].replace(/`/g, '').trim();
      const against = versionsAgainst(row.cells[2] ?? '');
      const want = against ? pins[against] : null;
      const where = limits.where(versionsSection.line + row.line - 1);
      if (!want || !(pkgName in want)) continue;
      counts.versions++;
      seen.add(`${against}:${pkgName}`);
      const v = row.cells[1]?.match(/\b\d+\.\d+\.\d+\b/g)?.join(' and ');
      if (v !== want[pkgName]) say(where, `${pkgName} (${row.cells[2]}) at ${v ?? 'no version'}, where ${named[against]} ${want[pkgName] ?? 'none'}`);
    }
    for (const [against, want] of Object.entries(pins)) {
      for (const [p, v] of Object.entries(want)) {
        if (v && !seen.has(`${against}:${p}`)) {
          say(versionsRel, `the versions table has no row for ${p} at ${v}, as ${named[against]} it (Tested by: `
            + `${against === 'site' ? 'this site' : against === 'ci' ? "CI's grammar tests" : 'Get started'})`);
        }
      }
    }
  }

  // ---------------------------------------------------------------- the table of contents' column
  // fumadocs-ui gives the docs layout its TOC column (from xl) by a class of the TOC, which a :has() rule on the
  // layout keys on, and DocsPage renders the TOC after the article: a long page's comes hundreds of KB into its HTML,
  // and a paint before it lays the article out without the column, then moves it. The page gives the same class to a
  // hidden element before DocsPage, on the pages where DocsPage shows a TOC. The page is read without its comments,
  // each blanked to spaces with its line breaks kept, so that an offset keeps its line and an element or a prop
  // commented out does not count; strings are kept as they are.
  const pageText = need(DOCS_PAGE);
  const pageTsx = pageText === null ? null : pageText.replace(
    /("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`)|\/\*[^]*?\*\/|\/\/[^\n]*/g,
    (m, string) => string ?? m.replace(/[^\n]/g, ' '));
  const docsPage = pageTsx === null ? null : /<DocsPage\b/.exec(pageTsx);
  if (pageTsx !== null && !docsPage) {
    say(DOCS_PAGE, 'no <DocsPage>, whose table of contents this checks: change check-docs.mjs');
  }
  if (docsPage) {
    const at = (offset) => `${DOCS_PAGE}:${lineAt(pageTsx, offset)}`;
    const element = [...pageTsx.matchAll(/<([A-Za-z][\w.]*)\b([^<>]*?)\/>/g)].find((m) => TOC_COLUMN.test(m[2]));
    // DocsPage shows its TOC unless the page is full: its full prop, the first after <DocsPage
    const full = /\bfull=\{\s*([\w.?]+)\s*\}/.exec(pageTsx.slice(docsPage.index))?.[1] ?? null;
    if (!element) {
      say(at(docsPage.index), 'no hidden element with the class of the TOC column (xl:layout:[--fd-toc-width:268px], '
        + 'as fumadocs-ui\'s TOC has it) before DocsPage: a long page is laid out without the column until its TOC, '
        + 'after the article, arrives, and then shifts');
    } else {
      const where = at(element.index);
      const attrs = element[2];
      const cls = TOC_COLUMN.exec(attrs)[0];
      const classes = /\bclassName="([^"]*)"/.exec(attrs)?.[1].split(/\s+/) ?? [];
      const hidden = classes.includes('hidden')
        || /(?:^|\s)hidden(?=\s|$|=\{true\})/.test(attrs.replace(/\bclassName="[^"]*"/, ''));
      // {!condition && <div … />}
      const guard = /\{\s*!\s*([\w.?]+)\s*&&\s*$/.exec(pageTsx.slice(0, element.index))?.[1] ?? null;
      if (element.index > docsPage.index) {
        say(where, 'the TOC column\'s element comes after <DocsPage>: it gives the column before the article only as '
          + 'a child of the layout ahead of DocsPage');
      }
      if (!hidden) say(where, 'the TOC column\'s element is not hidden, so it takes a cell of the layout\'s grid');
      if (full && guard !== full) {
        say(where, `the TOC column's element shows ${guard ? `on !${guard}` : 'on every page'}, and DocsPage shows `
          + `its TOC on !${full} (full={${full}}): give it {!${full} && …}, or a full page gets an empty column`);
      } else if (!full && guard) {
        say(where, `the TOC column's element shows on !${guard}, and DocsPage gets no full, so it shows its TOC on `
          + 'every page: drop the condition');
      }
      if (/\btableOfContent=/.test(pageTsx)) {
        say(at(docsPage.index), 'DocsPage gets tableOfContent, which can turn its TOC off, and the TOC column\'s '
          + 'element follows full alone: give it the same condition, and change check-docs.mjs with it');
      }
      const ui = fumadocsToc(root);
      if (ui) {
        const uiRel = path.relative(root, ui.file);
        const named = `fumadocs-ui ${ui.version ?? ''}`.trim();
        counts.tocColumn = `${named}'s class`;
        if (ui.toc === null) say(uiRel, `no #nd-toc in ${named}'s table of contents: change check-docs.mjs`);
        else if (!ui.toc) {
          say(uiRel, `${named}'s TOC (#nd-toc) has no layout:[--fd-toc-width:…] class, so its column comes another `
            + `way: see whether ${DOCS_PAGE}'s element is needed, and change check-docs.mjs`);
        } else if (cls !== ui.toc) {
          say(where, `the TOC column's element has ${cls}, and ${named}'s TOC ${ui.toc}: give it the TOC's class`);
        }
        if (ui.toc && ui.placeholder !== null && ui.placeholder !== ui.toc) {
          say(uiRel, `${named}'s #nd-toc-placeholder, on a page without headings, has `
            + `${ui.placeholder || 'no column class'}, and its #nd-toc ${ui.toc}: a page without headings is laid out `
            + 'otherwise, so the element\'s condition needs its headings too');
        }
      } else counts.tocColumn = 'not compared (fumadocs-ui not installed)';
    }
  }

  // ---------------------------------------------------------------- Components
  const compRel = `${CONTENT}/reference/components.mdx`;
  const comp = texts.get('reference/components.mdx') ?? need(compRel) ?? '';
  // the components' types: fumadocs-fortran/react's and fumadocs-fortran/mermaid's
  const dtsOf = (rel) => {
    const dts = fs.existsSync(path.join(root, rel)) ? parseDts(path.join(root, rel)) : null;
    if (!dts) say(rel, 'missing');
    return dts;
  };
  const react = dtsOf('types/react.d.ts');
  const propTypes = [['types/react.d.ts', react], ['types/mermaid.d.ts', dtsOf('types/mermaid.d.ts')]];
  const css = need('style.css') ?? '';
  // the page outside its code blocks: what it draws
  const live = scan(comp).map(({ line, fence }) => (fence ? '' : line)).join('\n');
  for (const [dtsRel, dts] of propTypes) {
    if (!dts) continue;
    for (const d of dts.decls.values()) {
      if (d.kind !== 'function') continue;
      const props = /^function\s+(\w+)\s*\(\s*props\s*:\s*(\w+)\s*\)/.exec(d.text);
      if (!props) continue;
      const [, component, iface] = props;
      const declared = dts.decls.get(iface);
      if (declared?.kind !== 'interface') continue;
      const section = sectionOf(comp, `Props of ${component}`);
      if (!section) {
        say(compRel, `no ### Props of ${component} section, for the props of ${iface} (${dtsRel})`);
        continue;
      }
      const tableAt = section.text.indexOf('<TypeTable');
      const tableEnd = section.text.indexOf('\n/>', tableAt);
      const table = tableAt < 0 ? null
        : typeTableProps(section.text.slice(tableAt, tableEnd < 0 ? undefined : tableEnd + 3),
          section.line + lineAt(section.text, tableAt) - 1);
      if (!table) {
        say(`${compRel}:${section.line}`, `Props of ${component} has no TypeTable`);
        continue;
      }
      for (const m of declared.members) {
        counts.props++;
        const row = table.get(m.name);
        if (!row) say(`${compRel}:${section.line}`, `Props of ${component} lacks ${m.name}, which ${iface} declares`);
        else if (row.required === m.optional) {
          say(`${compRel}:${row.line}`, `${component}'s ${m.name} is ${m.optional ? 'optional' : 'required'} in ${iface}, `
            + `and the table ${row.required ? 'says required: true' : 'lacks required: true'}`);
        }
        // the default its doc comment gives as a value, as JavaScript API's own tables of these props had it
        const lit = row ? docDefault(m.doc ?? '') : null;
        if (lit !== null && bare(row.default ?? '') !== bare(lit)) {
          say(`${compRel}:${row.line}`, `${component}'s ${m.name} defaults to ${lit} (${iface} in ${dtsRel}), `
            + `and the table gives ${row.default === undefined ? 'no default' : row.default}`);
        }
      }
      for (const [name, row] of table) {
        if (!declared.members.some((m) => m.name === name)) {
          say(`${compRel}:${row.line}`, `Props of ${component} has ${name}, which ${iface} (${dtsRel}) lacks`);
        }
      }
    }
  }
  if (react) {
    const kindType = react.decls.get('FortranBadgeKind');
    const kinds = kindType ? [...kindType.text.matchAll(/'([\w-]+)'/g)].map((m) => m[1]) : [];
    if (!kinds.length) say('types/react.d.ts', 'no FortranBadgeKind union, whose kinds Components draws');
    const kindProp = sectionOf(comp, 'Props of FortranBadge')?.text ?? '';
    const kindDoc = /\bkind:\s*\{[\s\S]*?description:\s*((?:'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"))/.exec(kindProp)?.[1] ?? '';
    for (const k of kinds) {
      counts.kinds++;
      if (!new RegExp(`<FortranBadge\\b[^>]*\\skind="${k}"`).test(live)) {
        say(compRel, `the badge kind ${k} (FortranBadgeKind) is not drawn live on the page`);
      }
      if (!new RegExp(`(^|[^\\w-])${k}([^\\w-]|$)`).test(kindDoc)) {
        say(compRel, `the kind prop of FortranBadge does not name the kind ${k}`);
      }
    }
  }
  const styling = sectionOf(comp, 'Styling');
  if (!styling) say(compRel, 'no ## Styling section, which names the stylesheet\'s custom properties');
  else {
    const set = new Set([...css.matchAll(/(--fdf-[\w-]+)\s*:/g)].map((m) => m[1]));
    const used = new Set([...css.matchAll(/--fdf-[\w-]+/g)].map((m) => m[0]));
    const named = new Map();
    const stylingText = styling.text;
    for (const m of stylingText.matchAll(/`(--fdf-[\w-]+)`/g)) {
      if (!named.has(m[1])) named.set(m[1], styling.line + lineAt(stylingText, m.index) - 1);
    }
    for (const v of set) {
      counts.properties++;
      if (!named.has(v)) say(`${compRel}:${styling.line}`, `Styling does not name ${v}, which style.css sets`);
    }
    for (const [v, n] of named) {
      if (!used.has(v)) say(`${compRel}:${n}`, `Styling names ${v}, which style.css neither sets nor uses`);
    }
  }

  // ---------------------------------------------------------------- Doc-comment syntax
  const dcRel = `${CONTENT}/${KEYWORDS_PAGE}`;
  const engine = need('src/docs/index.js') ?? '';
  const keywords = docKeywords(engine);
  for (const p of keywords.problems) problems.push(p);
  if (!texts.has(KEYWORDS_PAGE)) say(dcRel, "missing, so src/docs/index.js's keywords are not checked");
  else {
    // the page's code, with the partials it includes: its inline code and the lines of its code blocks
    const dcLines = scan(withIncludes(path.join(root, dcRel), { base: root }).text);
    const spans = [...codeSpans(dcLines.map(({ line, fence }) => (fence ? '' : line)).join('\n')),
      ...dcLines.filter((l) => l.fence === 'in').map((l) => l.line)];
    const spanWords = new Set();
    for (const s of spans) for (const w of s.matchAll(/[A-Za-z_][A-Za-z_0-9]*/g)) spanWords.add(w[0].toLowerCase());
    const told = new Set();
    for (const { id, words: ws } of keywords.lists) {
      for (const w of ws) {
        counts.keywords++;
        if (!spanWords.has(w.toLowerCase()) && !told.has(w)) {
          told.add(w);
          say(dcRel, `${w} (${id} in src/docs/index.js) is not in the page's code`);
        }
      }
    }
    for (const s of DOXYGEN_MATHS) {
      if (!spans.some((t) => t.includes(s))) say(dcRel, `${s}, Doxygen's maths, is not in the page's code`);
    }
  }

  // ---------------------------------------------------------------- Reading and preprocessing's directives
  const sentinels = checkSentinels(root);
  problems.push(...sentinels);
  counts.sentinels = sentinels.count;

  // ---------------------------------------------------------------- the IR section of Low-level API and model
  const ir = checkIR({ page: path.join(root, CONTENT, 'agents/api.mdx'), schema: path.join(root, 'schema/ir-1.json') });
  problems.push(...ir);
  counts.irObjects = ir.counts?.objects ?? 0;

  counts.warnings = warnings.length;
  if (STYLE_FAILS) problems.push(...warnings);
  return Object.assign(problems, { counts, warnings: STYLE_FAILS ? [] : warnings });
}

/**
 * Whether a folder makes a sidebar entry: it holds a page (a .md or .mdx file, at any depth) or a meta file. A folder
 * of images alone, such as the media a FORD project's pages use, makes none.
 */
function hasPages(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).some((d) => (d.isDirectory()
    ? !d.name.startsWith('.') && hasPages(path.join(dir, d.name))
    : /\.mdx?$/.test(d.name) || d.name === 'meta.json'));
}

/** The meta.json files under the content folder, as paths from it. */
function metaFiles(dir, rel = '') {
  const out = [];
  for (const d of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
    const p = rel ? `${rel}/${d.name}` : d.name;
    if (d.isDirectory()) out.push(...metaFiles(dir, p));
    else if (d.name === 'meta.json') out.push(p);
  }
  return out.sort();
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  const root = path.resolve(process.argv[2] ?? ROOT);
  const problems = checkDocs(root);
  // the style's warnings first, so that the problems, which fail the check, end the output with the summary
  for (const w of problems.warnings) console.log(`warning: ${w}`);
  for (const p of problems) console.log(p);
  const c = problems.counts;
  console.log(`check-docs: ${c.pages} hand-written pages and ${c.meta} meta files; ${c.anchors} links to headings; Components: ${c.props} props, `
    + `${c.kinds} badge kinds, ${c.properties} custom properties; Doc-comment syntax: ${c.keywords} keywords; `
    + `directives: ${c.sentinels} sentinels; IR: ${c.irObjects} objects; ${c.versions} versions; TOC column: `
    + `${c.tocColumn ?? 'none'}; ${problems.length} problems, ${STYLE_FAILS ? 'style included' : `${c.warnings} style `
    + 'warnings'}`);
  process.exit(problems.length ? 1 : 0);
}
