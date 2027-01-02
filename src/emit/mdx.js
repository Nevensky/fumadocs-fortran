// MDX safety. Doc comments were written for FORD, Doxygen or LAPACK, not for MDX, where `{` starts an expression, `<`
// starts JSX, `import` and `export` at the start of a line are ES module statements, there is no indented code, and
// a site's build fails on a code block in a language its highlighter lacks. Everything that goes into a generated
// page passes through one of these functions.

import {
  DISPLAY_LINE, HEADING, HTML_HEADING, LIST_ITEM, NO_ITEM, NOTE_PLACE, PRE, RULE, TABLE_DELIM, UNDERLINE, codeSpans,
  codeEnd, columns, detab, fenceAt, fenceOf, joinSpans, lastPre, openBlocks, spanEnd, textColumns, textStart,
} from '../docs/markdown.js';
import { CODE_LANGS } from './code-langs.js';
import { ENTITIES } from './entities.js';
import { fortranLang } from './fences.js';

// ---------------------------------------------------------------- plain text

// An underscore between two ASCII letters or digits stays as written: Markdown never reads one inside a word as
// emphasis, and unescaped it keeps a name such as norm2_parallel one word for a site's search, whose records keep the
// page's Markdown.
const WORD = /[A-Za-z0-9]/;
const escapeChars = (s) => s.replace(/\\/g, '\\\\')
  .replace(/[`*_[\]{}|~$]/g, (c, i, t) => (c === '_' && WORD.test(t[i - 1] ?? '') && WORD.test(t[i + 1] ?? '') ? c : `\\${c}`))
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// a bare URL as GFM finds one: it ends at white space, <, >, " or `, or at a placeholder
const BARE_URL = /(?<![\w@/.-])(?:(?:https?|ftp):\/\/|www\.)[^\s<>"`\uE000-\uE0FF]+/gi;

// GFM: trailing punctuation, and a ) that does not pair, are not part of a URL
function trimUrl(u) {
  for (;;) {
    const c = u[u.length - 1];
    if ("?!.,:;*_~'".includes(c)) u = u.slice(0, -1);
    else if (c === ')' && u.split(')').length > u.split('(').length) u = u.slice(0, -1);
    else return u;
  }
}

/** A Markdown link whose destination is the URL as written: no escape of the text reaches the href. */
export function mdLink(label, url) {
  const dest = (/^www\./i.test(url) ? `http://${url}` : url)
    .replace(/[()\\ <>]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)
    .replace(/&/g, '&amp;');
  return `[${label}](${dest})`;
}

/**
 * Escapes plain text (Doxygen and LAPACK prose) so that Markdown and MDX show it literally; a bare URL becomes a
 * link (links: false keeps it text, for the label of a link).
 */
export function escapeText(s, { links = true } = {}) {
  let out = '';
  let last = 0;
  if (links) {
    for (const m of s.matchAll(BARE_URL)) {
      const url = trimUrl(m[0]);
      if (/^(?:(?:https?|ftp):\/\/|www\.)$/i.test(url)) continue;
      out += escapeChars(s.slice(last, m.index)) + mdLink(escapeChars(url), url);
      last = m.index + url.length;
    }
  }
  out += escapeChars(s.slice(last));
  // a line that would start a heading, a list or a setext underline (quotes and tables are escaped above)
  out = out.replace(/^(\s*)(#{1,6}(?=\s)|[-+](?=\s|$)|=+\s*$|-{3,}\s*$)/gm, (m, sp, lead) => `${sp}\\${lead}`);
  out = out.replace(/^(\s*)(\d+)([.)])(?=\s|$)/gm, (m, sp, d, p) => `${sp}${d}\\${p}`);
  return neutraliseESM(out);
}

/** Escapes a string for use inside inline code: backticks are the only problem, solved by a longer fence. */
export function inlineCode(s) {
  const text = String(s);
  let fence = '`';
  while (text.includes(fence)) fence += '`';
  const pad = text.startsWith('`') || text.endsWith('`') ? ' ' : '';
  return `${fence}${pad}${text}${pad}${fence}`;
}

/**
 * A JSX attribute: strings in quotes (or as a JS string when they hold a quote or a line break), numbers and true
 * in braces. A quoted JSX string decodes character references, so & is written &amp;: '&lt;' stays '&lt;'.
 */
export function attr(name, value) {
  if (value === undefined || value === null || value === false || value === '') return '';
  if (value === true) return ` ${name}`;
  if (typeof value === 'number') return ` ${name}={${value}}`;
  const s = String(value);
  return /["\n\r]/.test(s) ? ` ${name}={${JSON.stringify(s)}}` : ` ${name}="${s.replace(/&/g, '&amp;')}"`;
}

/** A YAML front-matter value: always a double-quoted scalar, which JSON's escaping satisfies. */
export function yamlString(s) {
  return JSON.stringify(String(s));
}

/** `import` or `export` at the start of a line would be read as an ES module statement. */
export function neutraliseESM(s) {
  return s.replace(/^([ \t]*)(import|export)\b/gm, (m, sp, w) => `${sp}&#${w.charCodeAt(0)};${w.slice(1)}`);
}

/** A line of text, whose start MDX might read as a module statement or, as in `~~~ Title ~~~`, as a fence. */
const textLine = (s) => neutraliseESM(s).replace(/^((?:\s*(?:[-*+]|\d{1,9}[.)])(?=\s))*\s*)(?=~{3})/, '$1\\');

// ---------------------------------------------------------------- code blocks

const PLAIN = new Set(['text', 'txt', 'plain', 'plaintext', 'ansi']);

/**
 * A code block's language as fumadocs' highlighters know it, for the first word of a fence's info string (FORD's
 * {.python} and .python included) or Doxygen's \code{.x}: the Fortran names become f90 or f77, and a language that
 * Shiki (fumadocs-core 16) or Highlights (17) lacks becomes text, since a site's build fails on it. ```math stays for
 * rehype-katex, unless math is 'code'. A name in `languages`, whose blocks a plugin of the site draws, comes before all
 * of these and stays, as it is written there.
 */
export function codeLang(name, { math = 'katex', languages = [] } = {}) {
  let l = String(name ?? '').trim();
  if (l.startsWith('{')) l = /[{\s]\.([cf]#(?=[\s.}]|$)|[^\s.#}]+)/i.exec(l.replace(/"[^"]*"|'[^']*'/g, ''))?.[1] ?? '';
  l = l.replace(/^\./, '').toLowerCase();
  if (!l) return '';
  const drawn = languages.find((x) => x.toLowerCase() === l);
  if (drawn) return drawn;
  const fortran = fortranLang(l);
  if (fortran) return fortran;
  if (l === 'math') return math === 'code' ? 'text' : 'math';
  return PLAIN.has(l) || CODE_LANGS.has(l) ? l : 'text';
}

/**
 * What follows a fence's marks, for MDX: the language as codeLang writes it, then the words, first those in its braces
 * but for classes and ids ({.python #id title="…"}). Where they name no language, `none` stands for it, or else `text`
 * before words, as MDX would take the first of them for one.
 */
export function fenceInfo(info, opts, none = '') {
  let [, name, rest] = /^\s*(\{(?:"[^"]*"|'[^']*'|[^}])*\}?|[^\s{]*)(.*)$/.exec(info);
  // title="…" and the lines to mark, {1,3}, are no language, and {python} is {.python}
  if (/^[\w-]+=|^\{\s*\d[\d,\s-]*\}/.test(name)) [name, rest] = ['', name + rest];
  else if (!codeLang(name)) name = name.replace(/^\{\s*(?=[\w+#-]+(?:[\s}]|$))/, '{.');
  const inside = !name.startsWith('{') ? '' : name.slice(1).replace(/\}$/, '')
    .replace(/"[^"]*"|'[^']*'|(?<=^|\s)[.#]\S*/g, (w) => (/^["']/.test(w) ? w : '')).trim();
  const words = [inside, rest].map((w) => (/^\S/.test(w) ? ` ${w}` : w)).join('');
  return `${codeLang(name, opts) || none || (words.trim() ? 'text' : '')}${words}`;
}

// ---------------------------------------------------------------- Markdown

// a line that starts a block of its own, which no paragraph carries on into; so does a block element of HTML
const INTERRUPTS = /^\s*(`{3,}|~{3,}|#{1,6}(\s|$)|>)/;
// a line of <p> tags, or a heading with no text
const SHOWS_NOTHING = /^\s*(?:(?:<\/?p(?:\s[^<>]*)?>\s*)+|#{1,6}[#\s]*)$/i;
const startsBlock = (line) => INTERRUPTS.test(line) || HTML_HEADING.test(line) || htmlTag(line.trimStart())?.block;
const goesOn = (line) => line?.trim() && !LIST_ITEM.test(line) && !startsBlock(line);
// a heading on the line of a list item's marker or in a quote: what stands before it, and its text
const INNER_HEADING = /^((?:[ \t]*(?:[-*+]|\d{1,9}[.)]|>)[ \t]+)+)#{1,6}([ \t]+\S.*)$/;
/**
 * Removes HTML comments from doc lines, as FORD and Doxygen do, leaving code alone. A comment that starts a line
 * leaves a blank line; one that starts mid-line leaves nothing; one at the start of a line that never closes hides
 * the rest of the doc, and one mid-line that never closes stays text.
 */
export function stripHtmlComments(lines) {
  if (!lines.some((l) => l.includes('<!--'))) return lines;
  const out = [];
  let fence = null;
  let block = null;
  let open = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!open) {
      if (fence) {
        out.push(line);
        if (fence.test(line)) fence = null;
        continue;
      }
      if (block) {
        out.push(line);
        if (new RegExp(`[@\\\\]end${block}\\b`).test(line)) block = null;
        continue;
      }
      const f = fenceAt(lines, i);
      if (f) {
        fence = f.close;
        out.push(line);
        continue;
      }
      const v = /^(?:\s*(?:[-*+]|-#|\d{1,9}[.)])(?=\s))*\s*[@\\](verbatim|code)\b/.exec(line);
      if (v) {
        if (!new RegExp(`[@\\\\]end${v[1]}\\b`).test(line)) block = v[1];
        out.push(line);
        continue;
      }
      if (!line.includes('<!--')) {
        out.push(line);
        continue;
      }
    }
    let s = '';
    let k = 0;
    const wasOpen = open;
    while (k < line.length) {
      if (open) {
        const e = line.indexOf('-->', k);
        if (e < 0) { k = line.length; break; }
        k = e + 3;
        open = false;
        continue;
      }
      if (line[k] === '`') {
        let end = spanEnd(line, k);
        if (end < 0) for (end = k; line[end] === '`';) end++;
        s += line.slice(k, end);
        k = end;
        continue;
      }
      if (line.startsWith('<!--', k)) {
        const startsLine = !s.trim();
        const closes = line.includes('-->', k + 4) || lines.slice(i + 1).some((l) => l.includes('-->'));
        if (!closes && !startsLine) { s += line[k++]; continue; }
        open = true;
        k += 4;
        continue;
      }
      s += line[k++];
    }
    if (wasOpen && open) continue;
    out.push(s.replace(/\s+$/, ''));
  }
  return out;
}

/** The text of an ATX heading, without the hashes that may close it: after a blank, or where none opens it either. */
export function headingText(s) {
  const text = s.trim();
  let e = text.length;
  while (e > 0 && text[e - 1] === '#') e--;
  return e < text.length && (e === 0 || /\s/.test(text[e - 1]) || !/^\s/.test(s)) ? text.slice(0, e).trim() : text;
}

// Python-Markdown's attributes at the end of a heading, such as {#id} or {: #id .class}, their braces escaped or not;
// {a, b} is text
const HEADING_ATTRS = /(?<=[ \t])\\?\{[ \t]*(?=[:#.])([^{}]*?)\\?\}$/;

/**
 * A heading's text and the id that its attributes give it, if any. The text is without these, and that of an ATX
 * heading without the hashes that may close it.
 */
export function headingParts(s, { atx = true } = {}) {
  const bare = atx ? headingText : (t) => t.trim();
  const text = bare(s);
  const attrs = HEADING_ATTRS.exec(text);
  if (!attrs) return { text };
  return { text: bare(` ${text.slice(0, attrs.index)}`), id: /(?:^:?|\s)#([\w.:-]+)(?!\S)/.exec(attrs[1])?.[1] };
}

/** A table's row with each `|` in its code as `\|`, which GFM keeps in the cell. */
const cellCode = (line) => codeSpans(line).reduceRight((l, [a, b]) => l.slice(0, a)
  + l.slice(a, b).replace(/\\?\|/g, '\\|') + l.slice(b), line);

/**
 * Makes Markdown (FORD's dialect) safe for MDX while keeping it Markdown:
 * - fenced code is kept, its language as Shiki and Highlights know it (```fortran becomes ```f90) or as `languages`
 *   lists it; indented code (4 columns past the list level, as Python-Markdown nests lists, after a blank line, a
 *   heading, a rule or a block of code, and outside the block elements of HTML) and <pre> blocks become fenced code;
 * - in text, `{`, `}` and `$` are escaped, `<` that does not open a known HTML tag becomes &lt;, HTML comments are
 *   dropped, `<https://…>` autolinks become links, headings become bold paragraphs, and `import` and `export` at the
 *   start of a line are neutralised;
 * - HTML tags become JSX that MDX can parse and React can render: a phrasing tag pairs within its paragraph, or is
 *   shown as text; a block element stands as a block, and so do the phrasing tags around it (end tags HTML lets an
 *   author leave out are added, as is a table's <tbody>); a stray end tag of a block element is dropped.
 * Maths must be lifted out first (extractMath in src/docs/math-spans.js): a `$` that reaches this function is a
 * dollar.
 * @param {string} md
 * @param {{ math?: 'katex'|'code', languages?: string[] }} [opts]
 */
export function safeMarkdown(md, opts = {}) {
  const lines = joinSpans(stripHtmlComments(md.replace(/\r/g, '').split('\n')));
  const html = openBlocks(lines);
  const preEnds = lastPre(lines);
  const out = [];
  const meta = []; // per output line: its kind, for the HTML pass
  const boxes = []; // per output line: the list item it stands in, if any
  const tags = [];
  const push = (line, kind) => {
    out.push(line);
    meta.push(kind);
    boxes.push(items[items.length - 1]);
  };
  let fence = null; // the closing pattern of the open code fence
  let marks = ''; // the run of backticks or tildes that opened it, which closes it when the doc does not
  let open = ''; // the indentation of the line that opened it, where that closer goes
  let item = 0; // the text column of the list item it opened in, which MDX ends it with; 0 outside lists
  let para = -1; // where the open paragraph starts in `out` (for setext headings), or -1
  let depth = 0; // the list level the text is in, 4 columns a level as in Python-Markdown (FORD); 0 outside lists
  // the list items open at a line, each with the column of its text and the item around it, as MDX reads them: a line
  // left of an item's text ends the item, unless it carries on the item's paragraph
  const items = [];
  const column = () => (items.length ? items[items.length - 1].column : 0);
  const openItems = (line) => textColumns(line).reduce((marker, at) => {
    items.push({ marker, column: at, within: items[items.length - 1] });
    return at;
  }, columns(line));
  let table = false;
  // code opens after `before`: the list items whose markers it holds are open, and code with a line left of the item's
  // text moves into the item; gives the indentation of the code's fence, and the code's lines (with the line that
  // closes it, last, if `below` has the lines after that)
  const openCode = (before, body, below) => {
    const marker = LIST_ITEM.test(before);
    if (marker) openItems(`${before}$`);
    const indent = marker ? ' '.repeat(column()) : before;
    const code = below ? body.slice(0, -1) : body;
    const left = (l) => l.trim() && columns(l) < column();
    if (!items.length || !code.some(left)) return { indent, body };
    // the marks that close it are those of an item below, where other marks after them have no partner: it has no closer
    if (below && code.some((l) => left(l) && LIST_ITEM.test(l)) && below.filter((l) => fenceOf(l)).length % 2) return { indent, body };
    return { indent, body: body.map((l) => (l.trim() ? ' '.repeat(columns(indent)) + detab(l) : l)) };
  };
  // a heading becomes a bold paragraph, in the list item that is open; one with no text only ends the paragraph
  const heading = (text) => {
    push('', 'blank');
    if (text) push(`${' '.repeat(column())}**${text}**`, 'heading');
    push('', 'blank');
    para = -1;
    table = false;
  };
  // closes the open fence as far in as it opened, before the blank lines that end it
  const closeFence = () => {
    let at = out.length;
    while (meta[at - 1] === 'fence' && !out[at - 1].trim()) at--;
    out.splice(at, 0, open + marks);
    meta.splice(at, 0, 'fence');
    boxes.splice(at, 0, undefined);
    fence = null;
  };
  // whether the next line starts a block, below a rule or a block of code, or does not, though a blank one is above it
  // in `out`: below a note
  let starts;
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i];
    const written = columns(line);
    if (fence) {
      // a line left of the text of the list item the fence opened in ends the item, and the fence with it; so does the
      // place of a note
      if (!(item && line.trim() && written < item) && !NOTE_PLACE.test(line)) {
        push(line, 'fence');
        if (fence.test(line)) fence = null;
        starts = true;
        continue;
      }
      // so the fence's own closer is moved into the item; another line is read after the fence, closed in the item
      starts = true;
      if (fence.test(line)) {
        push(open + line.trim(), 'fence');
        fence = null;
        continue;
      }
      closeFence();
    }
    const blank = starts ?? (out.length === 0 || out[out.length - 1].trim() === '');
    starts = undefined;
    const above = meta[meta.length - 1] ?? 'blank';
    // code right below the text of a list item is in the item, as is the text right below that code: where it stands
    // right of the item's marker but left of its text, it moves there
    const home = /^(text|list|math|fence)$/.test(above) ? items.findLast((e) => e.marker < written) : undefined;
    if (home && written < home.column && line.trim() && !LIST_ITEM.test(line)) {
      let end = codeEnd(lines, i);
      if (end < 0 && above === 'fence') end = i;
      // the lines of a paragraph, or of a fence that nothing closes
      if (end === i) while (goesOn(lines[end + 1])) end++;
      // code with a line left of its fence moves in openCode, and a paragraph's lines need not stand where it starts
      if (lines.slice(i + 1, end + 1).some((l) => l.trim() && columns(l) < written)) end = i;
      for (let k = i; k <= end; k++) if (lines[k].trim()) lines[k] = ' '.repeat(home.column - written) + detab(lines[k]);
      line = lines[i];
    }
    const ind = columns(line);
    // indented code: 4 columns past the list level, after a blank line, but not in an HTML block
    const coded = blank && line.trim() !== '' && ind >= 4 * depth + 4 && !html.holds(i);
    // whether the line goes on with the paragraph above it though it looks like a list item: not left of the item that
    // the paragraph stands in
    const noItem = NO_ITEM.test(line) && ind >= column();
    // a list item sets the level; a line after a blank line that is indented less leaves it
    if (line.trim() && !coded) {
      const listed = LIST_ITEM.test(line) && !RULE.test(line) && !(para >= 0 && noItem);
      if (listed && ind < 4 * depth + 4) depth = Math.floor(ind / 4) + 1;
      else if (blank) depth = Math.min(depth, Math[above === 'fence' && items.length ? 'ceil' : 'floor'](written / 4));
    }
    // the list items the line is left of end with it, unless it carries on their paragraph or shows nothing
    const note = NOTE_PLACE.exec(line);
    const lazy = !note && /^(text|list|math)$/.test(above) && goesOn(line);
    const shows = line.trim() && !SHOWS_NOTHING.test(line) && !html.stray(i);
    if (shows && !lazy) while (items.length && ind < column()) items.pop();
    // the place of a FORD note, whose callout stands in the list item that is open, and never in code
    if (note) {
      // a list item whose marker stands alone would end at a blank line
      if (above !== 'list' || !/^\s*(?:[-*+]|\d{1,9}[.)])\s*$/.test(out.at(-1))) push('', 'blank');
      push(' '.repeat(column()) + note[1], 'fence');
      push('', 'blank');
      starts = false;
      para = -1;
      table = false;
      continue;
    }
    // a fence, at any indentation, or on the line of a list item's marker
    const f = coded && LIST_ITEM.test(line) ? null : fenceAt(lines, i);
    if (f) {
      const code = openCode(f.before, lines.slice(i + 1, f.end + 1), lines.slice(f.end + 1));
      code.body.forEach((l, k) => { lines[i + 1 + k] = l; });
      open = code.indent;
      fence = f.close;
      marks = f.marks;
      item = column();
      push(`${f.before}${f.marks}${fenceInfo(f.info, opts)}`, 'fence');
      para = -1;
      table = false;
      continue;
    }
    // a <pre> block is code
    const pre = i <= preEnds ? PRE.exec(line) : null;
    if (pre && !(coded && LIST_ITEM.test(line))) {
      const body = [pre[2]];
      while (!/<\/pre\s*>/i.test(body[body.length - 1])) body.push(lines[++i]);
      const last = body.length - 1;
      body[last] = body[last].replace(/<\/pre\s*>.*$/i, '');
      if (!body[0].trim()) body.shift();
      if (body.length && !body[body.length - 1].trim()) body.pop();
      const text = body.map((l) => l.replace(/<[^>]+>/g, '').replace(/&(lt|gt|amp|quot|#39);/g, (m, e) => ({ lt: '<', gt: '>', amp: '&', quot: '"', '#39': "'" })[e]));
      let marks = '```';
      while (text.some((l) => l.includes(marks))) marks += '`';
      const code = openCode(pre[1], text);
      push(`${pre[1]}${marks}text`, 'fence');
      for (const l of code.body) push(l, 'fence');
      push(`${code.indent}${marks}`, 'fence');
      starts = true;
      para = -1;
      table = false;
      continue;
    }
    // a setext underline (=== or ---): a line that is a paragraph alone is the heading; below more lines, as FORD reads
    // them, three hyphens are a rule and the rest is text
    if (para >= 0 && UNDERLINE.test(line)) {
      if (para === out.length - 1) {
        const { text } = headingParts(out.pop(), { atx: false });
        meta.pop();
        boxes.pop();
        heading(text);
        continue;
      }
      if (!RULE.test(line)) {
        push(line.replace(/\S.*/, textStart), 'text');
        continue;
      }
      push('', 'blank');
    }
    // indented code becomes a fenced block, inside its list item; a line of display maths alone is maths, not code
    if (coded && !DISPLAY_LINE.test(line)) {
      const cut = 4 * depth + 4;
      const pad = ' '.repeat(4 * depth);
      const code = (l) => l !== undefined && l.trim() !== '' && columns(l) >= cut && !DISPLAY_LINE.test(l)
        && !NOTE_PLACE.test(l);
      const block = [];
      while (i < lines.length && (code(lines[i]) || (!lines[i].trim() && code(lines[i + 1])))) {
        block.push(lines[i].trim() ? pad + detab(lines[i]).slice(cut) : '');
        i++;
      }
      i--;
      let marks = '```';
      while (block.some((l) => l.includes(marks))) marks += '`';
      // the block stands at its list level: an item whose text is further in ends above it
      while (items.length && column() > pad.length) items.pop();
      push(`${pad}${marks}text`, 'fence');
      for (const l of block) push(l, 'fence');
      push(`${pad}${marks}`, 'fence');
      para = -1;
      table = false;
      continue;
    }
    // an ATX heading (at any indentation, as MDX reads it), and an HTML heading alone on its line
    const atx = HEADING.exec(line);
    const tagged = HTML_HEADING.exec(line);
    if (atx || (tagged && !tagged[3].trim())) {
      heading(inline(atx ? headingParts(atx[2]).text : tagged[2].trim(), tags));
      continue;
    }
    const inner = INNER_HEADING.exec(line);
    if (inner) line = `${inner[1]}**${headingParts(inner[2]).text}**`;
    html.read(i);
    // a formula or a text line below one that stands left of the text of their list item moves into it
    const moved = items.length && ind < column() && line.trim()
      && (above === 'math' || (above !== 'blank' && DISPLAY_LINE.test(line)));
    const next = lines[i + 1] ?? '';
    if (!line.trim() || LIST_ITEM.test(line)) table = false;
    if (!table && line.includes('|') && next.includes('|') && TABLE_DELIM.test(next)) table = true;
    if (table) line = cellCode(line);
    const text = (moved ? ' '.repeat(column()) : '') + textLine(inline(moved ? line.trimStart() : line, tags));
    const listed = LIST_ITEM.test(line) && !(/^(text|list)$/.test(above) && noItem);
    const kind = !text.trim() ? 'blank' : DISPLAY_LINE.test(text) ? 'math' : table ? 'table' : RULE.test(line) ? 'flow'
      : listed ? 'list' : /^\s*>/.test(line) ? 'quote' : TAGS_ONLY.test(text) ? 'flow' : 'text';
    if (kind === 'list') openItems(line);
    push(text, kind);
    if (RULE.test(line)) starts = true;
    // paragraph lines, which a setext underline could turn into a heading; a line of nothing but tags is a block
    if (kind !== 'text') para = -1;
    else if (para < 0) para = out.length - 1;
  }
  // as long as the fence that opened it (a shorter run would leave it open, to the end of the page), and as far in: a
  // closer left of a list item's text would end the item and open a fence of its own
  if (fence) push(open + marks, 'fence');
  return tidy(resolveTags(out, meta, tags, boxes)).join('\n');
}

// ---------------------------------------------------------------- HTML

const VOID = new Set(['br', 'hr', 'img', 'wbr', 'col']);
const PHRASING = new Set([
  'a', 'abbr', 'b', 'br', 'cite', 'code', 'del', 'dfn', 'em', 'i', 'img', 'ins', 'kbd', 'mark', 'q', 's', 'samp',
  'small', 'span', 'strike', 'strong', 'sub', 'sup', 'tt', 'u', 'var', 'wbr',
]);
const BLOCK = new Set([
  'blockquote', 'caption', 'center', 'col', 'colgroup', 'dd', 'div', 'dl', 'dt', 'hr', 'li', 'ol', 'p', 'table', 'tbody',
  'td', 'tfoot', 'th', 'thead', 'tr', 'ul',
]);
const RENAMED = { tt: 'code', strike: 's', center: 'div' };
// elements whose end tag HTML lets an author leave out: they close at their parent's end, and when one of the tags
// listed opens (a sibling, or a sibling of an ancestor), as HTML's parser closes them
const OPTIONAL_END = new Set(['li', 'dt', 'dd', 'tr', 'td', 'th', 'thead', 'tbody', 'tfoot', 'caption', 'colgroup']);
const SECTIONS = ['thead', 'tbody', 'tfoot'];
const TABLE_PARTS = new Set(['caption', 'col', 'colgroup', 'tbody', 'td', 'tfoot', 'th', 'thead', 'tr']);
const CLOSED_BY = {
  li: ['li'], dt: ['dt', 'dd'], dd: ['dt', 'dd'], tr: ['tr', ...SECTIONS], td: ['td', 'th', 'tr', ...SECTIONS],
  th: ['td', 'th', 'tr', ...SECTIONS], thead: SECTIONS, tbody: SECTIONS, tfoot: SECTIONS,
  caption: ['colgroup', 'tr', ...SECTIONS], colgroup: ['colgroup', 'tr', ...SECTIONS],
};
const ATTRS = {
  href: 'href', src: 'src', alt: 'alt', title: 'title', id: 'id', class: 'className', width: 'width', height: 'height',
  colspan: 'colSpan', rowspan: 'rowSpan', align: 'align', name: 'name', target: 'target', rel: 'rel', lang: 'lang',
  dir: 'dir', start: 'start', type: 'type', reversed: 'reversed', scope: 'scope', nowrap: 'noWrap', span: 'span',
  abbr: 'abbr', headers: 'headers',
};
const BOOLEAN_ATTRS = new Set([
  'nowrap', 'compact', 'reversed', 'open', 'hidden', 'noshade', 'disabled', 'checked', 'selected', 'readonly',
  'multiple', 'ismap', 'itemscope', 'inert', 'default',
]);
const TAG = /^<(\/?)([a-zA-Z][a-zA-Z0-9]*)((?:\s+[a-zA-Z_:][\w:.-]*(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)\s*(\/?)>/;
const ATTR = /\s+([a-zA-Z_:][\w:.-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
const MARK = /\uE030(\d+)\uE031/g;
const TAGS_ONLY = /^\s*(\uE030\d+\uE031\s*)+$/;
const BREAK = '\uE040';
// the markers of the list items, or of the footnote, that open at the start of a line
const MARKERS = /^(?:(?:[ \t]*(?:[-*+]|\d{1,9}[.)])(?=[ \t]|$)[ \t]*)+|[ \t]*\[\^[^\]\s]+\]:[ \t]*)/;

/** The attributes of an HTML tag as JSX: known ones renamed (class to className), the rest (style, on…) dropped. */
function jsxAttrs(text) {
  let out = '';
  for (const m of text.matchAll(ATTR)) {
    const key = m[1].toLowerCase();
    const name = Object.hasOwn(ATTRS, key) ? ATTRS[key] : undefined;
    const value = m[2] ?? m[3] ?? m[4];
    if (!name) continue;
    if (value === undefined) {
      if (BOOLEAN_ATTRS.has(key)) out += ` ${name}`;
      continue;
    }
    if (/^\s*javascript:/i.test(value)) continue;
    // a JSX string in double quotes: only " needs encoding (character references are decoded, as in HTML)
    out += ` ${name}="${value.replace(/"/g, '&quot;')}"`;
  }
  return out;
}

/** An HTML tag at the start of s, as a tag record, or null when the text is not one (`<b and b>`, `<filename>`). */
export function htmlTag(s) {
  const m = TAG.exec(s);
  if (!m) return null;
  const raw = m[2].toLowerCase();
  if (!PHRASING.has(raw) && !BLOCK.has(raw)) return null;
  // a bare word that is no boolean attribute means this is prose, not a tag
  for (const a of m[3].matchAll(ATTR)) if (a[2] === undefined && a[3] === undefined && a[4] === undefined && !BOOLEAN_ATTRS.has(a[1].toLowerCase())) return null;
  if (m[1] && m[3].trim()) return null;
  const name = RENAMED[raw] ?? raw;
  const isVoid = VOID.has(name);
  const attrs = m[1] ? '' : jsxAttrs(m[3]);
  const href = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/i.exec(m[3]);
  return {
    src: m[0], name, block: BLOCK.has(name), close: !!m[1], void: isVoid, self: !!m[4] && !isVoid,
    jsx: isVoid ? `<${name}${attrs} />` : `<${m[1]}${name}${attrs}${m[4] ? ' /' : ''}>`,
    href: href && !/^\s*javascript:/i.test(href[1] ?? href[2] ?? href[3]) ? (href[1] ?? href[2] ?? href[3]) : null,
    mode: null, pre: [], entry: null,
  };
}

// where a link's address starts, after ]( or a definition's ]:, and one in angle brackets, which may hold blanks
const ADDRESS_START = /(?:(?<!\\)\]\(|^[\s>]*\[(?!\^)(?:[^\]\\]|\\.)+\]:)\s*$/;
const BRACKETED = /^<((?:[^<>\\]|\\.)*)>(?=\s*\)|\s+["'(]|\s*$)/;
/** An image, with its alt text and its address, in angle brackets or as it is, where parentheses pair. */
export const IMAGE = new RegExp(/!\[((?:[^[\]\\]|\\.)*)\]\(\s*(?:<([^<>]*)>|(?!<)((?:[^\s()\\]|\\\S|\([^\s()]*\))*))/.source
  + /(?:\s+(?:"[^"]*"|'[^']*'|\([^()]*\)))?\s*\)/.source, 'y');

// one line of Markdown text, escaped for MDX; HTML tags become markers resolved by resolveTags
function inline(line, tags) {
  let out = '';
  let k = 0;
  const n = line.length;
  while (k < n) {
    const c = line[k];
    if (c === '`') {
      const end = spanEnd(line, k);
      if (end >= 0) {
        out += line.slice(k, end);
        k = end;
        continue;
      }
      for (; line[k] === '`'; k++) out += '\\`';
      continue;
    }
    if (c === '$') {
      out += '\\$';
      k++;
      continue;
    }
    if (c === '\\' && k + 1 < n) {
      out += line.slice(k, k + 2);
      k += 2;
      continue;
    }
    if (c === '{' || c === '}') {
      out += `\\${c}`;
      k++;
      continue;
    }
    // an image from a URL or a site path stays; one from a relative path or a FORD alias (|media|/logo.png), which a
    // fumadocs site's build would fail to import, is shown as its alt text
    if (c === '!' && line[k + 1] === '[') {
      IMAGE.lastIndex = k;
      const img = IMAGE.exec(line);
      if (img && !/^(https?:|data:|\/)/i.test(img[2] ?? img[3])) {
        if (img[1].trim()) out += `*${inline(img[1].trim(), tags)}*`;
        k += img[0].length;
        continue;
      }
    }
    if (c === '<') {
      if (line.startsWith('<!--', k)) {
        const end = line.indexOf('-->', k);
        if (end >= 0) {
          k = end + 3;
          continue;
        }
      }
      const address = BRACKETED.exec(line.slice(k));
      if (address && ADDRESS_START.test(line.slice(0, k))) {
        out += address[1] === '' ? '<>' : address[1].replace(/\\.|[ ()]|[{}$]/g, (c) => (c.length > 1 ? c : /[ ()]/.test(c)
          ? `%${c.charCodeAt(0).toString(16)}` : `\\${c}`));
        k += address[0].length;
        continue;
      }
      const auto = /^<((?:https?|ftp|mailto):[^\s<>]+)>/.exec(line.slice(k));
      if (auto) {
        out += mdLink(escapeChars(auto[1]), auto[1]);
        k += auto[0].length;
        continue;
      }
      const tag = htmlTag(line.slice(k));
      if (tag) {
        tags.push(tag);
        out += `\uE030${tags.length - 1}\uE031`;
        k += tag.src.length;
        continue;
      }
      out += '&lt;';
      k++;
      continue;
    }
    out += c;
    k++;
  }
  return out;
}

/** Escapes one line of Markdown text for MDX, leaving inline code alone (maths has been lifted out already). */
export function safeInline(line) {
  const tags = [];
  const text = inline(line, tags);
  return tidy(resolveTags([text], [TAGS_ONLY.test(text) ? 'flow' : 'text'], tags)).join('\n');
}

// an escape, a tag, a formula on lines of its own, a cell's end, or marks of emphasis or strikethrough
const MARKS = /\\.|\uE030(\d+)\uE031|\uE002\d+\uE003|\||\*+|_+|~+/gs;

/**
 * The places of the marks, in a paragraph or a table's row, that MDX must not read as such: those of emphasis that it
 * would pair across a tag, which stops a site's build, as in <tt>real*8</tt> and <tt>real*4</tt>, and the tildes that
 * it would pair at all, as FORD knows no strikethrough. The stars and underscores of an element pair in it alone, as
 * micromark, MDX's parser, pairs them. `places` tells what stands at a marker, in order: the 'start' or 'end' of an
 * element or a 'link' within the paragraph, and what is laid out 'apart', which ends the paragraph.
 */
function loneMarks(text, places, table) {
  const passed = codeSpans(text).concat([...text.matchAll(BARE_URL)].map((m) => [m.index, m.index + trimUrl(m[0]).length]))
    .sort((a, b) => a[0] - b[0]);
  const steps = [];
  let k = 0;
  for (const m of text.matchAll(MARKS)) {
    while (k < passed.length && passed[k][1] <= m.index) k++;
    if (k < passed.length && passed[k][0] <= m.index) continue;
    const mark = m[0][0];
    if (m[1]) steps.push(...places(Number(m[1])).map((at) => ({ at })));
    else if ('*_~'.includes(mark)) steps.push({ mark, from: m.index, to: m.index + m[0].length });
    else if (mark === '\uE002' || (mark === '|' && table)) steps.push({ at: 'apart' });
  }
  const lone = new Set();
  const add = (run) => { for (let at = run.from; at < run.to; at++) lone.add(at); };
  // whether marks may open and may close what they mark, by what is beside them: 1 for a blank or an end of the text, 2
  // for punctuation, a tag or a formula, else 0; a tilde, which GFM adds, lets the others do both
  const beside = (c) => (!c?.trim() ? 1 : /[\p{P}\p{S}\p{Co}]/u.test(c) ? 2 : 0);
  const sides = ({ mark, from, to }) => {
    const [a, b] = [beside(text[from - 1]), beside(text[to])];
    const opens = !b || (b === 2 && a > 0) || (mark !== '~' && text[to] === '~' && !lone.has(to));
    const closes = !a || (a === 2 && b > 0) || (mark !== '~' && text[from - 1] === '~');
    return mark === '_' ? [opens && (a > 0 || !closes), closes && (b > 0 || !opens)] : [opens, closes];
  };
  let tildes = new Set();
  for (const step of steps) {
    if (step.at === 'apart') tildes = new Set();
    if (step.mark !== '~' || step.to - step.from > 2) continue;
    const [opens, closes] = sides(step);
    if (closes && tildes.has(step.to - step.from)) add(step);
    else if (opens) tildes.add(step.to - step.from);
  }
  // the marks that may open emphasis where the text stands, how many there are of each, and which stand around it
  const inside = (outer = {}) => ({ runs: [], '*': 0, _: 0, outer });
  const around = [];
  let here = inside();
  for (const step of steps) {
    const { at, mark } = step;
    if (at === 'start' || at === 'link') {
      around.push(here);
      here = inside(at === 'link' ? {} : { '*': here['*'] || here.outer['*'], _: here._ || here.outer._ });
      here.link = at === 'link';
    } else if (at === 'end') {
      if (!here.link) here.runs.forEach(add);
      here = around.pop();
    } else if (at === 'apart') here = inside();
    if (mark !== '*' && mark !== '_') continue;
    const [opens, closes] = sides(step);
    const run = { ...step, closes };
    for (let i = here.runs.length - 1; closes && here[mark] && i >= 0 && run.from < run.to; i--) {
      const o = here.runs[i];
      const [size, last] = [o.to - o.from, run.to - run.from];
      if (o.mark !== mark || ((o.closes || opens) && last % 3 && (size + last) % 3 === 0)) continue;
      const used = Math.min(2, size, last);
      o.to -= used;
      run.from += used;
      // the marks between the two pair with none
      for (const x of here.runs.splice(o.from === o.to ? i : i + 1)) {
        here[x.mark]--;
        if (around.length && !here.link) add(x);
      }
      if (o.from < o.to) i++;
    }
    if (run.from === run.to || !(opens || closes)) continue;
    if (opens && !(closes && here.outer[mark])) {
      here.runs.push(run);
      here[mark]++;
    } else if (around.length && !here.link) add(run);
  }
  return lone;
}

// the marks of a quote at the start of a line
const QUOTED = /^\s*(?:>\s*)+/;
/** Whether a line of a quote starts a paragraph: below a blank line or a rule, as a list item, or in a quote in it. */
const startsInQuote = (line, above) => {
  const [text, before] = [line, above].map((l) => l.replace(QUOTED, ''));
  const depth = (l) => QUOTED.exec(l)[0].split('>').length;
  return !before || RULE.test(before) || UNDERLINE.test(before) || LIST_ITEM.test(text) || depth(line) > depth(above);
};

// The HTML tags of a doc become JSX that MDX parses and React renders without complaint, or text. A phrasing tag pairs
// with its end tag within its paragraph (a table cell, a heading); a block element is paired over the whole doc, as
// a browser builds the tree, and laid out as a block: on its own when it opens and closes in one paragraph, its tags
// on lines of their own when it spans paragraphs, where MDX can close it: `boxes` has the list item that each line
// stands in, if any, and both tags must stand in the same one, or the end of the doc in it for a tag that none closes.
export function resolveTags(lines, meta, tags, boxes = []) {
  if (!tags.length && !lines.some((l) => l.includes('~'))) return lines;
  let unit = 0;
  let open = []; // the phrasing tags open in the unit
  const pairs = []; // the lines of the phrasing elements that go over several
  const stack = []; // the open block elements
  const pairInline = (t) => {
    if (t.self) { t.mode = 'jsx'; return; }
    if (!t.close) {
      t.within = stack[stack.length - 1];
      open.push(t);
      return;
    }
    const top = open[open.length - 1];
    if (top && top.name === t.name) {
      open.pop();
      if (top.apart) {
        // around a block, each stands on a line of its own, and so do the tags of the elements around them; where one
        // cannot, they are left off
        const own = top.within === stack[stack.length - 1] && breaks(top.line) && breaks(t.line)
          && boxes[top.line] === boxes[t.line];
        top.mode = t.mode = own ? 'jsx' : 'drop';
        top.own = t.own = own;
        if (own) for (const e of stack) if (e.unit === unit) e.split = true;
      } else if (t.name === 'a' && top.href !== null && !open.some((o) => o.name === 'a')) {
        top.mode = 'link-open';
        t.mode = 'link-close';
        t.dest = top.href;
        [top.place, t.place] = ['link', 'end'];
      } else {
        top.mode = t.mode = 'jsx';
        [top.place, t.place] = ['start', 'end'];
        if (top.line < t.line) pairs.push({ line: top.line, endLine: t.line });
      }
    } else if (breaks(t.line) && stack.at(-1)?.name === t.name) {
      // its start tag stands alone on a line of a paragraph above, a block
      close(stack.pop(), t, false);
      breakOut();
    } else t.mode = 'text';
  };
  const flush = () => {
    for (const o of open) o.mode = 'text';
    open = [];
    unit++;
  };
  // a block starts or ends here: MDX closes no phrasing tag past the paragraph it opens in
  const breakOut = () => {
    for (const o of open) o.apart = true;
  };
  // so does a paragraph, a rule or a display formula, which ends the paragraph of the block elements it stands in
  const breakUp = () => {
    breakOut();
    for (const e of stack) if (e.unit === unit) e.split = true;
  };
  const enter = (name, t, line, synthetic) => {
    const e = { name, t, unit, line, parent: stack[stack.length - 1] ?? null, synthetic, flow: false, same: false };
    if (e.parent && TABLE_PARTS.has(name)) e.parent.parts = true;
    stack.push(e);
    if (t) t.entry = e;
    return e;
  };
  // the element's tags are text, where it cannot be laid out as a block
  const drop = (e) => {
    e.dropped = true;
    for (const t of [e.t, e.end]) if (t) t.mode = 'text';
  };
  const breaks = (l) => /^(text|flow|list)$/.test(meta[l]);
  // the list items open at the end of the doc, and what stands in none
  const last = new Set([undefined]);
  for (let box = boxes[lines.length - 1]; box; box = box.within) last.add(box);
  // the element e ends at the tag `at` (its own end tag, or implied before it), or at the end of the doc (at = null)
  const close = (e, at, implied) => {
    const endLine = at ? at.line : lines.length;
    e.endLine = endLine;
    e.end = implied ? null : at;
    e.same = at !== null && at.unit === e.unit && !e.split;
    // its lines are put on the first of them, and so stand in the list item of that
    if (e.same) boxes.fill(boxes[e.line], e.line, endLine + 1);
    const laidOut = e.same || (breaks(e.line)
      && (at ? breaks(endLine) && boxes[e.line] === boxes[endLine] : last.has(boxes[e.line])));
    // nor is a table without rows one, but a tag that the text names
    if (!laidOut || (e.name === 'table' && !e.parts)) {
      drop(e);
      return;
    }
    e.flow = !e.same;
    if (e.t) e.t.mode = 'jsx';
    const end = { jsx: `</${e.name}>`, entry: e };
    if (!at) e.tail = end;
    else if (implied) at.pre.push(end);
    else {
      at.mode = 'jsx';
      at.entry = e;
    }
  };
  const blockTag = (t) => {
    if (!t.close) {
      if (t.self) { t.mode = 'jsx'; return; }
      // end tags left out: an open element that this one closes, as HTML's parser does
      // the parts of a table outside one are dropped, as a browser drops them
      if (TABLE_PARTS.has(t.name) && !stack.some((e) => e.name === 'table')) { t.mode = 'drop'; return; }
      while (stack.length && Object.hasOwn(CLOSED_BY, stack[stack.length - 1].name) && CLOSED_BY[stack[stack.length - 1].name].includes(t.name)) close(stack.pop(), t, true);
      // the <tbody> and <tr> a browser adds around rows and cells written straight into a table
      const top = () => stack[stack.length - 1]?.name;
      if ((t.name === 'tr' || t.name === 'td' || t.name === 'th') && top() === 'table') {
        t.pre.push({ jsx: '<tbody>', entry: enter('tbody', null, t.line, true), opens: true });
      }
      if ((t.name === 'td' || t.name === 'th') && SECTIONS.includes(top())) {
        t.pre.push({ jsx: '<tr>', entry: enter('tr', null, t.line, true), opens: true });
      }
      enter(t.name, t, t.line, false);
      return;
    }
    let at = -1;
    for (let k = stack.length - 1; k >= 0; k--) if (stack[k].name === t.name) { at = k; break; }
    if (at < 0 || stack.slice(at + 1).some((e) => !OPTIONAL_END.has(e.name))) { t.mode = 'drop'; return; }
    while (stack.length - 1 > at) close(stack.pop(), t, true);
    close(stack.pop(), t, false);
  };
  // what stands between two rows or cells of a table goes into the cell before it, as in Doxygen, since a table holds
  // nothing else: the end tags before it are passed over, and the next part of the table ends the cell
  const passedOver = new Set();
  const parts = []; // the tags of tables, each with whether something stands between it and the one above
  let said = false;
  lines.forEach((line, l) => {
    if (/^(?:fence|math)$/.test(meta[l])) {
      said = true;
      return;
    }
    let from = 0;
    for (const m of line.matchAll(MARK)) {
      const t = tags[Number(m[1])];
      const part = t.name === 'table' || TABLE_PARTS.has(t.name);
      if (line.slice(from, m.index).trim() || !(part || t.name === 'p')) said = true;
      from = m.index + m[0].length;
      if (!part) continue;
      parts.push({ t, said });
      said = false;
    }
    if (line.slice(from).trim()) said = true;
  });
  for (let k = parts.length - 2; k >= 0; k--) {
    const [{ t }, below] = [parts[k], parts[k + 1]];
    if (t.close && /^t[dhr]$/.test(t.name) && (below.said || passedOver.has(below.t))) passedOver.add(t);
  }
  let prev = 'blank';
  const starts = []; // the lines that paragraphs start on
  for (let l = 0; l < lines.length; l++) {
    const kind = meta[l];
    const opens = kind === 'quote' ? prev !== 'quote' || startsInQuote(lines[l], lines[l - 1])
      : kind !== 'text' || /^(?:heading|flow|table|fence|blank)$/.test(prev);
    if (kind === 'math') breakUp();
    else if (opens) {
      flush();
      starts.push(l);
    }
    prev = kind;
    if (kind === 'fence' || kind === 'blank' || kind === 'math') continue;
    for (const tok of lines[l].matchAll(/\uE030(\d+)\uE031|\uE002\d+\uE003|(?<!\\)\|/g)) {
      if (tok[0] === '|') {
        if (kind === 'table') flush();
        continue;
      }
      if (tok[1] === undefined) { breakUp(); continue; }
      const t = tags[Number(tok[1])];
      t.line = l;
      t.unit = unit;
      if (passedOver.has(t)) {
        t.mode = 'drop';
        continue;
      }
      if (t.void) {
        // a rule stands on its own; a column belongs in a table
        if (t.name === 'hr') t.mode = breaks(l) ? 'jsx' : 'drop';
        else if (t.name === 'col') t.mode = stack.some((e) => e.name === 'table') ? 'jsx' : 'drop';
        else t.mode = 'jsx';
        t.own = t.name === 'hr' && t.mode === 'jsx';
        if (t.own) breakUp();
        continue;
      }
      if (t.name === 'p') {
        // a paragraph tag is a paragraph break (a <p> inside a paragraph would nest)
        t.mode = breaks(l) ? 'break' : 'drop';
        if (t.mode === 'break') breakUp();
        continue;
      }
      const blockish = t.block || kind === 'flow';
      if (!blockish || kind === 'table') pairInline(t);
      else if (kind === 'heading' || kind === 'quote') t.mode = 'drop';
      else {
        blockTag(t);
        if (t.mode !== 'drop') breakOut();
      }
    }
  }
  flush();
  while (stack.length) close(stack.pop(), null, false);
  // the elements in the order they open, those a browser adds before the one that asks for them; the parts of a table
  // whose own tags are text are text too
  const entries = [...new Set(tags.flatMap((t) => [...t.pre.map((p) => p.entry), t.entry]).filter(Boolean))];
  for (const e of entries) if (TABLE_PARTS.has(e.name) && e.parent?.dropped) drop(e);

  // the layout: markers become JSX or text; a block element in a paragraph is broken out of it
  const outer = (e) => {
    let within = e.parent;
    while (within?.dropped) within = within.parent;
    return e.same && !(within?.same && within.unit === e.unit);
  };
  const wrap = (s, e, opening) => {
    if (!e || e.dropped) return s;
    if (e.flow) return `${BREAK}${s}${BREAK}`;
    if (outer(e)) return opening ? `${BREAK}${s}` : `${s}${BREAK}`;
    return s;
  };
  // what stands in the place of a tag that is left out
  const gap = (t) => (t.name === 'p' || t.name === 'hr' || meta[t.line] === 'quote' ? ' ' : '');
  const render = (t) => {
    let s = '';
    for (const p of t.pre) if (!p.entry.dropped) s += wrap(p.jsx, p.entry, !!p.opens);
    switch (t.mode) {
      case 'jsx': s += t.own ? `${BREAK}${t.jsx}${BREAK}` : wrap(t.jsx, t.void || t.self ? null : t.entry, !t.close); break;
      case 'link-open': s += '['; break;
      case 'link-close': s += `](${mdLink('', t.dest).slice(3, -1)})`; break;
      case 'break': s += BREAK; break;
      case 'drop': s += gap(t); break;
      // with no link to its address, which GFM would make of it and of the text after it
      default: s += escapeChars(t.src).replace(/:(?=\/\/)|(?<=\bwww)\./gi, '\\$&');
    }
    return s;
  };
  // the blanks between two tags of a table that stand in no cell: React takes them for text, which no table may hold
  const cell = (t) => t.name === 'td' || t.name === 'th' || t.name === 'caption';
  const between = (all, a, b) => {
    const [from, to] = [tags[Number(a)], tags[Number(b)]];
    const part = (t) => (t.name === 'table' || TABLE_PARTS.has(t.name)) && t.mode === 'jsx';
    const inCell = (cell(from) && !from.close) || (cell(to) && to.close);
    return part(from) && part(to) && !inCell ? `\uE030${a}\uE031` : all;
  };
  // an element laid out within its paragraph is put on one line, and so is a phrasing one with a tag alone on a line: a
  // line of nothing but tags would be a block in MDX, which interrupts the paragraph. The last goes first, as the line
  // it ends on may be the first of the next
  const joined = lines.slice();
  const apart = (t) => t.mode === 'break' || t.own || (t.entry && !t.entry.dropped && (t.entry.flow || outer(t.entry)));
  const placeOf = (e, opening) => (e.dropped ? null : e.flow || outer(e) ? 'apart' : opening ? 'start' : 'end');
  const places = (id) => {
    const t = tags[id];
    return [...t.pre.map((p) => placeOf(p.entry, p.opens)), t.place ?? (apart(t) ? 'apart' : t.entry && placeOf(t.entry, !t.close))];
  };
  starts.forEach((from, k) => {
    if (/^(?:fence|blank)$/.test(meta[from])) return;
    const text = lines.slice(from, starts[k + 1]).join('\n');
    if (!(text.includes('\uE030') && /[*_]/.test(text)) && !/~[^]*~/.test(text)) return;
    // as it reads without the tags that are left out
    const read = text.replace(MARK, (m, id) => (tags[Number(id)].mode === 'drop' ? gap(tags[Number(id)]) : m));
    const lone = loneMarks(read, places, meta[from] === 'table');
    if (!lone.size) return;
    const at = [...read.matchAll(/[*_~]/g)].map((m) => m.index);
    let n = 0;
    text.replace(/[*_~]/g, (c) => (lone.has(at[n++]) ? `\\${c}` : c)).split('\n').forEach((line, i) => { joined[from + i] = line; });
  });
  // whether a line, or a part of it beside what stands apart from its text, holds nothing but tags
  const bare = (l) => lines[l].slice(MARKERS.exec(lines[l])?.[0].length ?? 0).replace(QUOTED, '')
    .replace(MARK, (m, id) => (apart(tags[Number(id)]) ? '\uE002\uE003' : m)).split(/\uE002\d*\uE003/)
    .some((s) => s.trim() && !s.replace(MARK, (m, id) => (tags[Number(id)].mode === 'text' ? m : '')).trim());
  const runs = entries.filter((e) => outer(e) && !e.dropped)
    .concat(pairs.filter((p) => bare(p.line) || bare(p.endLine)));
  for (const { line, endLine } of runs.sort((a, b) => b.line - a.line)) {
    for (let l = line + 1; l <= endLine && l < lines.length; l++) {
      if (joined[l] === null) continue;
      joined[line] = `${joined[line].trimEnd()} ${joined[l].replace(QUOTED, '').trim()}`;
      joined[l] = null;
    }
  }
  const result = [];
  const indentOf = (box) => ' '.repeat(box?.column ?? 0);
  const broken = new Set(); // the list items broken by an element, which a line left of their text would end
  for (let l = 0; l < lines.length; l++) {
    if (joined[l] === null) continue;
    const pad = indentOf(boxes[l]);
    // a list item's marker stays before the first piece: alone on its line, it would be an item of its own
    const marker = meta[l] === 'list' ? MARKERS.exec(joined[l])[0] : '';
    let text = meta[l] === 'fence' ? joined[l] : joined[l].slice(marker.length)
      .replace(/\uE030(\d+)\uE031[ \t]+(?=\uE030(\d+)\uE031)/g, between)
      .replace(MARK, (m, id) => render(tags[Number(id)]));
    if (marker) text = text.trimStart();
    // what follows a tag that is left out starts the line, but is text as before
    if (/^\s*\uE030/.test(joined[l].slice(marker.length))) text = text.replace(/\S.*/, textStart);
    // the tag of a block element ended the list item above it, and where that tag is text, a blank line does
    if (boxes[l] !== boxes[l - 1] && /^\s*&lt;/.test(text) && result.at(-1)?.trim()) result.push('');
    text = marker + text;
    if (!text.includes(BREAK)) {
      const lazy = broken.has(boxes[l]) && !/^(fence|blank|list)$/.test(meta[l]) && columns(text) < pad.length;
      // a tag taken off the line may leave it with another start
      result.push(lazy ? pad + text.trimStart() : text === joined[l] ? text : textLine(text));
      continue;
    }
    broken.add(boxes[l]);
    let start = marker || pad;
    text.slice(marker.length).split(BREAK).forEach((p, k) => {
      if (k > 0 && !(marker && start === marker)) result.push('');
      const piece = p.trim();
      if (!piece) return;
      // what the rest of the line kept from being a rule, an underline, a heading or an item
      const bared = /^(?:[-*_=#+\s]+|\d{1,9}[.)])$/.test(piece);
      // an end tag alone on its line would leave the paragraph of its start tag
      if (k === 0 && !marker && /^(?:<\/[^<>]*>\s*)+$/.test(piece) && result.at(-1)?.trim()) {
        result.push(`${result.pop()} ${piece}`);
      } else result.push(start + (k === 0 && !bared ? textLine(piece) : textStart(piece)));
      start = pad;
    });
    if (marker && start === marker) result.push(marker.trimEnd());
  }
  // the end tags of elements left open, the last opened first
  for (const e of [...entries].reverse()) {
    if (e.tail && !e.dropped) result.push('', indentOf(boxes[e.line]) + e.tail.jsx);
  }
  return result;
}

/** Lines with no blank line doubled outside code, and none at either end. */
export function tidy(lines) {
  const out = [];
  let inFence = null;
  for (const line of lines) {
    if (inFence) {
      out.push(line);
      if (inFence.test(line)) inFence = null;
      continue;
    }
    inFence = fenceOf(line)?.close ?? null;
    if (!line.trim() && (!out.length || !out[out.length - 1].trim())) continue;
    out.push(line);
  }
  while (out.length && !out[out.length - 1].trim()) out.pop();
  return out;
}

// ---------------------------------------------------------------- plain text

/**
 * Plain text for front matter, cards and link titles: Markdown and maths markup removed, escapes and character
 * references decoded. Code spans and maths keep their text as written, and emphasis is taken off only at word
 * boundaries, so `stdlib_linalg_lapack` and `B(LDB,*)` survive.
 */
export function plainText(md) {
  const keep = [];
  let s = '';
  for (let k = 0; k < md.length;) {
    const c = md[k];
    if (c === '\\' && /[!-/:-@[-`{-~]/.test(md[k + 1] ?? '')) {
      s += md.slice(k, k + 2);
      k += 2;
      continue;
    }
    if (c === '`') {
      let j = k;
      while (md[j] === '`') j++;
      const run = j - k;
      let close = -1;
      for (let p = md.indexOf('`', j); p >= 0; p = md.indexOf('`', p)) {
        let q = p;
        while (md[q] === '`') q++;
        if (q - p === run) { close = p; break; }
        p = q;
      }
      if (close < 0) { s += md.slice(k, j); k = j; continue; }
      let text = md.slice(j, close);
      // a fenced block, as maths shown as code is, without the language after its marks, which has no backtick
      if (run > 2 && !md.slice(md.lastIndexOf('\n', k) + 1, k).trim()) text = text.replace(/^[^`\n]*\n/, '');
      keep.push(text.replace(/\s+/g, ' ').trim());
      s += `\uE020${keep.length - 1}\uE021`;
      k = close + run;
      continue;
    }
    if (c === '$') {
      const d = md[k + 1] === '$' ? '$$' : '$';
      const e = md.indexOf(d, k + d.length);
      if (e > k + d.length) {
        keep.push(md.slice(k + d.length, e).replace(/\s+/g, ' ').trim());
        s += `\uE020${keep.length - 1}\uE021`;
        k = e + d.length;
        continue;
      }
    }
    s += c;
    k++;
  }
  s = s
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[\^[^\]\s]+\]/g, '')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/(^|[^\w\\])(\*\*|__)(?=\S)([\s\S]*?\S)\2(?!\w)/g, '$1$3')
    .replace(/(^|[^\w\\*])([*_])(?=[^\s*_])([\s\S]*?[^\s\\])\2(?![\w*])/g, '$1$3');
  s = decodeText(s).replace(/\s+/g, ' ').trim();
  return s.replace(/\uE020(\d+)\uE021/g, (m, k) => keep[Number(k)]);
}

/**
 * Markdown's backslash escapes and HTML's character references as the characters they stand for, in one pass (so
 * &amp;mdash; stays &mdash;). A named reference HTML 4 lacks stays as written; a bad code point becomes U+FFFD.
 */
export function decodeText(s) {
  return s.replace(/\\([!-/:-@[-`{-~])|&(?:#(\d{1,7})|#[xX]([0-9a-fA-F]{1,6})|([A-Za-z][A-Za-z0-9]{0,31}));/g, (m, esc, dec, hex, name) => (esc !== undefined ? esc : reference(m, dec, hex, name)));
}

/** HTML's character references as the characters they stand for (for Doxygen text, which is not Markdown). */
export function decodeRefs(s) {
  return s.replace(/&(?:#(\d{1,7})|#[xX]([0-9a-fA-F]{1,6})|([A-Za-z][A-Za-z0-9]{0,31}));/g, (m, dec, hex, name) => reference(m, dec, hex, name));
}

function reference(m, dec, hex, name) {
  if (name !== undefined) return Object.hasOwn(ENTITIES, name) ? ENTITIES[name] : m;
  const cp = dec !== undefined ? Number(dec) : parseInt(hex, 16);
  return cp === 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff) ? '\uFFFD' : String.fromCodePoint(cp);
}
