// The doc-comment engine: the raw blocks the parser attached to an entity become MDX-safe Markdown, read in the
// style they were written in:
//   ford     Markdown, FORD metadata lines (author: …), @note…@endnote environments, [[links]], \( \) and \[ \] maths,
//            {!file!} includes;
//   doxygen  \brief, \details, \param[in] x …, \return, \note, \see, \author, \verbatim, \code, \f$ maths, \b \c \e,
//            \pre, \post, \li, \section, HTML tags and character references;
//   lapack   Doxygen whose argument docs are \verbatim blocks that open with "X is DOUBLE PRECISION array, …".
// Doxygen and LAPACK text is not Markdown, so it is escaped as plain text: `B(LDB,*)` must not become emphasis.

import {
  IMAGE, escapeText, safeMarkdown, plainText, inlineCode, stripHtmlComments, codeLang, fenceInfo, headingParts,
  headingText, mdLink, htmlTag, resolveTags, tidy, decodeRefs,
} from '../emit/mdx.js';
import {
  HEADING, HTML_HEADING, LIST_ITEM, RULE, TABLE_DELIM, blockTags, codeLines, codeSpans, columns, detab, escapeTicks,
  fenceAt, fenceOf, fencedLines, inSpan, joinAddresses, joinSpans, textStart,
} from './markdown.js';
import { extractMath, restoreMath, mathAsText, mathAsWritten, cleanControls } from './math-spans.js';

/**
 * @typedef {{ dir: string, line: number, lines: string[] }} DocBlock
 * @typedef {object} Doc
 * @property {'ford'|'doxygen'|'lapack'|'none'} style
 * @property {string} summary the first paragraph, as MDX
 * @property {string} body the whole documentation, as MDX (summary included)
 * @property {Record<string, string>} params argument docs from \param, by lower-case name, as MDX
 * @property {Record<string, string>} paramIntents the intents \param[in|out|in,out] states
 * @property {Record<string, string>} paramTypes "X is …" lines of LAPACK argument docs
 * @property {string} [returns] as MDX
 * @property {Record<string, string>} meta author, date, version, …
 * @property {string} [group] the \ingroup name
 * @property {boolean} [deprecated]
 */

/**
 * What a link resolver gives for a name: its URL; or an object, `url` the link (none: the name stays as code), `label`
 * the text shown instead of the name as written, and `unresolved` a message for a `link-unresolved` diagnostic (a link
 * that names nothing, or a child its parent lacks, when it links to the parent); or null: the name names nothing.
 * @typedef {string | { url?: string, label?: string, unresolved?: string } | null} LinkTarget
 */

/**
 * FORD's kinds of entity, as `[[name(kind)]]` and `[[name:child(kind)]]` name them, and the kinds of entity each takes
 * (the words pages.js and an inventory give the entities): FORD's own (module, submodule, type, interface,
 * absinterface, procedure, subroutine, function, variable, program, blockdata, common, namelist, enum) with the
 * synonyms FORD reads (proc, block, file, bound, final, constructor, modproc), and `sourcefile` and `page`.
 */
export const LINK_KINDS = {
  module: ['module'],
  submodule: ['submodule'],
  type: ['type'],
  interface: ['interface', 'absinterface'],
  absinterface: ['absinterface'],
  procedure: ['subroutine', 'function', 'interface'],
  proc: ['subroutine', 'function', 'interface'],
  modproc: ['subroutine', 'function'],
  subroutine: ['subroutine'],
  function: ['function'],
  variable: ['variable', 'component', 'enumerator'],
  program: ['program'],
  blockdata: ['blockdata'],
  block: ['blockdata'],
  common: ['common'],
  namelist: ['namelist'],
  enum: ['enum', 'enumerator'],
  bound: ['binding'],
  binding: ['binding'],
  final: ['final'],
  constructor: ['interface'],
  sourcefile: ['sourcefile'],
  file: ['sourcefile'],
  page: ['page'],
};

/**
 * FORD's order between entities of one name that a link could mean, by the kinds of LINK_KINDS' lists, the lowest
 * first: modules, submodules, types, procedures (generic interfaces among them), source files, abstract interfaces,
 * programs, block data, namelists; then what FORD does not look for in the whole project. An entity of several kinds
 * ranks as the lowest of them. The generated pages (src/emit/pages.js) and a site's pages (remark/inventory.js) choose
 * by it.
 */
export const LINK_RANK = {
  module: 0, submodule: 1, type: 2, subroutine: 3, function: 3, interface: 3, sourcefile: 4, absinterface: 5,
  program: 6, blockdata: 7, namelist: 8, common: 8, variable: 9, component: 9, enum: 10, enumerator: 11, binding: 12,
  final: 12,
};

/** [[name(subroutine)]] and [[name(function)]] that find none of that kind take any procedure, as FORD does. */
export const LINK_FALLBACK = { subroutine: 'procedure', function: 'procedure' };

/** FORD's links: `[[name]]`, `[[name(kind)]]`, `[[name:child]]`, `[[name(kind):child(kind)]]`; a file name has a dot. */
const LINK = /\[\[\s*(\w+(?:\.\w+)?)\s*(?:\(\s*(\w+)\s*\))?\s*(?::\s*(\w+)\s*(?:\(\s*(\w+)\s*\))?)?\s*\]\]/g;

const FORD_META = new Set([
  'author', 'date', 'version', 'license', 'copyright', 'category', 'deprecated', 'display', 'graph', 'proc_internals',
  'source', 'summary', 'title', 'media_dir',
]);
// Doxygen: a structural command, an admonition in its backslash form (@note and its kin are FORD environments), an
// inline command with its argument, or Doxygen's maths
const DOXY = /(^|\s)[@\\](brief|short|details|param|tparam|returns?|retval|author|authors|date|version|ingroup|defgroup|addtogroup|file|par|verbatim|code|see|sa|deprecated|since|pre|post|invariant|copyright|fn|exception|throws?)\b|(^|\s)\\(note|warning|todo|bug|attention|remarks?|li|arg)\b|(^|\s)[@\\](b|c|e|p|a|em)\s+\S|[@\\]f[$[]|^\s*[@\\](?:\{\s*$|\})/m;
// Doxygen's maths, which stays a sign of it where the maths is lifted out
const DOXY_MATH = /[@\\]f[$[]/;
// where maths or code can start
const NO_PROSE = /[$`]|~~~|\\[([]|\\begin\{|\.\. math::/;
const ENV = { note: ['info', 'Note'], warning: ['warn', 'Warning'], todo: ['info', 'To do'], bug: ['error', 'Bug'], history: ['info', 'History'], attention: ['warn', 'Attention'], remark: ['info', 'Remark'], remarks: ['info', 'Remarks'], deprecated: ['warn', 'Deprecated'] };

/**
 * Renders the doc blocks of one entity.
 * @param {DocBlock[]|undefined} blocks
 * @param {{ resolve?: (name: string, child?: string, how?: { kind?: string, childKind?: string }) => LinkTarget,
 *   style?: string, name?: string, math?: 'katex'|'code', languages?: string[], ns?: string,
 *   include?: (file: string) => string|null, aliases?: Record<string, string>,
 *   page?: (path: string, hash: string, written: string) => Exclude<LinkTarget, string | null>, top?: boolean,
 *   headings?: boolean | { ids?: Set<string> },
 *   report?: (d: { code: string, severity: 'warning'|'info', message: string, line: number }) => void }} [opts]
 *   resolve: a name's link (FORD's [[links]] pass the kinds they name, lower-case); math: 'code' shows maths as code,
 *   for a site without remark-math; languages: the code blocks a plugin of the site draws, which keep their language
 *   (codeLang); ns: a prefix, unique on the page, for the doc's footnote and link labels; include: reads a FORD
 *   {!file!} include; aliases: FORD's |name| aliases (|page|/a/b.html becomes the page's URL when `page` is one);
 *   page: what a link to one of FORD's pages leads to (pageLinker), by its path, /a/b.html, its #id and the link as
 *   written; top: the doc is a project file's text, which stands at the top of FORD's output, so that its links to
 *   those pages are page/a/b.html, not ../page/a/b.html; headings: Markdown headings stay headings, each with a unique
 *   id ([#id]), instead of bold paragraphs (ids taken from `ids`, which gets them); report: a [[link]] that names
 *   nothing or a link that `page` finds broken (link-unresolved, a warning) and an alias that is none (alias-unknown,
 *   info), at the line of the doc block that holds it
 * @returns {Doc}
 */
export function renderDoc(blocks, opts = {}) {
  const empty = { style: 'none', summary: '', body: '', params: {}, paramIntents: {}, paramTypes: {}, meta: {} };
  if (!blocks?.length) return empty;
  // a diagnostic, at the line of the block that holds the text (the first block's line when an include brought it)
  const report = opts.report;
  opts = { ...opts, diag: report ? (code, severity, message, text) => report({ code, severity, message, line: lineOf(blocks, text) }) : () => {} };
  const raw = [];
  let end = -1;
  for (const b of blocks) {
    // a Doxygen block with \file documents the file, not the entity that follows it
    if (b.lines.some((l) => /^\s*[@\\]file\b/.test(l))) continue;
    // blocks on consecutive lines (a trailing `!!` doc continued below its statement) are one paragraph;
    // blocks apart from each other are separate paragraphs
    if (raw.length && b.line !== end + 1) raw.push('');
    raw.push(...b.lines);
    end = b.end ?? b.line + b.lines.length - 1;
  }
  let lines = stripHtmlComments(dedent(raw.map((l) => cleanControls(l).trimEnd())));
  if (lines.some((l) => l.includes('{!'))) lines = includes(lines, opts.include);
  while (lines.length && !lines[0].trim()) lines.shift();
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
  if (!lines.length) return empty;
  const text = lines.join('\n');
  const style = opts.style ?? (isDoxygen(text) ? (/\\verbatim/.test(text) && /\\param\[/.test(text) ? 'lapack' : 'doxygen') : 'ford');
  // maths is lifted out before anything is escaped, and put back at the end
  const { text: lifted, spans } = extractMath(text, { doxygen: style !== 'ford' });
  const lifts = lifted.split('\n');
  const doc = style === 'ford' ? renderFord(lifts, { ...opts, maths: spans }) : renderDoxygen(lifts, style, opts);
  if (!spans.length) return doc;
  const back = (s) => (typeof s === 'string' ? restoreMath(s, spans, opts.math) : s);
  const params = {}, paramTypes = {};
  for (const [k, v] of Object.entries(doc.params)) params[k] = back(v);
  for (const [k, v] of Object.entries(doc.paramTypes)) paramTypes[k] = mathAsText(v, spans);
  return { ...doc, summary: back(doc.summary), body: back(doc.body), returns: back(doc.returns), params, paramTypes };
}

/**
 * Whether a doc is Doxygen's: its prose holds a command, or it has Doxygen's maths. A formula's `\arg G` is TeX, and
 * code only shows what a comment can say. A command before any of these is in the prose, which needs no second reading.
 */
function isDoxygen(text) {
  const command = DOXY.exec(text);
  if (!command) return false;
  const other = text.search(NO_PROSE);
  if (other < 0 || command.index + command[0].length <= other) return true;
  const { text: prose, spans } = extractMath(text, { prose: true });
  return DOXY.test(prose) || spans.some((s) => DOXY_MATH.test(s.src));
}

/** Removes the indentation every non-blank line shares. */
export function dedent(lines) {
  let min = Infinity;
  for (const l of lines) {
    if (!l.trim()) continue;
    const n = l.length - l.trimStart().length;
    if (n < min) min = n;
  }
  return min === Infinity || min === 0 ? lines.slice() : lines.map((l) => l.slice(Math.min(min, l.length - l.trimStart().length)));
}

/**
 * The line of the first block line that holds `text`, whose last word goes on no further there (`x.html#a` is not in
 * `x.html#ab`); the first block's line when none does.
 */
function lineOf(blocks, text) {
  const whole = new RegExp(`${text.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&')}${/\w$/.test(text) ? '(?![\\w-])' : ''}`);
  for (const b of blocks) {
    const k = b.lines.findIndex((l) => whole.test(l));
    if (k >= 0) return b.line + k;
  }
  return blocks[0]?.line ?? 0;
}

// a line that is a heading: an ATX one, or a bold title such as **Purpose** or <b>Purpose</b>, as safeMarkdown writes a
// heading without the `headings` option (**The *fast* path**: emphasis and code inside, but no other bold)
const TITLE_LINE = /^#{1,6}\s|^(\*\*|__)(?:`[^`\n]*`|(?!\1)[^`\n])+\1$|^<(b|strong|u)(?:\s[^<>]*)?>(?:(?!<\/?\2[\s>]).)+<\/\2>$/;

// a paragraph of images alone, such as the badges of a README, with links around them or without
const IMAGES = /^(?:\s|\[?!\[[^\]]*\]\([^()]*\)(?:\]\([^()]*\))?|<br \/>|<a\b[^<>]*>|<\/a>|<img\b[^<>]*>)+$/;
// what a summary passes over whole: a callout, and an HTML list or table
const HOLDER = /<(\/?)(Callout|dl|ol|table|ul)\b[^<>]*>/g;
// the markers of the list items that open at the start of a text
const MARKERS = /^(?:(?:[-*+]|\d{1,9}[.)])(?:\s+|$))+/;
// a list item that opens below a line of text: another number than 1, or a marker alone, is text there
const ITEM_BELOW = /^\s*(?:[-*+]|1[.)])\s+\S/;
const tableAt = (lines, k) => lines[k].includes('|') && TABLE_DELIM.test(lines[k + 1] ?? '');
/** How many of the lines the paragraph that they open has, which a list, a quote or a table below its text ends. */
const paragraphEnd = (lines) => {
  const quote = /^\s*>/;
  const item = LIST_ITEM.test(lines[0]) ? LIST_ITEM : ITEM_BELOW;
  const ends = (l, k) => item.test(l) || (quote.test(l) && !quote.test(lines[0])) || tableAt(lines, k);
  const end = lines.findIndex((l, k) => k > 0 && ends(l, k));
  return end < 0 ? lines.length : end;
};
// a comment laid out as a man page opens with the heading NAME and `name(3f) - what it does`, often indented as code
const MAN_PAGE = /^(?:\*\*|#+ )name\b[^\n]*\n+(```text\n)?\s*[\w.%]+(?:\(\w+\))?\s+-\s+(\S.*(?:\n(?!```).*\S.*)*)/i;
// a paragraph that starts with a block element of HTML
const BLOCK_START = /^<\/?(?:blockquote|dd|div|dl|dt|hr|li|ol|table|t[bdhr]|tbody|tfoot|thead|ul)\b/;

/**
 * The first paragraph of prose of a doc's MDX: outside callouts, lists and tables, and not a code block, a rule, a
 * heading, a lone bold title or images alone; a title with text on its next line leaves that text. A doc that holds
 * nothing else gives its callout's first paragraph, or else its list's first item. A man page gives what stands after
 * its name.
 */
const firstParagraph = (md) => {
  const man = MAN_PAGE.exec(md);
  if (man) return man[1] ? escapeText(man[2]) : man[2];
  const all = md.split('\n');
  const code = fencedLines(all);
  const open = [];
  const outside = [];
  const inNotes = [];
  all.forEach((line, i) => {
    const inside = open.slice();
    if (!code[i] && !/^\s*\|/.test(line)) {
      const spans = codeSpans(line);
      for (const m of line.matchAll(HOLDER)) {
        if (inSpan(spans, m.index)) continue;
        if (!m[1]) open.push(m[2]);
        else if (open.includes(m[2])) open.length = open.lastIndexOf(m[2]);
        inside.push(m[2]);
      }
    }
    const text = code[i] || RULE.test(line) ? '' : line;
    outside.push(inside.length ? '' : text);
    inNotes.push(inside.every((x) => x === 'Callout') ? text : '');
  });
  let item = '';
  for (const lines of [outside, inNotes]) {
    let list = false;
    for (const p of lines.join('\n').split(/\n\s*\n/)) {
      const rest = p.trim().split('\n');
      while (rest.length && TITLE_LINE.test(rest[0].trim())) rest.shift();
      const t = rest.slice(0, paragraphEnd(rest)).join('\n').replace(/^[ \t]*(?:>[ \t]?)+/gm, '').trim();
      if (!t || IMAGES.test(t) || tableAt(rest, 0)) continue;
      // an item of a list, or a paragraph in one, which stands further in
      list = LIST_ITEM.test(t) || (list && /^\s/.test(p));
      if (list) item ||= t.replace(MARKERS, '');
      else if (!BLOCK_START.test(t) && plainText(t)) return t;
    }
  }
  return plainText(item) ? item : '';
};

/**
 * FORD's {!file!} includes (markdown-include), outside code but in a <pre> block: the file's text through `read`
 * (recursively, never the same file twice), or nothing when it cannot be read.
 */
function includes(lines, read, seen = new Set()) {
  const code = codeLines(lines, { pre: false });
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (code[i] || !line.includes('{!')) { out.push(line); continue; }
    const spans = codeSpans(line);
    let cur = '';
    let last = 0;
    for (const m of line.matchAll(/\{!\s*(.+?)\s*!\}/g)) {
      if (inSpan(spans, m.index)) continue;
      cur += line.slice(last, m.index);
      last = m.index + m[0].length;
      const file = m[1];
      const text = read && !seen.has(file) ? read(file) : null;
      if (typeof text !== 'string') continue;
      const inner = includes(text.replace(/\r/g, '').replace(/\n$/, '').split('\n'), read, new Set([...seen, file]));
      if (inner.length === 1) { cur += inner[0]; continue; }
      out.push(cur + inner[0], ...inner.slice(1, -1));
      cur = inner[inner.length - 1];
    }
    out.push(cur + line.slice(last));
  }
  return out;
}

// ---------------------------------------------------------------- FORD

function renderFord(lines, opts) {
  const meta = {};
  let i = 0;
  // FORD metadata: `key: value` lines at the very start (up to 3 spaces in, as FORD reads them), known keys only,
  // read leniently (a bad value stays text); a line 4 or more spaces in continues the previous value
  let last = null;
  for (; i < lines.length; i++) {
    const m = /^ {0,3}([A-Za-z_]+)\s*:\s*(.*)$/.exec(lines[i]);
    if (m && FORD_META.has(m[1].toLowerCase())) {
      last = m[1].toLowerCase();
      meta[last] = m[2].trim();
      continue;
    }
    if (last && /^ {4,}\S/.test(lines[i])) {
      meta[last] = `${meta[last]} ${lines[i].trim()}`.trim();
      continue;
    }
    break;
  }
  let rest = joinSpans(joinAddresses(lines.slice(i)).lines);
  while (rest.length && !rest[0].trim()) rest.shift();
  if (opts.aliases) rest = fordAliases(rest, opts);
  if (opts.ns) rest = namespaceLabels(rest, opts.ns);
  const conv = (s) => safeMarkdown(fordLinks(s, opts), { math: opts.math, languages: opts.languages });
  // with `headings`, the headings of the text (not of a note) are lifted out before it is made safe, and put back as
  // headings with ids
  const ids = !opts.headings ? null : typeof opts.headings === 'object' && opts.headings.ids instanceof Set
    ? opts.headings.ids : new Set();
  const text = (s) => {
    if (!ids) return conv(s);
    const lifted = liftHeadings(s);
    // an id made of a heading's text makes way for one that the author gives, below it too
    for (const h of lifted.heads) if (h.id) h.id = uniqueId(h.id, ids);
    return conv(lifted.text).replace(HEADING_MARK, (m, k) => {
      const h = lifted.heads[Number(k)];
      const title = (t) => conv(t).replace(/\s*\n\s*/g, ' ').trim();
      const inner = title(h.text);
      const slug = () => {
        const bare = withoutImages(h.text);
        return headingSlug(mathAsWritten(plainText(bare === h.text ? inner : title(bare)), opts.maths));
      };
      return `${'#'.repeat(h.depth)} ${inner} [#${h.id ?? uniqueId(slug(), ids)}]`;
    });
  };
  // a note's callout stands where the note does, in its list item for one
  const page = (said, markdown) => {
    const md = markdown(said.text).replace(/^([ \t]*)\uE052(\d+)\uE053$/gm, (m, pad, k) => {
      const note = said.notes[Number(k)];
      const [type, title] = ENV[note.kind];
      const callout = `<Callout type="${type}" title="${title}">\n\n${page(note, conv)}\n\n</Callout>`;
      return pad ? callout.replace(/^.+/gm, (l) => pad + detab(l)) : callout;
    }).trimEnd();
    // a list or a fence keeps the indentation that its further lines have too
    return LIST_ITEM.test(md) || fenceOf(md.split('\n')[0]) ? md : md.trimStart();
  };
  const said = page(environments(rest), (s) => text(s.replace(/^\s*\[TOC\]\s*$/gm, '')));
  const summary = firstParagraph(said);
  const body = [said, metaLine(meta)].filter(Boolean).join('\n\n');
  if (meta.deprecated !== undefined && !/^(false|no)$/i.test(meta.deprecated)) {
    // FORD's `deprecated: true`; anything else is the reason
    const why = /^(true|yes|)$/i.test(meta.deprecated) ? 'This is deprecated.' : `Deprecated: ${meta.deprecated}`;
    return { style: 'ford', summary, body: `<Callout type="warn" title="Deprecated">\n\n${escapeText(why)}\n\n</Callout>\n\n${body}`.trim(), params: {}, paramIntents: {}, paramTypes: {}, meta, deprecated: true };
  }
  return { style: 'ford', summary, body, params: {}, paramIntents: {}, paramTypes: {}, meta };
}

const NOTE = /^\s*@(note|warning|todo|bug|history)\b\s*/i;
const NOTE_END = /@end(note|warning|todo|bug|history)\b/gi;

/**
 * FORD's environments: `text`, the lines with a mark, \uE052k\uE053, as far in as each environment stands, and `notes`,
 * the environments in that order, each with its `kind` and the `text` and `notes` in it. A line that begins with
 * `@note` or its kin starts one. It ends at its own end marker, which may stand anywhere on a line, blank lines and
 * other notes before it included; with none, at the first blank line outside code, at the next note or with the note
 * around it. A marker in code is text, as is an end marker that ends nothing.
 */
function environments(lines) {
  const code = codeLines(lines);
  // the lines, with the markers as records of their own; an end marker ends the last note of its kind that is open
  const rows = [];
  const open = [];
  lines.forEach((line, i) => {
    if (code[i]) {
      rows.push({ text: line, code: true });
      return;
    }
    const start = NOTE.exec(line);
    if (start) {
      const note = { note: start[1].toLowerCase(), at: columns(line), ended: false };
      rows.push(note);
      open.push(note);
    }
    let at = start ? start[0].length : 0;
    const from = rows.length;
    const spans = codeSpans(line);
    for (const m of line.matchAll(NOTE_END)) {
      const k = open.findLastIndex((x) => x.note === m[1].toLowerCase());
      if (inSpan(spans, m.index) || k < 0) continue;
      if (line.slice(at, m.index).trim()) rows.push({ text: line.slice(at, m.index) });
      open[k].ended = true;
      rows.push({ end: open[k] });
      open.length = k;
      at = m.index + m[0].length;
    }
    // text after a marker stands as far in as its line
    if (at === 0) rows.push({ text: line });
    else if (line.slice(at).trim()) rows.push({ text: ' '.repeat(columns(line)) + line.slice(at).trim() });
    // whether the note's text starts on its marker's line: its further lines then lose the marker's column alone
    if (start) rows[from - 1].inline = rows[from]?.text !== undefined;
  });
  let r = 0;
  const read = (note) => {
    const notes = [];
    const md = [];
    for (; r < rows.length; r++) {
      const row = rows[r];
      if (row.end) {
        // the end of this note, or of one around it
        if (row.end === note) r++;
        break;
      }
      if (row.note) {
        if (note && !note.ended) break;
        r++;
        notes.push({ kind: row.note, ...read(row) });
        r--;
        md.push(`${' '.repeat(row.at)}\uE052${notes.length - 1}\uE053`);
        continue;
      }
      if (note && !note.ended && !row.code && !row.text.trim()) break;
      md.push(row.text);
    }
    if (!note) return { text: md.join('\n'), notes };
    const body = !note.inline ? dedent(md)
      : md.map((l) => (columns(l) < note.at ? l.trimStart() : detab(l).slice(note.at)));
    return { text: body.join('\n').trim(), notes };
  };
  return read(null);
}

/**
 * [[name]], [[name(kind)]], [[name:child]] and [[name(kind):child(kind)]] become links, or inline code when they do not
 * resolve; with a resolver, one that names nothing is reported (link-unresolved).
 */
function fordLinks(s, opts) {
  if (!s.includes('[[')) return s;
  const resolve = opts.resolve;
  const code = codeLines(s.split('\n'));
  // the backticks of a link's name pair with no other
  const lines = s.split('\n').map((line, i) => (code[i] ? line : escapeTicks(line)));
  const spans = []; // the code of the text
  let from = 0;
  lines.forEach((line, i) => {
    if (code[i]) spans.push([from, from + line.length]);
    else for (const [a, b] of codeSpans(line)) spans.push([from + a, from + b]);
    from += line.length + 1;
  });
  return lines.join('\n').replace(LINK, (m, name, kind, child, childKind, at) => {
    if (inSpan(spans, at)) return m;
    const label = child ? `${name}%${child}` : name;
    const r = resolve ? resolve(name, child, { kind: kind?.toLowerCase(), childKind: childKind?.toLowerCase() }) : null;
    const hit = typeof r === 'string' ? { url: r } : r;
    const written = m.replace(/\s+/g, '');
    if (resolve && (!hit || hit.unresolved)) {
      opts.diag('link-unresolved', 'warning', hit?.unresolved ?? `${written} links to nothing: no ${name} is known`, m);
    }
    const shown = inlineCode(hit?.label ?? label);
    return hit?.url ? `[${shown}](${hit.url})` : shown;
  });
}

/** A resolver's answer as a URL, or null (Doxygen's \ref, \see and \copydoc). */
const urlOf = (r) => (typeof r === 'string' ? r : r?.url ?? null);

// one of FORD's pages after page_dir's address: its path, /a/b.html, and its #id, in which parentheses pair, without
// the punctuation after that
const PAIR = String.raw`\([^\s|()"'<>]*\)`;
const PAGE = String.raw`(\/[^\s|)"'<>]*?\.html(?![\w/-]))`
  + String.raw`(#(?:(?:[^\s|()"'<>]|${PAIR})*(?:[^\s|()"'<>.,;:!?]|${PAIR}))?)?`;
const pageLink = (up) => new RegExp(String.raw`(\]\(\s*<?|\bhref\s*=\s*["'])(${up}page${PAGE})`, 'g');
/** A link from an entity's page to one of page_dir's: FORD's output has both one folder down, the latter in `page`. */
const UP_TO_PAGE = pageLink(String.raw`\.\.\/+`);
/** And from a project file's text, at the top of the output. */
const TOP_TO_PAGE = pageLink(String.raw`(?:\.\.?\/+)?`);
const ALIAS = new RegExp(String.raw`(?<!\\)\|([^ |][^|]*?)\|(?:${PAGE})?`, 'g');

/** The URL under `base` that FORD's page at `path` has: /a/b.html is a/b, and /a/index.html the folder a. */
const pageUrl = (base, path) => `${base}${path.replace(/\.html$/, '').replace(/\/index$/, '')}` || '/';

/**
 * FORD's |name| aliases, outside code. FORD's `|page|/a/b.html` becomes the page's URL, `<page>/a/b` (and
 * `|page|/a/index.html` the folder's, `<page>/a`), and so does a link to `../page/a/b.html` (`page/a/b.html` at the
 * `top`), both as `page` says. A name that is no alias stays as written, and is reported (alias-unknown) when it reads
 * as a name, outside a table row.
 */
function fordAliases(lines, { aliases, page, top, diag }) {
  const code = codeLines(lines);
  const toPage = (path, hash, written) => {
    const to = page?.(path, hash, written) ?? { url: pageUrl(aliases.page, path) + hash };
    if (to.unresolved) diag('link-unresolved', 'warning', to.unresolved, path + hash);
    return to.url;
  };
  return lines.map((line, i) => {
    if (code[i]) return line;
    const l = aliases.page === undefined ? line
      : line.replace(top ? TOP_TO_PAGE : UP_TO_PAGE, (m, open, written, path, hash = '', at) => (
        inSpan(codeSpans(line), at) ? m : `${open}${toPage(path, hash, written)}`));
    if (!l.includes('|')) return l;
    const spans = codeSpans(l);
    const row = /^\s*\||\|\s*$/.test(l);
    return l.replace(ALIAS, (m, name, path, hash = '', at) => {
      if (inSpan(spans, at)) return m;
      if (Object.hasOwn(aliases, name)) {
        return path && name === 'page' ? toPage(path, hash, m) : `${aliases[name]}${path ?? ''}${hash}`;
      }
      if (!row && /^[A-Za-z_][\w.-]*$/.test(name)) diag('alias-unknown', 'info', `|${name}| is no alias: it stays as written`, `|${name}|`);
      return m;
    });
  });
}

/**
 * Whether a page with these ids has the place that a link's hash names: `#` and `#top` are the top of every page.
 * @param {Set<string>} ids
 * @param {string} hash
 */
function hasPlace(ids, hash) {
  if (/^#(?:top)?$/i.test(hash)) return true;
  try {
    return ids.has(decodeURIComponent(hash.slice(1)));
  } catch {
    return ids.has(hash.slice(1));
  }
}

/**
 * The hash of a link to one of FORD's pages, or, when the page lacks the place it names, none and the message.
 * @param {{ ids?: (links: object) => Set<string> }} file the page, as buildPages' pageFiles has it
 * @param {{ hash: string, written: string, links: object }} link `links`: what the pages' [[links]] and aliases are
 * @returns {{ hash: string, unresolved?: string }}
 */
export function pageHash(file, { hash, written, links }) {
  if (!hash || !file.ids || hasPlace(file.ids(links), hash)) return { hash };
  return { hash: '', unresolved: `${written} links to the page, which has no ${hash}` };
}

/**
 * renderDoc's `page` for the pages of page_dir: each at its URL under `base`. A link to a page that is not there is
 * reported, and so is one to a place that the page lacks, which leads to the page then.
 * @param {Array<{ file: string, ids?: (links: object) => Set<string> }>} files buildPages' pageFiles
 * @param {string} base pages.baseUrl
 * @param {object} links the `resolve` and `aliases` that the pages are rendered with
 */
export function pageLinker(files, base, links) {
  const byPath = new Map(files.map((f) => [f.file.replace(/\.md$/i, ''), f]));
  return (path, hash, written) => {
    const url = pageUrl(base, path);
    let name = path.replace(/^\/+|\.html$/g, '');
    try {
      name = decodeURIComponent(name);
    } catch { /* as written */ }
    const file = byPath.get(name);
    if (!file) {
      return { url: url + hash, unresolved: `${written} links to nothing: no page ${files.length ? `${name} in` : 'from'} pages.dir` };
    }
    const to = pageHash(file, { hash, written, links });
    return { url: url + to.hash, unresolved: to.unresolved };
  };
}

// ---------------------------------------------------------------- headings (the `headings` option)

// an image that the caller lifted out of the text, to put it back into the rendered text
const IMAGE_MARK = /\uE050\d+\uE051/g;
const ANY_IMAGE = new RegExp(`${IMAGE.source}|${/!\[(?:[^[\]\\]|\\.)*\]\[[^\]]*\]/.source}`, 'g');
/** A heading's text with a mark in the place of each image outside code, which headingSlug passes over. */
function withoutImages(text) {
  if (!text.includes('![')) return text;
  const spans = codeSpans(text);
  return text.replace(ANY_IMAGE, (...m) => (inSpan(spans, m.at(-2)) ? m[0] : '\uE0500\uE051'));
}
/** A lifted heading's place in the text: a line of its own, which the rendered text gets back as a heading. */
const HEADING_MARK = /^(\d+)$/gm;

/**
 * The text with each heading outside code (ATX, `# Title`, setext, a paragraph of one line underlined with `===` or
 * `---`, and an <h2> alone on its line) put out as a mark on a line of its own, between blank lines; `heads` holds
 * their depths, their texts and the ids that the author gives them.
 */
function liftHeadings(md) {
  const lines = md.split('\n');
  const code = codeLines(lines);
  const out = [];
  const heads = [];
  let para = 0; // the lines of the open paragraph: a setext underline makes one line a heading
  const lift = (depth, { text, id }) => {
    heads.push({ depth, text, id });
    out.push('', `${heads.length - 1}`, '');
    para = 0;
  };
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (code[i]) {
      out.push(l);
      para = 0;
      continue;
    }
    const atx = columns(l) < 4 ? HEADING.exec(l) : null;
    if (atx && headingText(atx[2])) {
      lift(atx[1].length, headingParts(atx[2]));
      continue;
    }
    const tagged = HTML_HEADING.exec(l);
    if (tagged && !tagged[3].trim() && columns(l) < 4) {
      const id = /^[^>]*\sid\s*=\s*["']?([\w.:-]+)(?=["'\s>])/i.exec(l)?.[1];
      lift(Number(tagged[1]), { text: tagged[2].trim(), id });
      continue;
    }
    const under = /^ {0,3}(=+|-+)[ \t]*$/.exec(l);
    if (under && para === 1) {
      lift(under[1][0] === '=' ? 1 : 2, headingParts(out.pop(), { atx: false }));
      continue;
    }
    out.push(l);
    // a paragraph's line: not a blank line, a list item, a quote, a table row, HTML or indented code
    if (!l.trim() || /^ {0,3}([-*+]|\d{1,9}[.)])(\s|$)|^\s*[>|<\uE052]|^ {4}/.test(l) || l.includes('|')) para = 0;
    else para++;
  }
  return { text: out.join('\n'), heads };
}

/**
 * A heading's id, as FORD makes it with Python-Markdown's toc (FORD 7.0.13 with `md_extensions:
 * markdown.extensions.toc`), so that FORD's own links to it hold: NFKD, then only ASCII (an accent goes, and so do
 * Cyrillic and CJK letters and ß), what is not a word character, a space or `-` dropped, lower case, and each run of
 * `-` and spaces one `-` (`a - b` gives `a-b`). A formula gives its TeX, `$x^2$` x2, and an image nothing. Empty for a
 * heading with nothing left.
 */
function headingSlug(text) {
  return text.replace(IMAGE_MARK, '').normalize('NFKD').replace(/[^\x00-\x7F]/g, '').replace(/[^\w\s-]/g, '').trim().toLowerCase()
    .replace(/[-\s]+/g, '-');
}

/**
 * `base` when it is not in `ids`, else numbered as Python-Markdown's toc numbers a repeat (its unique()), so that FORD's
 * links to a repeated heading hold: an id ending in `_N` takes `_N+1`, any other `_1` (`example`, `example_1`,
 * `example_2`; `x_1` repeated is `x_2`; an empty base `_1`, `_2`, as `Привет мир` gives). It joins them.
 */
function uniqueId(base, ids) {
  let id = base;
  while (!id || ids.has(id)) {
    const m = /^(.*)_([0-9]+)$/.exec(id);
    id = m ? `${m[1]}_${Number(m[2]) + 1}` : `${id}_1`;
  }
  ids.add(id);
  return id;
}

/**
 * Footnotes and link reference definitions belong to their doc, but a page holds many docs and Markdown resolves
 * labels page-wide: the labels a doc defines are prefixed with its namespace, in their definitions and references.
 */
function namespaceLabels(lines, ns) {
  const code = codeLines(lines);
  const norm = (l) => l.trim().replace(/\s+/g, ' ').toLowerCase();
  const notes = new Set();
  const links = new Set();
  let blockStart = true;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (code[i]) { blockStart = false; continue; }
    if (!l.trim()) { blockStart = true; continue; }
    const fn = /^ {0,3}\[\^([^\]\s]+)\]:/.exec(l);
    if (fn) { notes.add(norm(fn[1])); blockStart = false; continue; }
    const ld = /^ {0,3}\[((?:[^\][\\]|\\.)+)\]:\s*\S/.exec(l);
    if (ld && blockStart && !ld[1].startsWith('^')) { links.add(norm(ld[1])); continue; }
    blockStart = false;
  }
  if (!notes.size && !links.size) return lines;
  const ref = (label) => `${ns}-${label}`;
  return lines.map((l, i) => {
    if (code[i]) return l;
    const spans = codeSpans(l);
    // a definition at the start of the line
    let head = '';
    let body = l;
    const def = /^( {0,3})\[(\^?)((?:[^\][\\]|\\.)+)\]:/.exec(l);
    if (def && (def[2] ? notes.has(norm(def[3])) : links.has(norm(def[3])))) {
      head = `${def[1]}[${def[2]}${ref(def[3])}]:`;
      body = l.slice(def[0].length);
    }
    const offset = l.length - body.length;
    body = body.replace(/(!?)\[((?:[^\][\\]|\\.)*)\](?:\[((?:[^\][\\]|\\.)*)\])?/g, (m, bang, text, label, at, s) => {
      const end = at + m.length;
      if (inSpan(spans, at + offset) || s[at - 1] === '[' || s[end] === ']' || s[end] === '(' || (label === undefined && s[end] === ':')) return m;
      if (label !== undefined) {
        const target = label || text;
        return links.has(norm(target)) ? `${bang}[${text}][${ref(target)}]` : m;
      }
      if (text.startsWith('^')) return notes.has(norm(text.slice(1))) ? `[^${ref(text.slice(1))}]` : m;
      return links.has(norm(text)) ? `${bang}[${text}][${ref(text)}]` : m;
    });
    return head + body;
  });
}

// ---------------------------------------------------------------- Doxygen and LAPACK

// commands that only steer Doxygen's own output, and the marks of a group
const DROPPED = /^[@\\](\{|\}.*|callgraph|callergraph|hidecallgraph|hidecallergraph|showinitializer|hideinitializer|showrefby|hiderefby|showrefs|hiderefs|nosubgrouping|showinlinesource|hideinlinesource|privatesection|protectedsection|publicsection|anchor\s+\S+|image\s+(?:latex|rtf|docbook|xml)\b.*)\s*$/;

// a list item of a Doxygen comment: Markdown's markers, and -#, whose items number themselves
const ITEM = /^(-#|[-*+]|\d{1,9}[.)])(\s+)(.*)$/;
// a marker alone, whose item's text is on the lines below: after a blank line or in a list, as `-` in text is a dash
const BARE = /^(-#|[-*+])()()$/;
// the start of a block of code: its command, or <pre>
const BLOCK = /[@\\](verbatim|code)\b|<[Pp][Rr][Ee]\b[^>]*>/;
/** The end mark of the block of code that a match of BLOCK starts. */
const endMark = (start) => (start[1] ? new RegExp(`[@\\\\]end${start[1]}\\b`) : /<\/pre\s*>/i);
// commands that stand in text, and start no section of their own
const INLINE = /^[@\\](?:(?:[abcenp]|em|ref|cite)\b|f[$[({])/;
// commands that start a section in the middle of a line too, as Doxygen reads them
const MIDLINE = /(see|sa|returns?|result|retval|param|tparam|exception|throws?|pre|post|invariant|note|remarks?|attention|warning|bug|todo|deprecated|authors?|date|version|copyright|since|details?|li|arg|par|section|subsection|subsubsection|paragraph)/;
// what starts on a line of its own though text stands before it: such a command, or a block of code; not the word of a
// \c, what a backslash escapes or a mail address
const CUT = new RegExp(`(?<=\\S\\s*)(?<![@\\\\](?:(?:[abcep]|em|ref)\\s+)?|\\w(?=@))(?:${BLOCK.source}|[@\\\\]${MIDLINE.source}\\b)`, 'g');

/**
 * The lines of a Doxygen comment with what starts there on lines of their own: a command such as \param in the middle
 * of a line, a block of code after text or after a list item's marker, and the text after a block's end mark.
 */
function splitSections(input) {
  const lines = [...input];
  const out = [];
  let end = null; // the end mark of the open block of code
  let at = 0; // how far in the line stands that opened it
  // where a section or a block of code starts after text on line i, outside code spans; a block needs its end mark
  const cutOf = (i) => {
    const spans = codeSpans(lines[i]);
    return [...lines[i].matchAll(CUT)].find((m) => !inSpan(spans, m.index) && (!BLOCK.test(m[0])
      || [lines[i].slice(m.index + m[0].length), ...lines.slice(i + 1)].some((l) => endMark(m).test(l))))?.index;
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const text = line.trimStart();
    const put = (rest) => { lines[i--] = rest; }; // what is left of the line is read as the next one
    let from = 0;
    if (!end) {
      // the marker of a list item before code stands alone, and the code in the item
      const item = ITEM.exec(text);
      const fenced = () => fenceOf(item[3])
        && fenceAt([`${' '.repeat(columns(line))}- ${item[3]}`, ...lines.slice(i + 1)], 0);
      if (item && (BLOCK.exec(item[3])?.index === 0 || fenced())) {
        at = columns(line);
        out.push(`${' '.repeat(at)}${item[1]} `);
        put(' '.repeat(at + item[1].length + item[2].length) + item[3]);
        continue;
      }
      const start = BLOCK.exec(text);
      if (start?.index === 0) {
        end = endMark(start);
        at = columns(line);
        from = line.length - text.length + start[0].length;
      }
    }
    if (end) {
      const m = end.exec(line.slice(from));
      const to = m ? from + m.index + m[0].length : line.length;
      out.push(line.slice(0, to));
      if (m) end = null;
      if (line.slice(to).trim()) put(' '.repeat(at) + line.slice(to).trim());
      continue;
    }
    const fence = fenceAt(lines, i);
    if (fence?.end > 0) {
      out.push(...lines.slice(i, fence.end + 1));
      i = fence.end;
      continue;
    }
    const cut = cutOf(i);
    if (cut === undefined) {
      out.push(line);
      continue;
    }
    // a marker alone before a section is no item
    if (!/^\s*(?:-#|[-*+]|\d{1,9}[.)])\s*$/.test(line.slice(0, cut))) out.push(line.slice(0, cut).trimEnd());
    put(' '.repeat(columns(line)) + line.slice(cut));
  }
  return out;
}

function renderDoxygen(input, style, opts) {
  const d = { brief: [], details: [], params: [], tparams: [], exceptions: [], returns: [], retvals: [], notes: [], see: [], meta: {}, group: undefined, deprecated: false };
  let cur = d.details;
  // the lists that are open, the outermost first: each with its items, the column of its markers and their kind
  const lists = [];
  // the lists, tables and boxes of HTML that are open, each with the number of `lists` around it: no line in one ends a
  // list around it, and its end tag, or that of an item, a row or a cell in it, ends the lists that opened inside
  const elements = [];
  const around = () => elements.at(-1)?.lists ?? 0;
  const take = (arr) => {
    cur = arr;
    lists.length = 0;
    elements.length = 0;
    // a \pre, \post or \invariant with nothing in it shows nothing
    const last = d.details.findLastIndex((x) => x !== '');
    if (d.details[last]?.label) d.details.splice(last, 1);
  };
  // where a line goes: the last item of the innermost list, or the section
  const here = () => lists[lists.length - 1]?.items.at(-1) ?? cur;
  // code, display maths and lists end the brief, as a summary holds none
  const endBrief = () => { if (cur === d.brief) take(d.details); };
  // a list item at column `col`: deeper than the marker above, it starts a list in that item; at its column or left of
  // it, it goes on with the list there, or starts one when its marker is of another kind
  const item = (kind, col, start) => {
    endBrief();
    while (lists.length > around() + 1 && col < lists[lists.length - 1].col) lists.pop();
    const last = lists.length > around() ? lists[lists.length - 1] : undefined;
    if (last && col <= last.col) {
      if (last.kind === kind) {
        last.items.push([]);
        last.col = col;
        return;
      }
      lists.pop();
    }
    const items = [[]];
    here().push({ list: items, start });
    lists.push({ items, col, kind });
  };
  const lines = splitSections(input);
  let i = 0;
  // the text of line i, whose tags open and close the elements
  const say = (text) => {
    let from = 0;
    blockTags(text).forEach(({ at, close, name, holds }, k, tags) => {
      if (holds && !close) {
        const ends = (list) => list.some((x) => x.close && x.name === name);
        if (ends(tags.slice(k + 1)) || lines.some((l, n) => n > i && ends(blockTags(l)))) {
          elements.push({ name, lists: lists.length });
        }
        return;
      }
      const e = holds ? elements.findLastIndex((x) => x.name === name) : elements.length - 1;
      if (e < 0) return;
      if (lists.length > elements[e].lists) {
        if (text.slice(from, at).trim()) here().push(text.slice(from, at));
        from = at;
        lists.length = elements[e].lists;
      }
      if (holds) elements.length = e;
    });
    if (text.slice(from).trim()) here().push(text.slice(from));
  };
  // the lines of a block of code up to its end mark, which ends a line, from the `text` after its start; no blank ones
  // at either end
  const codeTo = (end, text) => {
    const said = [];
    for (let rest = text; rest !== undefined; rest = lines[++i]) {
      const m = end.exec(rest);
      said.push(m ? rest.slice(0, m.index).trimEnd() : rest);
      if (m) break;
    }
    while (said.length && !said[0].trim()) said.shift();
    while (said.length && !said[said.length - 1].trim()) said.pop();
    return said;
  };
  // the text of a command that goes on to a blank line, the next command or a line that is not `its` own; the items of
  // a list in it stand apart
  const section = (text, its = () => true) => {
    const said = [text];
    for (let next; (next = lines[i + 1]?.trim()) && (!/^[@\\][A-Za-z{}]/.test(next) || INLINE.test(next)); i++) {
      const marked = ITEM.exec(next);
      if (marked) said.push(marked[3]);
      else if (its(next, said[said.length - 1])) said.push(`${said.pop()} ${next}`.trim());
      else break;
    }
    return said.filter(Boolean);
  };
  // \see goes on after a comma, and on a line of names alone: text below it is the body's
  const names = (line, before) => /^$|,$/.test(before) || seeAlso(line, opts.resolve).every((x) => x.url || x.text);
  let gap = false; // whether a blank line stands before the line
  let dotted = false; // whether a dot alone does, whose line below stays where the dot left it
  for (; i < lines.length; i++) {
    const line = lines[i];
    const t = line.trim();
    let m;
    if (!t) {
      here().push('');
      gap = !dotted;
      continue;
    }
    const col = columns(line);
    if (/^<\/?p(?:\s[^<>]*)?>/i.test(t)) gap = true; // a paragraph's tag parts the lines as a blank one does
    const li = /^[@\\](li|arg)\b\s*(.*)$/.exec(t);
    const marked = li || RULE.test(t) ? null : ITEM.exec(line.trimStart()) ?? ((gap || lists.length) && BARE.exec(t));
    // a dot alone ends the lists at its column or right of it; those of \li end at a blank line, not at a dot
    dotted = t === '.';
    if (dotted) {
      while (lists.length > around() && (lists.at(-1).kind === 'li' ? gap : lists.at(-1).col >= col)) lists.pop();
      gap = false;
      continue;
    }
    // a line after a blank one stays in the items whose markers it is right of, but for those of \li, which it ends
    if (gap && !li && !marked) {
      while (lists.length > around() && (lists.at(-1).kind === 'li' || col <= lists.at(-1).col)) lists.pop();
    }
    gap = false;
    if (li) {
      item('li', col);
      say(li[2]);
      continue;
    }
    if (marked) {
      const [, mark, blanks, text] = marked;
      const n = /^\d/.test(mark) ? Number.parseInt(mark, 10) : mark === '-#' ? 1 : undefined;
      item(n === undefined ? 'bullet' : 'number', col, n);
      // \li on the marker's line opens a list in the item; another marker there is text
      if (/^[@\\](?:li|arg)\b/.test(text)) lines[i--] = ' '.repeat(col + mark.length + blanks.length) + text;
      else say(text);
      continue;
    }
    // a block of code, whose text may start on the line of its command
    if ((m = BLOCK.exec(t))?.index === 0) {
      endBrief();
      const after = t.slice(m[0].length);
      const [info, text] = m[1] === 'code' ? /^(?:\{\.?([\w+#.-]+)\})?(.*)$/.exec(after).slice(1) : ['text', after];
      const said = codeTo(endMark(m), text);
      if (m[1]) here().push(m[1] === 'code' ? { code: said, info } : { verbatim: said });
      else here().push({ code: said.map((l) => decodeRefs(l.replace(/<[^>]+>/g, ''))), info });
      continue;
    }
    // Markdown's fenced code, and its rules (also under a line of text, where a line of hyphens makes a heading)
    const fence = fenceAt(lines, i);
    if (fence?.end > 0) {
      endBrief();
      here().push({ code: lines.slice(i + 1, fence.end), info: fence.info });
      i = fence.end;
      continue;
    }
    if (RULE.test(t)) {
      endBrief();
      here().push({ rule: true });
      continue;
    }
    if ((m = HTML_HEADING.exec(line))) {
      endBrief();
      const title = decodeRefs(m[2].replace(/<[^>]+>/g, '')).trim();
      if (title) here().push({ title });
      say(m[3]);
      continue;
    }
    if ((m = /^[@\\](htmlonly|latexonly|manonly|rtfonly|xmlonly|docbookonly)\b/.exec(t))) {
      const endRe = new RegExp(`[@\\\\]end${m[1]}\\b`);
      while (i < lines.length && !endRe.test(lines[i])) i++;
      const rest = (lines[i] ?? '').replace(new RegExp(`^[\\s\\S]*?[@\\\\]end${m[1]}\\b`), '').trim();
      say(rest);
      continue;
    }
    if (DROPPED.test(t)) continue;
    // a display formula on a line of its own, and an HTML list, table or quote
    if (/^(?:\uE002\d+\uE003|<(?:blockquote|dl|ol|table|ul)\b)/i.test(t)) endBrief();
    if ((m = /^[@\\](brief|short)\b\s*(.*)$/.exec(t))) { take(d.brief); say(m[2]); continue; }
    if ((m = /^[@\\]details?\b\s*(.*)$/.exec(t))) { take(d.details); cur.push(''); say(m[1]); continue; } // a new paragraph
    // a \param whose name is on the line below
    if (/^[@\\]param\s*(?:\[[^\]]*\])?$/.test(t) && lines[i + 1]?.trim()) {
      lines[i + 1] = `${t} ${lines[i + 1].trim()}`;
      continue;
    }
    if ((m = /^[@\\]param(?:\s*\[([^\]]*)\]\s*|\s+)([A-Za-z_]\w*(?:\s*,\s*[A-Za-z_]\w*)*)\s*(.*)$/.exec(t))) {
      const p = { names: m[2].split(',').map((x) => x.trim()), dir: m[1] ? m[1].replace(/\s+/g, '').toLowerCase() : null, body: [] };
      d.params.push(p);
      take(p.body);
      say(m[3]);
      continue;
    }
    if ((m = /^[@\\](tparam|exception|throws?)\s+(\S+)\s*(.*)$/.exec(t))) {
      const p = { name: m[2], body: [] };
      (m[1] === 'tparam' ? d.tparams : d.exceptions).push(p);
      take(p.body);
      say(m[3]);
      continue;
    }
    if ((m = /^[@\\](returns?|result)\b\s*(.*)$/.exec(t))) { take(d.returns); say(m[2]); continue; }
    if ((m = /^[@\\]retval\s+(\S+)\s*(.*)$/.exec(t))) {
      const p = { name: m[1], body: [] };
      d.retvals.push(p);
      take(p.body);
      say(m[2]);
      continue;
    }
    if ((m = /^[@\\](note|remarks?|attention|warning|bug|todo|deprecated)\b\s*(.*)$/.exec(t))) {
      const n = { kind: m[1], body: [] };
      if (m[1] === 'deprecated') d.deprecated = true;
      d.notes.push(n);
      take(n.body);
      say(m[2]);
      continue;
    }
    if ((m = /^[@\\](pre|post|invariant)\b\s*(.*)$/.exec(t))) {
      take(d.details);
      cur.push('', { label: `**${{ pre: 'Precondition', post: 'Postcondition', invariant: 'Invariant' }[m[1]]}:**` });
      say(m[2]);
      continue;
    }
    if ((m = /^[@\\](see|sa)\b\s*(.*)$/.exec(t))) { d.see.push(...section(m[2], names)); take(d.details); continue; }
    if ((m = /^[@\\](authors?|date|version|copyright|since)\b\s*(.*)$/.exec(t))) {
      const k = m[1].replace(/s$/, '');
      d.meta[k] = [d.meta[k], ...section(m[2]).map(decodeRefs)].filter(Boolean).join('; ');
      if (cur !== d.details) take(d.details);
      continue;
    }
    if ((m = /^[@\\]ingroup\s+(\w+)/.exec(t))) { d.group = m[1]; continue; }
    if ((m = /^[@\\]par(?:\s+(.*?))?\s*$/.exec(t))) {
      take(d.details);
      cur.push('');
      if (m[1]) cur.push({ title: decodeRefs(m[1]).replace(/:$/, '') });
      continue;
    }
    if ((m = /^[@\\](section|subsection|subsubsection|paragraph)\s+\S+\s*(.*)$/.exec(t))) {
      take(d.details);
      cur.push('');
      if (m[2]) cur.push({ title: decodeRefs(m[2]) });
      continue;
    }
    if ((m = /^[@\\]image\s+html\s+(\S+)(?:\s+"([^"]*)")?/.exec(t))) { here().push({ figure: m[2] || m[1] }); continue; }
    if ((m = /^[@\\](copydoc|copybrief|copydetails)\s+([A-Za-z_]\w*)/.exec(t))) { here().push({ copy: m[2] }); continue; }
    if (/^[@\\](file|defgroup|addtogroup|fn|class|struct|internal|endinternal|name|cond|endcond)\b/.test(t)) continue;
    say(line);
  }
  const resolve = opts.resolve;
  const ctx = { math: opts.math, languages: opts.languages };
  const render = (items) => renderDoxyItems(items, resolve, ctx);
  let brief = render(d.brief);
  let details = render(d.details);
  // an HTML list, table or quote on a line of the brief ends it too
  const block = brief.search(/\n\n<(?:blockquote|dl|ol|table|ul)\b/);
  if (block >= 0) {
    details = `${brief.slice(block + 2)}\n\n${details}`.trimEnd();
    brief = brief.slice(0, block);
  }
  // BLAS's bare `\brief \b DGEMM` names the routine; its first Purpose sentence says what it does
  const briefText = plainText(brief);
  if (opts.name && briefText.toLowerCase() === opts.name.toLowerCase()) brief = '';
  // a summary made from Purpose is only the summary: the body already holds that sentence
  const summary = brief || firstSentence(details);
  const params = {}, paramIntents = {}, paramTypes = {};
  for (const p of d.params) {
    const r = renderDoxyItems(p.body, resolve, { ...ctx, param: true });
    for (const n of p.names) {
      const k = n.toLowerCase();
      params[k] = r.text ?? r;
      if (p.dir) paramIntents[k] = p.dir === 'in,out' || p.dir === 'inout' ? 'inout' : p.dir;
      if (r.type) paramTypes[k] = r.type;
    }
  }
  const listed = (items, title) => {
    const list = items.map((p) => [{ label: `${inlineCode(p.name)}:`, alone: inlineCode(p.name) }, ...p.body]);
    return items.length ? `${title ? `**${title}:**\n\n` : ''}${render([{ list }])}` : '';
  };
  const notes = d.notes.map((n) => {
    const [type, title] = ENV[n.kind === 'remark' ? 'remark' : n.kind] ?? ENV.note;
    return `<Callout type="${type}" title="${title}">\n\n${render(n.body)}\n\n</Callout>`;
  });
  const see = d.see.length ? `**See also:** ${d.see.map((s) => linkify(s, resolve)).join(', ')}` : '';
  const paragraphs = (list) => list.filter((x) => x && x.trim()).join('\n\n');
  const named = [listed(d.tparams, 'Type parameters'), listed(d.exceptions, 'Exceptions')];
  const said = paragraphs([brief, details, ...named, ...notes, see]);
  const body = [said, metaLine(d.meta)].filter(Boolean).join('\n\n');
  const returns = d.returns.length || d.retvals.length ? paragraphs([render(d.returns), listed(d.retvals)]) : undefined;
  return { style, summary: summary || firstParagraph(said), body, params, paramIntents, paramTypes, returns, meta: d.meta, group: d.group, deprecated: d.deprecated || undefined };
}

/** Author, date and version, as one quiet line. */
function metaLine(meta) {
  const items = [['author', 'Author'], ['date', 'Date'], ['version', 'Version'], ['since', 'Since'], ['copyright', 'Copyright'], ['license', 'Licence']]
    .filter(([k]) => meta[k]).map(([k, label]) => `${label}: ${escapeText(meta[k])}`);
  return items.length ? `<small>${items.join(' · ')}</small>` : '';
}

// the full stops that end no sentence: of an abbreviation or a Fortran operator; of No. and p. before a number (No. 4,
// but not "yes or no. 4 values"); and, unless a capital letter follows that starts a word (Eq. A.1), of .true., an
// operator that a module defines (.cross.), etc., Eq. and its kin, and an ellipsis
const ABBREVIATION = /(?:^|[^\w.])(?:i\.e|e\.g|cf|vs|viz|al|approx|resp|Dr|Prof|Mrs?)\.$/i;
const OPERATOR = /\.(?:and|or|not|eqv|neqv|eq|ne|lt|le|gt|ge)\.$/i;
const COUNTED = /(?:^|[^\w.])(?:(?<!\bor\s+)nos?|pp?)\.$/i;
const GOES_ON = /(?:\.\.|(?:^|[^\w.])(?:\.[a-z]+|etc|eqn?s?|figs?|refs?|sec(?:s|t)?|chap|vol))\.$/i;

function firstSentence(md) {
  const p = firstParagraph(md);
  const all = plainText(p);
  for (const m of p.matchAll(/[.!?](?=\s|$)/g)) {
    const said = p.slice(0, m.index + 1);
    const next = p.slice(m.index + 1).trimStart();
    const goesOn = ABBREVIATION.test(said) || OPERATOR.test(said) || (COUNTED.test(said) && /^\d/.test(next))
      || (GOES_ON.test(said) && !/^\p{Lu}(?![.\d])/u.test(next));
    // one that ends within a link, code or emphasis leaves a mark without its partner in the text
    if (!goesOn && all.startsWith(plainText(said))) return said.trim();
  }
  return p.trim();
}

// the links of Doxygen's text: an <a> with its address, and Markdown's [text](https://…), whose parentheses pair
const ANCHOR = /<a\s[^>]*?\bhref\s*=\s*(?:"(?<href>[^"]*)"|'(?<href1>[^']*)')[^>]*>(?<atext>.*?)<\/a\s*>/.source;
const MD_LINK = /(?<![!\]\w\\])\[(?<mdtext>[^[\]]+)\]\(<?(?<mdhref>(?:https?|ftp):\/\/(?:[^\s()<>]|\([^\s()<>]*\))+)>?\)/.source;
const LINKS = new RegExp(`${ANCHOR}|${MD_LINK}`, 'gi');

/**
 * The words of a \see: names, each with its `url` when it resolves, links, each with its `label`, and `text` as it is,
 * a URL or a formula.
 */
function seeAlso(s, resolve) {
  const links = [];
  const words = s.replace(LINKS, (...m) => {
    const { href, href1, atext, mdtext, mdhref } = m.at(-1);
    const label = (atext ?? mdtext).replace(/<[^>]+>/g, '');
    links.push({ label: decodeRefs(label).trim(), url: decodeRefs(href ?? href1 ?? mdhref).trim() });
    return ` \uE050${links.length - 1}\uE051 `;
  }).replace(/[@\\]ref\s+([^\s,]+)(?:\s+"[^"]*")?|[@\\][cp]\s+/g, '$1').split(/[\s,]+/);
  return words.filter((w) => /[^.;]/.test(w)).map((w) => {
    const link = /^\uE050(\d+)\uE051$/.exec(w);
    if (link) return links[Number(link[1])];
    if (/^(https?|ftp):\/\/|[\uE000\uE002]/i.test(w)) return { text: w };
    // the full stop of the last name is no part of it
    const name = w.replace(/[.;]$/, '').replace(/\(\)$/, '');
    const url = /^[A-Za-z_]\w*$/.test(name) ? urlOf(resolve?.(name)) : null;
    return url ? { name, url } : { name: w.replace(/^([A-Za-z_]\w*(?:\(\))?)[.;]$/, '$1') };
  });
}

/** The words of a \see as Markdown: names that resolve become links, URLs links of their own. */
const linkify = (s, resolve) => seeAlso(s, resolve).map((x) => {
  if (x.text) return escapeText(x.text);
  if (x.name) return x.url ? `[${inlineCode(x.name)}](${x.url})` : inlineCode(x.name);
  if (/^\s*javascript:|^$/i.test(x.url)) return escapeText(x.label);
  return mdLink(escapeText(x.label || x.url, { links: false }), x.url);
}).join(', ');

function codeBlock(lines, info) {
  let f = info.includes('`') ? '~~~' : '```'; // the words after a fence of backticks hold none
  while (lines.some((l) => l.includes(f))) f += f[0];
  return `${f}${info}\n${lines.join('\n')}\n${f}`;
}

/**
 * Renders Doxygen content: text lines (paragraphs), verbatim and code blocks, lists, labels, display maths and \par
 * titles. With `param`, a leading "X is INTEGER" line of a LAPACK argument doc is taken out as its type.
 */
function renderDoxyItems(items, resolve, ctx = {}) {
  let type;
  let first = true;
  const tags = []; // the HTML tags of the text, which pair over the whole of it (resolveTags)
  // the content as parts: paragraphs, `{ text, label }`, their lines run together; blocks, `{ md, code }`; and lists,
  // `{ items, start }`, whose items are parts in turn
  const partsOf = (content) => {
    const parts = [];
    let para = [];
    let label = null; // \pre and its kin: before the text, or on a line of its own before a block
    const flush = () => {
      const text = doxyInline(para.join(' ').replace(/\s+/g, ' '), resolve, tags).trim();
      if (text) {
        parts.push({ text, label: label?.label });
        label = null;
      }
      para = [];
    };
    const block = (md, code = false) => {
      if (label) parts.push({ text: '', label: label.label });
      label = null;
      if (md) parts.push(typeof md === 'string' ? { md, code } : md);
    };
    for (const it of content) {
      if (typeof it === 'string') {
        if (it.trim()) para.push(it);
        else flush();
        continue;
      }
      flush();
      if (it.label) {
        label = it;
        continue;
      }
      if (it.title) block(`**${escapeText(it.title)}**`);
      else if (it.rule) block('***');
      else if (it.list) {
        const list = it.list.map(partsOf).filter((x) => x.length);
        if (list.length) block({ items: list, start: it.start });
      } else if (it.figure) block(`*${escapeText(decodeRefs(it.figure))}*`);
      else if (it.copy) {
        const url = urlOf(resolve?.(it.copy));
        block(`See ${url ? `[${inlineCode(it.copy)}](${url})` : inlineCode(it.copy)}.`);
      } else if (it.code) block(codeBlock(dedent(it.code), fenceInfo(it.info ?? '', ctx, codeLang('f90', ctx))), true);
      else if (it.verbatim) {
        let v = dedent(it.verbatim);
        while (v.length && !v[0].trim()) v.shift();
        while (v.length && !v[v.length - 1].trim()) v.pop();
        if (ctx.param && first && v.length && /^\s*[A-Za-z_]\w*\s+is\s+\S/.test(v[0])) {
          // LAPACK's "X is DOUBLE PRECISION array, dimension (N-1)": kept as its own line, since the dimension it
          // documents is often more than the code's (*); a line that does not finish its sentence continues below
          let line = v[0].trim();
          let k = 1;
          const open = (s) => (s.match(/\(/g) ?? []).length > (s.match(/\)/g) ?? []).length;
          while (k < v.length && v[k].trim() && (open(line) || /(,|\bis|\bdimension|\bof|\bor|\band|\bwith)\s*$/i.test(line))) line += ` ${v[k++].trim()}`;
          type = line.replace(/^[A-Za-z_]\w*\s+is\s+/, '').replace(/\.\s*$/, '');
          // a bare scalar type ("N is INTEGER") says nothing the argument's row does not
          if (!/^(INTEGER|LOGICAL|REAL|DOUBLE PRECISION|DOUBLE COMPLEX|COMPLEX|CHARACTER)(\s*\*\s*(\d+|\(\*\)))?$/i.test(type)) {
            block(`*${escapeText(line.replace(/\.?\s*$/, '.'))}*`);
          }
          v = dedent(v.slice(k));
        }
        block(renderVerbatim(v), true);
      }
      first = false;
    }
    flush();
    if (label?.alone) parts.push({ text: '', label: label.alone });
    return parts;
  };
  // the lines of the page, each with its kind and the list item it stands in
  const lines = [];
  const kinds = [];
  const boxes = [];
  let marker = ''; // what the next line starts with: the markers of the list items that open on it
  let close = true; // whether the next part follows the line above with no blank line between
  const put = (text, box, kind) => {
    const add = (line, k) => { lines.push(line); kinds.push(k); boxes.push(box); };
    if (!close) add('', 'blank');
    close = false;
    for (const l of text.split('\n')) {
      add(marker ? marker + l : l && ' '.repeat(box?.column ?? 0) + l, marker && kind === 'text' ? 'list' : kind);
      marker = '';
    }
  };
  // a list is tight when its items hold a paragraph each, and tight lists below it; one that starts at another number
  // than 1 needs a blank line above it
  const isTight = (list) => list.items.every((parts) => parts.slice(parts[0].text === undefined ? 0 : 1)
    .every((p) => p.items && (p.start ?? 1) === 1 && isTight(p)));
  const write = (parts, box, tight) => parts.forEach((p, n) => {
    if (n > 0) close = tight;
    if (p.items) {
      const inTight = isTight(p);
      p.items.forEach((item, k) => {
        if (k > 0) close = inTight;
        const mark = p.start === undefined ? '- ' : `${p.start + k}. `;
        marker = (marker || ' '.repeat(box?.column ?? 0)) + mark;
        write(item, { column: (box?.column ?? 0) + mark.length }, inTight);
      });
    } else if (p.md) put(p.md, box, p.code ? 'fence' : 'text');
    else {
      const { text } = p;
      const tag = /^\uE030(\d+)\uE031/.exec(text);
      if (p.label && tag && BLOCK_START.test(tags[Number(tag[1])].jsx)) {
        put(p.label, box, 'text');
        put(text, box, 'text');
        return;
      }
      const all = [p.label, text].filter(Boolean).join(' ');
      // in a list item, a display formula stands on a line of its own, as far in as the item's text
      const pieces = box ? all.split(/ *(\uE002\d+\uE003) */).filter(Boolean) : [all];
      pieces.forEach((piece, k) => {
        if (k > 0) close = true;
        put(k > 0 ? textStart(piece) : piece, box, 'text');
      });
    }
  });
  write(partsOf(items), undefined, false);
  const text = tidy(resolveTags(lines, kinds, tags, boxes)).join('\n');
  return ctx.param ? { text, type } : text;
}

/**
 * LAPACK's \verbatim prose: paragraphs whose lines all start at the margin read as text; a paragraph with indented
 * lines or `= 0:` style lists keeps its layout as a text block.
 */
function renderVerbatim(lines) {
  const paras = [];
  let cur = [];
  for (const l of lines) {
    if (!l.trim()) {
      if (cur.length) paras.push(cur);
      cur = [];
    } else cur.push(l);
  }
  if (cur.length) paras.push(cur);
  return paras.map((p) => {
    // option and case lists (= 'N': …, < 0: …, If …) keep their line breaks
    const listed = p.filter((l) => /^\s*([=<>]|If\b|'[^']*'\s*[:=])/.test(l)).length >= 2;
    const laidOut = listed || p.some((l, i) => (i > 0 && /^\s/.test(l)) || /^\s*[=<>]\s*-?\d/.test(l) || /^\s{2,}/.test(l));
    if (laidOut) return codeBlock(dedent(p), 'text');
    return escapeText(p.map((l) => l.trim()).join(' ').replace(/\s+/g, ' '));
  }).join('\n\n');
}

const PUNCT = /[\p{P}\p{S}]/u;
const SPACE_OR_PUNCT = /[\s\p{P}\p{S}]/u;
// what emphasis holds: no star but in code, whose backtick is told from that of `a quotation' and from a lone one
const HELD = /(?:[^*`]|`[^\s`'][^`']*'(?!\w)|(?<!`)`+(?!`|[^\s`'][^`']*'(?!\w))[^`]+`+|`(?![^`]*`))*?/.source;
const INLINE_RE = new RegExp([
  ANCHOR,
  MD_LINK,
  /[@\\](?<cmd>b|c|p|e|a|em)\s+(?=\S)/.source,
  /<(?:b|B|strong|STRONG)>(?<bold>.*?)<\/(?:b|B|strong|STRONG)>/.source,
  /<(?:i|I|em|EM)>(?<em>.*?)<\/(?:i|I|em|EM)>/.source,
  /<(?:tt|TT|code|CODE)>(?<tt>.*?)<\/(?:tt|TT|code|CODE)>/.source,
  /[@\\]ref\s+(?<ref>[A-Za-z_]\w*)(?:\s+"(?<title>[^"]*)")?/.source,
  /(?<escaped>\\(?:[\\@&$#<>%".|=]|::|-{2,3}(?!-))|@@)/.source,
  /[@\\]cite\s+(?<cite>\S+)/.source,
  /(?<!`)(?<ticks>`+)(?!`)(?<code>[\s\S]*?[^`])\k<ticks>(?!`)/.source,
  /(?<!`)`(?<quote>[^\s`'](?:[^`']*[^\s`'])?)'(?![\w`'])/.source,
  `(?<![\\w*\\\\])\\*\\*(?<mdbold>(?=[^\\s*])${HELD}(?<=\\S))\\*\\*(?![\\w*])`,
  `(?<![\\w*\\\\])\\*(?<mdem>(?=[^\\s*])${HELD}(?<=\\S))\\*(?![\\w*])`,
  /[@\\](?<only>htmlonly|latexonly|manonly|rtfonly|xmlonly|docbookonly)\b[\s\S]*?[@\\]end\k<only>\b/.source,
  /[@\\](?<drop>callgraph|callergraph|hidecallgraph|hidecallergraph|showinitializer|hideinitializer)\b|[@\\]anchor\s+\S+/.source,
  /(?<tag><\/?[a-zA-Z][a-zA-Z0-9]*(?:\s(?:[^<>"']|"[^"]*"|'[^']*')*)?\/?>)/.source,
  /(?<br>[@\\]n\b)/.source,
].join('|'), 'g');

const QUOTED = /^`([^\s`'](?:[^`']*[^\s`'])?)'(?![\w`'])/;

// the word that a \b, \c or \e takes, which starts at s[at]: it ends before an HTML tag or a formula, and punctuation
// at its end is not part of it (the full stop of a Fortran .true. or .and. is, and the semicolon of a character
// reference)
function wordOf(s, at) {
  let word = /^[^\s\uE000\uE002]*/.exec(s.slice(at))[0];
  for (const { index } of word.matchAll(/</g)) {
    if (htmlTag(s.slice(at + index))) {
      word = word.slice(0, index);
      break;
    }
  }
  const operator = /^\.[A-Za-z]+\.(?=[.,:;!?)]*$)/.exec(word);
  if (operator) return operator[0];
  word = word.replace(/(?:(?<!&#?\w+);|[.,:!?])+$/, '');
  const count = (c) => word.split(c).length;
  while (word.endsWith(')') && count('(') < count(')')) word = word.slice(0, -1);
  return word;
}

// whether a text holds a tag of a block element, or a display formula
const holdsBlock = (s) => s.includes('\uE002') || [...s.matchAll(/</g)].some((m) => htmlTag(s.slice(m.index))?.block);

// whether an element starts in a text and ends after it, or the other way round
function splitsTag(s) {
  const open = [];
  for (const { index } of s.matchAll(/</g)) {
    const tag = htmlTag(s.slice(index));
    if (!tag || tag.void || tag.self) continue;
    if (!tag.close) open.push(tag.name);
    else if (open.pop() !== tag.name) return true;
  }
  return open.length > 0;
}

// **text** where CommonMark can open and close it there, else <strong>text</strong> (and * or <em> for emphasis)
function emphasis(mark, tag, inner, before, after) {
  if (!inner) return '';
  const ok = (!PUNCT.test(inner[0]) || !before || SPACE_OR_PUNCT.test(before)) && (!PUNCT.test(inner[inner.length - 1]) || !after || SPACE_OR_PUNCT.test(after));
  return ok ? `${mark}${inner}${mark}` : `<${tag}>${inner}</${tag}>`;
}

/**
 * Inline Doxygen: \b, \c, \p, \e, \a, \em, <b>, <i>, <tt>, <code>, <a href>, \ref, \cite, `code`, the phrasing HTML
 * tags (as JSX, when they pair), character references and escapes such as \%; the rest is plain text. Maths was lifted
 * out before. With `shared`, the text's tags join that list, and their marks stay in it for resolveTags.
 */
function doxyInline(s, resolve, shared) {
  const text = (t) => escapeText(decodeRefs(t));
  const tags = shared ?? [];
  const re = new RegExp(INLINE_RE.source, 'g');
  let out = '', last = 0, m;
  // code right after code, <tt>a</tt><tt>b</tt>, is an element: two code spans side by side are one with backticks in it
  let coded = -1;
  const code = (t) => {
    out += coded === out.length ? `<code>${escapeText(t)}</code>` : inlineCode(t);
    coded = out.length;
  };
  while ((m = re.exec(s))) {
    out += text(s.slice(last, m.index));
    last = re.lastIndex;
    const g = m.groups;
    const before = s[m.index - 1];
    const after = s[re.lastIndex];
    if (g.href !== undefined || g.href1 !== undefined) {
      const href = (g.href ?? g.href1).trim();
      const label = escapeText(decodeRefs(g.atext.replace(/<[^>]+>/g, '').trim() || href), { links: false });
      out += !href || /^\s*javascript:/i.test(href) ? label : mdLink(label, decodeRefs(href));
    } else if (g.mdhref) {
      const label = g.mdtext.trim().replace(/`([^`]+)`|[^`]+|`/g, (words, code) => (code ? inlineCode(code)
        : escapeText(decodeRefs(words), { links: false })));
      out += mdLink(label, decodeRefs(g.mdhref));
    } else if (g.cmd) {
      const word = wordOf(s, last);
      last = re.lastIndex = last + word.length;
      if (word) {
        if (g.cmd === 'b') out += emphasis('**', 'strong', text(word), before, s[last]);
        else if (g.cmd === 'c' || g.cmd === 'p') code(decodeRefs(word));
        else out += emphasis('*', 'em', text(word), before, s[last]);
      }
    } else if (holdsBlock(g.bold ?? g.em ?? g.mdbold ?? g.mdem ?? '') || splitsTag(g.mdbold ?? g.mdem ?? '')) {
      // emphasis around a block element, which no paragraph holds, or around one tag of an element: its marks are read on
      // their own
      const mark = /^(?:<[^>]*>|\*+)/.exec(m[0])[0];
      const tag = htmlTag(mark);
      if (tag) tags.push(tag);
      out += tag ? `\uE030${tags.length - 1}\uE031` : text(mark);
      last = re.lastIndex = m.index + mark.length;
    } else if (g.bold !== undefined) out += emphasis('**', 'strong', doxyInline(g.bold.trim(), resolve), before, after);
    else if (g.em !== undefined) out += emphasis('*', 'em', doxyInline(g.em.trim(), resolve), before, after);
    else if (g.tt?.includes('\uE002')) out += doxyInline(g.tt, resolve, tags);
    else if (g.tt !== undefined) code(decodeRefs(g.tt));
    else if (g.mdbold !== undefined) out += emphasis('**', 'strong', doxyInline(g.mdbold, resolve), before, after);
    else if (g.mdem !== undefined) out += emphasis('*', 'em', doxyInline(g.mdem, resolve), before, after);
    else if (g.ref) {
      const url = urlOf(resolve?.(g.ref));
      const label = g.title ? escapeText(decodeRefs(g.title), { links: false }) : inlineCode(g.ref);
      out += url ? `[${label}](${url})` : label;
    } else if (g.escaped) out += g.escaped.slice(1).replace(/[^@%":]/g, '\\$&');
    else if (g.cite) out += `\\[${text(g.cite)}\\]`;
    else if (g.quote !== undefined
      || (g.ticks === '`' && /[\s([{>,/]$/.test(g.code) && /\S/.test(after ?? '') && QUOTED.test(m[0]))) {
      // `a' and `b': words between a backtick and a quotation mark are quoted, where the next backtick opens a word
      const [all, words] = QUOTED.exec(m[0]);
      out += `\u2018${text(words)}\u2019`;
      last = re.lastIndex = m.index + all.length;
    } else if (g.code !== undefined) code(g.code.trim() ? g.code.replace(/^ ([\s\S]*) $/, '$1') : g.code);
    else if (g.only || g.drop !== undefined || /^[@\\]anchor/.test(m[0])) {
      // Doxygen's own output only
    } else if (g.tag) {
      const tag = htmlTag(g.tag);
      if (tag) {
        tags.push(tag);
        out += `\uE030${tags.length - 1}\uE031`;
      } else out += text(g.tag);
    } else out += '<br />';
  }
  out += text(s.slice(last));
  return tags.length && !shared ? tidy(resolveTags([out], ['text'], tags)).join('\n') : out;
}
