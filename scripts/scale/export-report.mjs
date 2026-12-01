#!/usr/bin/env node
// What a static export of a Next site is made of (SPEC §1.9): its bytes and files by the categories of SPEC §0.2's
// table (the pages' index.html, Next's payload files, the llms files, the search index, the Open Graph images, …); the
// ten largest pages by their index.html, with their DOM elements (start tags, outside comments and the text of
// scripts, styles, titles and text areas) and the bytes of their rendered sidebar (fumadocs-ui's aside#nd-sidebar);
// and the budgets given: --max-total (the export's bytes), --max-page (a page's index.html bytes) and --max-elements
// (a page's DOM elements), each checked on every page. The report is Markdown, on standard output.
//
//   node scripts/scale/export-report.mjs <out> [--max-total B] [--max-page B] [--max-elements N]
//
// A page is a folder with an index.html (next build with output: 'export' and trailingSlash: true), shown by its path
// in the export: /docs/api/. Exit 0: within the budgets given; 1: a budget exceeded (also said on standard error);
// 2: a mistake on the command line, or no folder <out>.

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

// ---------------------------------------------------------------- the categories

/**
 * The categories of an export's files, in the order they are tested (a file is in the first that takes it): by the
 * file's name, then by the first folder of its path. `label` is the report's, as SPEC §0.2's table writes it.
 */
export const CATEGORIES = Object.freeze([
  { name: 'html', label: '`index.html`', test: (f) => f.base === 'index.html' },
  { name: 'payload', label: '`index.txt` (RSC payload, fetched on navigation)', test: (f) => f.base === 'index.txt' },
  { name: 'full', label: '`__next._full.txt` (the same payload)', test: (f) => f.base === '__next._full.txt' },
  {
    name: 'page', label: '`__next.<segment>.__PAGE__.txt` (prefetch segment)',
    test: (f) => /^__next\..+\.__PAGE__\.txt$/.test(f.base),
  },
  { name: 'llms', label: '`llms.mdx/**`, `llms*.txt`', test: (f) => f.first.startsWith('llms') },
  { name: 'search', label: '`api/search` (the search index)', test: (f) => /^api\/search(?:\.json)?$/.test(f.rel) },
  {
    name: 'segments', label: 'other `__next.*.txt` (layout segments such as `__next.docs.txt`, `_index`, `_tree`)',
    test: (f) => /^__next\..+\.txt$/.test(f.base),
  },
  { name: 'og', label: '`og/**` (Open Graph images)', test: (f) => f.first === 'og' },
  { name: 'next', label: '`_next/**` (scripts, styles, fonts)', test: (f) => f.first === '_next' },
  { name: 'other', label: 'other', test: () => true },
].map((c) => Object.freeze(c)));

/**
 * The category of a file of the export, by its path relative to the export (with `/`): one of CATEGORIES' names.
 * @param {string} rel
 */
export function categoryOf(rel) {
  const parts = rel.split('/');
  const file = { rel, base: parts[parts.length - 1], first: parts[0] };
  return CATEGORIES.find((c) => c.test(file)).name;
}

// ---------------------------------------------------------------- a page's HTML

const LT = 0x3c;
const GT = 0x3e;
const SLASH = 0x2f;
const BANG = 0x21;
const QUESTION = 0x3f;
const DQUOTE = 0x22;
const SQUOTE = 0x27;
const EQUALS = 0x3d;
const isLetter = (c) => (c >= 0x41 && c <= 0x5a) || (c >= 0x61 && c <= 0x7a);
const isSpace = (c) => c === 0x20 || c === 0x09 || c === 0x0a || c === 0x0c || c === 0x0d;
/** The elements whose text is no markup: what follows their start tag up to their end tag is not scanned. */
const RAW_TEXT = new Set(['script', 'style', 'textarea', 'title']);

/** The index of the `>` that ends a tag whose attributes start at `from`, quoted attribute values skipped; -1 if none. */
function tagEnd(buf, from) {
  let quote = 0;
  let value = false;
  for (let i = from; i < buf.length; i++) {
    const c = buf[i];
    if (quote) {
      if (c === quote) quote = 0;
    } else if (c === GT) return i;
    else if (value && (c === DQUOTE || c === SQUOTE)) {
      quote = c;
      value = false;
    } else if (c === EQUALS) value = true;
    else if (!isSpace(c)) value = false;
  }
  return -1;
}

/** The end of a tag's name that starts at `from`: the first space, `/` or `>`. */
function nameEnd(buf, from) {
  let i = from;
  while (i < buf.length && !isSpace(buf[i]) && buf[i] !== SLASH && buf[i] !== GT) i++;
  return i;
}

/** The index of the end tag `</name` (in any case) at or after `from`, or the buffer's length. */
function endTagAt(buf, from, name) {
  for (let i = buf.indexOf('</', from); i >= 0; i = buf.indexOf('</', i + 2)) {
    let j = 0;
    while (j < name.length && (buf[i + 2 + j] | 0x20) === name.charCodeAt(j)) j++;
    if (j < name.length) continue;
    const c = buf[i + 2 + j];
    if (c === undefined || isSpace(c) || c === SLASH || c === GT) return i;
  }
  return buf.length;
}

const SIDEBAR_ID = /(?:^|\s)id\s*=\s*(?:"nd-sidebar"|'nd-sidebar'|nd-sidebar(?=[\s/>]|$))/;

/**
 * A page's HTML scanned once: its DOM elements, counted as start tags (outside comments, CDATA sections, and the text
 * of scripts, styles, titles and text areas; the doctype and end tags are none), and the bytes of its first
 * `<aside id="nd-sidebar">` element, start and end tags included (0 when it has none).
 * @param {Buffer} buf
 * @returns {{ elements: number, sidebar: number }}
 */
export function scanHtml(buf) {
  let elements = 0;
  let sidebar = 0;
  let sidebarStart = -1;
  let asides = 0;
  let sidebarDepth = 0;
  const n = buf.length;
  let i = 0;
  while (i < n) {
    const lt = buf.indexOf(LT, i);
    if (lt < 0 || lt + 1 >= n) break;
    const c = buf[lt + 1];
    if (c === BANG) {
      // a comment, a CDATA section, the doctype
      let end;
      if (buf[lt + 2] === 0x2d && buf[lt + 3] === 0x2d) {
        end = buf.indexOf('-->', lt + 2);
        i = end < 0 ? n : end + 3;
      } else if (buf.toString('latin1', lt + 2, lt + 9) === '[CDATA[') {
        end = buf.indexOf(']]>', lt + 9);
        i = end < 0 ? n : end + 3;
      } else {
        end = buf.indexOf(GT, lt + 2);
        i = end < 0 ? n : end + 1;
      }
      continue;
    }
    if (c === QUESTION) {
      const end = buf.indexOf(GT, lt + 2);
      i = end < 0 ? n : end + 1;
      continue;
    }
    if (c === SLASH) {
      const to = nameEnd(buf, lt + 2);
      const end = buf.indexOf(GT, to);
      i = end < 0 ? n : end + 1;
      if (to - lt - 2 === 5 && buf.toString('latin1', lt + 2, to).toLowerCase() === 'aside' && asides > 0) {
        asides--;
        if (sidebarStart >= 0 && asides === sidebarDepth) {
          sidebar = i - sidebarStart;
          sidebarStart = -1;
        }
      }
      continue;
    }
    if (!isLetter(c)) {
      // a `<` in text
      i = lt + 1;
      continue;
    }
    elements++;
    const to = nameEnd(buf, lt + 1);
    const name = to - lt - 1 <= 8 ? buf.toString('latin1', lt + 1, to).toLowerCase() : '';
    const end = tagEnd(buf, to);
    i = end < 0 ? n : end + 1;
    if (name === 'aside') {
      if (sidebarStart < 0 && sidebar === 0 && SIDEBAR_ID.test(buf.toString('latin1', to, end < 0 ? n : end))) {
        sidebarStart = lt;
        sidebarDepth = asides;
      }
      asides++;
    } else if (RAW_TEXT.has(name) && buf[end - 1] !== SLASH) i = endTagAt(buf, i, name);
  }
  if (sidebarStart >= 0) sidebar = n - sidebarStart;
  return { elements, sidebar };
}

// ---------------------------------------------------------------- the report

/**
 * @typedef {object} ExportReport
 * @property {string} out the export's folder
 * @property {{ bytes: number, files: number }} total
 * @property {Array<{ name: string, label: string, bytes: number, files: number }>} categories in CATEGORIES' order
 * @property {Array<{ page: string, bytes: number, elements: number, sidebar: number }>} pages every page (a folder
 *   with an index.html, `/docs/api/`; the root `/`), the largest index.html first
 */

/**
 * Reads an export: every file's size by its category, and every page's index.html scanned (scanHtml). Symbolic links
 * are not followed.
 * @param {string} out
 * @returns {ExportReport}
 */
export function exportReport(out) {
  const root = path.resolve(out);
  const sums = new Map(CATEGORIES.map((c) => [c.name, { name: c.name, label: c.label, bytes: 0, files: 0 }]));
  const pages = [];
  const total = { bytes: 0, files: 0 };
  const visit = (dir, rel) => {
    const entries = fs.readdirSync(dir, { withFileTypes: true })
      .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const e of entries) {
      const file = path.join(dir, e.name);
      const relFile = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) visit(file, relFile);
      if (!e.isFile()) continue;
      const bytes = fs.lstatSync(file).size;
      const sum = sums.get(categoryOf(relFile));
      sum.bytes += bytes;
      sum.files++;
      total.bytes += bytes;
      total.files++;
      if (e.name === 'index.html') pages.push({ page: rel ? `/${rel}/` : '/', bytes, ...scanHtml(fs.readFileSync(file)) });
    }
  };
  visit(root, '');
  pages.sort((a, b) => b.bytes - a.bytes || (a.page < b.page ? -1 : a.page > b.page ? 1 : 0));
  return { out: root, total, categories: [...sums.values()], pages };
}

/** The budgets: their flags, the report's value each limits, and its unit. */
export const BUDGETS = Object.freeze([
  Object.freeze({ key: 'maxTotal', flag: '--max-total', unit: 'bytes', of: 'the export' }),
  Object.freeze({ key: 'maxPage', flag: '--max-page', unit: 'bytes', of: "a page's index.html" }),
  Object.freeze({ key: 'maxElements', flag: '--max-elements', unit: 'elements', of: "a page's DOM elements" }),
]);

/**
 * The budgets given, checked: the total against maxTotal, every page's index.html bytes against maxPage and its DOM
 * elements against maxElements. `over` lists what exceeds the limit (the pages, the largest first); `max` is the
 * largest value.
 * @param {ExportReport} report
 * @param {{ maxTotal?: number, maxPage?: number, maxElements?: number }} limits
 * @returns {Array<{ flag: string, unit: string, limit: number, max: { value: number, page?: string },
 *   over: Array<{ value: number, page?: string }> }>}
 */
export function checkBudgets(report, limits) {
  const out = [];
  for (const b of BUDGETS) {
    const limit = limits[b.key];
    if (limit === undefined) continue;
    let values;
    if (b.key === 'maxTotal') values = [{ value: report.total.bytes }];
    else {
      const field = b.key === 'maxPage' ? 'bytes' : 'elements';
      values = report.pages.map((p) => ({ value: p[field], page: p.page })).sort((x, y) => y.value - x.value);
    }
    out.push({ flag: b.flag, unit: b.unit, limit, max: values[0] ?? { value: 0 }, over: values.filter((v) => v.value > limit) });
  }
  return out;
}

const number = (n) => n.toLocaleString('en-GB');
const megabytes = (n) => (n / 1e6).toLocaleString('en-GB', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const cell = (s) => String(s).replace(/\|/g, '\\|');

/**
 * The report as Markdown: the categories' table, the largest pages' table, and the budgets checked.
 * @param {ExportReport} report
 * @param {ReturnType<typeof checkBudgets>} budgets
 * @param {{ title?: string, top?: number }} [how]
 */
export function formatReport(report, budgets = [], { title = report.out, top = 10 } = {}) {
  const lines = [`# Export report: ${title}`, ''];
  const pages = report.pages;
  lines.push(`${number(pages.length)} ${pages.length === 1 ? 'page' : 'pages'} (folders with an \`index.html\`), `
    + `${number(report.total.files)} files, ${number(report.total.bytes)} bytes.`, '');
  lines.push('| Files of the export | MB | Bytes | Count |', '| --- | ---: | ---: | ---: |');
  for (const c of report.categories) {
    lines.push(`| ${c.label} | ${megabytes(c.bytes)} | ${number(c.bytes)} | ${number(c.files)} |`);
  }
  lines.push(`| **Total** | **${megabytes(report.total.bytes)}** | **${number(report.total.bytes)}** | `
    + `**${number(report.total.files)}** |`, '');
  if (pages.length) {
    const shown = pages.slice(0, top);
    lines.push(`## The ${shown.length === 1 ? 'largest page' : `${shown.length} largest pages`}`, '');
    lines.push('| Page | `index.html` bytes | DOM elements | `aside#nd-sidebar` bytes |', '| --- | ---: | ---: | ---: |');
    for (const p of shown) {
      lines.push(`| ${cell(p.page)} | ${number(p.bytes)} | ${number(p.elements)} | ${number(p.sidebar)} |`);
    }
    const most = pages.reduce((a, b) => (b.elements > a.elements ? b : a));
    const widest = pages.reduce((a, b) => (b.sidebar > a.sidebar ? b : a));
    lines.push('', `Most DOM elements: ${number(most.elements)} (${most.page}). Largest \`aside#nd-sidebar\`: `
      + `${number(widest.sidebar)} bytes (${widest.page}).`, '');
  }
  if (budgets.length) {
    lines.push('## Budgets', '');
    for (const b of budgets) {
      const head = `- \`${b.flag} ${b.limit}\`: `;
      const value = (v) => `${number(v.value)} ${b.unit}`;
      if (!b.max.page) lines.push(`${head}${b.over.length ? 'over' : 'within'}, ${value(b.max)}`);
      else if (!b.over.length) lines.push(`${head}within, at most ${value(b.max)} (${b.max.page})`);
      else {
        const named = b.over.slice(0, 20).map((v) => `${v.page} (${value(v)})`).join(', ');
        const more = b.over.length > 20 ? `, and ${number(b.over.length - 20)} more` : '';
        lines.push(`${head}over on ${number(b.over.length)} ${b.over.length === 1 ? 'page' : 'pages'}: ${named}${more}`);
      }
    }
  }
  while (lines.at(-1) === '') lines.pop();
  return `${lines.join('\n')}\n`;
}

// ---------------------------------------------------------------- the command line

const USAGE = 'usage: node scripts/scale/export-report.mjs <out> [--max-total B] [--max-page B] [--max-elements N]';

class UsageError extends Error {}

/** The command line read: the export's folder and the budgets given. Throws a UsageError at the first mistake. */
function parseArgs(argv) {
  const limits = {};
  const operands = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') return { help: true };
    if (!arg.startsWith('-') || arg === '-') {
      operands.push(arg);
      continue;
    }
    const eq = arg.indexOf('=');
    const flag = eq > 0 ? arg.slice(0, eq) : arg;
    const budget = BUDGETS.find((b) => b.flag === flag);
    if (!budget) throw new UsageError(`unknown option ${flag}`);
    const text = eq > 0 ? arg.slice(eq + 1) : argv[++i];
    if (text === undefined) throw new UsageError(`${flag} needs a value`);
    if (!/^\d+$/.test(text)) throw new UsageError(`${flag} takes a number of ${budget.unit}, not ${text}`);
    limits[budget.key] = Number(text);
  }
  if (!operands.length) throw new UsageError('the folder of a static export is needed, such as docs/out');
  if (operands.length > 1) throw new UsageError(`one folder, not ${operands.length}`);
  return { out: operands[0], limits };
}

/**
 * Runs the report: exit 0 within the budgets given, 1 over one, 2 for a mistake on the command line or no folder.
 * @param {string[]} argv the arguments after the script
 * @param {{ cwd?: string, stdout?: { write(s: string): unknown }, stderr?: { write(s: string): unknown } }} [io]
 * @returns {number}
 */
export function main(argv, { cwd = process.cwd(), stdout = process.stdout, stderr = process.stderr } = {}) {
  let args;
  try {
    args = parseArgs(argv);
  } catch (e) {
    if (!(e instanceof UsageError)) throw e;
    stderr.write(`export-report: ${e.message}\n${USAGE}\n`);
    return 2;
  }
  if (args.help) {
    stdout.write(`${USAGE}\n`);
    return 0;
  }
  const out = path.resolve(cwd, args.out);
  let isFolder = false;
  try {
    isFolder = fs.statSync(out).isDirectory();
  } catch {
    // no such folder
  }
  if (!isFolder) {
    stderr.write(`export-report: no folder ${args.out}\n`);
    return 2;
  }
  const report = exportReport(out);
  const budgets = checkBudgets(report, args.limits);
  stdout.write(formatReport(report, budgets, { title: args.out }));
  const over = budgets.filter((b) => b.over.length);
  if (over.length) {
    stderr.write(`export-report: over budget: ${over.map((b) => b.flag).join(', ')}\n`);
    return 1;
  }
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  process.exitCode = main(process.argv.slice(2));
}
