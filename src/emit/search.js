// Search levels: how much of a generated reference a Fumadocs site's search index records, and the level that
// `search: 'auto'` (`--search auto`, the default) writes into every page's front matter (`fortran.search`, which
// withFortran follows). The levels, richest first:
//
//   full       every heading, the doc text, and the text of the components (the arguments' docs);
//   arguments  every heading and the doc text, and one record per documented argument: its name and the first
//              sentence of its doc, as withFortran's search plugin (fumadocs/compose.js) takes it;
//   entities   every heading and the doc text; the argument tables give nothing.
//
// At each level, source blocks, graphs, badges and index tables give nothing. `auto` picks the richest level whose
// projected index is at most SEARCH_BUDGET bytes: the generated MDX is read as the site's remark-structure reads it
// (headings, paragraphs, list items, quotes and table rows each a record, under the heading before them; code blocks
// and maths blocks give none), and each record is priced as fumadocs' static index (createSearchAPI's export, which a
// statically exported site ships as api/search) stores it. Pure: no I/O.

/** The levels, richest first. */
export const SEARCH_LEVELS = Object.freeze(['full', 'arguments', 'entities']);

/** The most bytes of search index that `auto` allows a reference: 8,000,000. */
export const SEARCH_BUDGET = 8_000_000;

/**
 * What fumadocs' static index costs, in bytes of its JSON: `index` once, `record` for each record whatever it holds
 * (its fields, and its entries in the index of each field), `heading` more for a heading's (its anchor is a word of
 * its own in the index of URLs), `content` for each byte of its text (the text, and the index of its words), and `url`
 * for each byte of its URLs (its page's, and its own, with the anchor of the heading it stands under). A fit to
 * fumadocs-core 16.19.4's createSearchAPI('advanced') export over generated references of 0.1 to 30 MB of index,
 * within 1.3% from 2 MB up; its records, at the full level, within 1% of those the docs site's remark-structure gives.
 * From 16.20.0 on, the export of the same records takes about two thirds of it (15.7 of 23.6 MB for stdlib with
 * 17.0.7), and `auto` keeps the older one within the budget.
 */
export const INDEX_COST = Object.freeze({ index: 32_000, record: 306, heading: 205, content: 3.88, url: 4.26 });

const bytes = (s) => Buffer.byteLength(s, 'utf8');

// a fence's opening line, and the line that closes it: as many backticks or tildes, or more, and nothing else
const FENCE = /^ {0,3}(`{3,}|~{3,})(.*)$/;
// the components whose children give no record at any level: their code, their graph, their badges, their table
const SILENT = new Set(['FortranSource', 'FortranGraph', 'FortranIndex', 'FortranBadges', 'FortranBadge']);
// a list item's first line, a quote's, a table's row and its delimiter row
const ITEM = /^\s*(?:[-*+]|\d{1,9}[.)])\s+/;
const QUOTE = /^\s*>/;
const ROW = /^\s*\|/;
const DELIMITER = /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/;
const HEADING = /^ {0,3}(#{1,6})\s+(.*?)\s*$/;
// a heading's explicit anchor, as fumadocs writes it: `## Title [#id]`
const HEADING_ID = /\s*\[#([^\]\s]+)\]\s*$/;
// an MDX expression alone on its line: a comment ({/* … */}), a card's text ({"…"})
const EXPRESSION = /^\s*\{[\s\S]*\}\s*$/;

/**
 * The JSX tag at s[at] (`<Name …>`, `<Name … />` or `</Name>`), or null: its name, its attributes' text, whether it
 * closes an element or closes itself, and where it ends. An attribute's value is a string or an expression in braces,
 * which may nest braces and hold strings (a row's refs: `refs={{"dp":{"href":"…"}}}`).
 */
export function readTag(s, at = 0) {
  const m = /^<(\/?)([A-Za-z][\w.:-]*)/.exec(s.slice(at, at + 200));
  if (!m) return null;
  let i = at + m[0].length;
  const start = i;
  while (i < s.length) {
    const c = s[i];
    if (c === '>') return { closing: !!m[1], name: m[2], attrs: s.slice(start, i), selfClosing: false, end: i + 1 };
    if (c === '/' && s[i + 1] === '>') {
      return { closing: !!m[1], name: m[2], attrs: s.slice(start, i), selfClosing: true, end: i + 2 };
    }
    if (c === '"' || c === "'") {
      const close = s.indexOf(c, i + 1);
      if (close < 0) return null;
      i = close + 1;
    } else if (c === '{') {
      const close = braceEnd(s, i);
      if (close < 0) return null;
      i = close + 1;
    } else if (c === '<') return null;
    else i++;
  }
  return null;
}

/** Where the brace that opens at s[at] closes, past the strings inside it, or -1. */
function braceEnd(s, at) {
  let depth = 0;
  for (let i = at; i < s.length; i++) {
    const c = s[i];
    if (c === '"' || c === "'" || c === '`') {
      for (i++; i < s.length && s[i] !== c; i++) if (s[i] === '\\') i++;
    } else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return i;
  }
  return -1;
}

/** A line that is one JSX tag and nothing else, read; else null. */
function tagLine(line) {
  const at = line.search(/\S/);
  const tag = at >= 0 && line[at] === '<' ? readTag(line, at) : null;
  return tag && !line.slice(tag.end).trim() ? tag : null;
}

/**
 * A record's text as remark-structure gives it: its Markdown, without the targets of links and images and without the
 * tags of JSX elements (an element gives its children), a JS string child as its text.
 */
function contentOf(md) {
  let s = '';
  let last = 0;
  const at = /[<{]/g;
  for (let m = at.exec(md); m; m = at.exec(md)) {
    const i = m.index;
    let end = -1;
    let text = '';
    if (md[i] === '<') end = readTag(md, i)?.end ?? -1;
    else if (md[i + 1] === '"') {
      const close = braceEnd(md, i);
      try {
        const value = close > 0 ? JSON.parse(md.slice(i + 1, close)) : null;
        if (typeof value === 'string') [end, text] = [close + 1, value];
      } catch {
        // not a string alone: kept as written
      }
    }
    if (end < 0) continue;
    s += md.slice(last, i) + text;
    last = end;
    at.lastIndex = end;
  }
  s += md.slice(last);
  return s
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * The first sentence of a doc's text: up to the first full stop, question or exclamation mark before a blank or the
 * end, outside inline code, as withFortran's search plugin cuts it.
 */
export function firstSentence(text) {
  const t = text.replace(/\s+/g, ' ').trim();
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (c === '`') {
      // a code span: up to the next run of as many backticks; without one, the backticks are text
      let n = 1;
      while (t[i + n] === '`') n++;
      const close = new RegExp(`(?<!\`)\`{${n}}(?!\`)`, 'g');
      close.lastIndex = i + n;
      const m = close.exec(t);
      i = (m ? m.index + n : i + n) - 1;
    } else if ((c === '.' || c === '!' || c === '?') && (i + 1 === t.length || t[i + 1] === ' ')) {
      return t.slice(0, i + 1);
    }
  }
  return t;
}

/** A paragraph that is one run of emphasis, `*text*`, as the generator writes LAPACK's type line: its text, or null. */
function emphasisOnly(raw) {
  const m = /^\*(?!\*)([\s\S]*[^\\\s*])\*$/.exec(raw.trim());
  return m && !/(?:^|[^\\])\*/.test(m[1]) ? m[1] : null;
}

/**
 * The first sentence of an argument's doc, as withFortran's search plugin takes it (fumadocs/compose.js): from its
 * first block of text, a paragraph, a list item, a quote, a heading or a code block's first line, in order; a paragraph
 * in italics as its text. A first paragraph that is the line in italics the generator writes for LAPACK's "X is DOUBLE
 * PRECISION array, dimension (N)" is passed over, and taken only when nothing follows it. '' for an argument without a
 * doc.
 * @param {string} name
 * @param {Array<{ kind: string, content: string, raw?: string }>} blocks
 */
function argSentence(name, blocks) {
  const typeLine = name ? new RegExp(`^\\s*${name.replace(/[^\w]/g, '\\$&')}\\s+is\\s`, 'i') : null;
  let skipped = '';
  for (const [k, b] of blocks.entries()) {
    const inner = b.kind === 'paragraph' ? emphasisOnly(b.raw) : null;
    const text = inner === null ? b.content : contentOf(inner);
    if (k === 0 && inner !== null && typeLine?.test(text)) {
      skipped = firstSentence(text);
      continue;
    }
    return firstSentence(text);
  }
  return skipped;
}

/** The name a JSX tag's attributes give: name="…" or name={"…"}. */
function nameAttr(attrs) {
  const m = /\sname=(?:"([^"]*)"|\{("(?:[^"\\]|\\.)*")\})/.exec(attrs);
  if (!m) return '';
  if (m[1] !== undefined) return m[1];
  try {
    return JSON.parse(m[2]);
  } catch {
    return '';
  }
}

/**
 * The records of a run of Markdown lines (a page's body, or an argument's doc): `heading` records and `text` records,
 * each `{ content, anchor }` (the anchor of the heading it stands under, '' before the first), and the FortranArg rows
 * of the argument tables as `args` (`{ name, doc: records of its doc, anchor }`). `blocks` are its blocks of text in
 * order, as the search plugin reads an argument's doc for its first sentence: each paragraph, list item and quote
 * (`paragraph`, with its Markdown as `raw`), heading, and code block (`code`: its first line); not tables or maths.
 */
function scan(lines, anchor = '') {
  const out = { headings: [], text: [], args: [], blocks: [] };
  let para = [];
  const flush = () => {
    if (!para.length) return;
    const raw = para.join('\n');
    const content = contentOf(raw);
    if (content) {
      out.text.push({ content, anchor });
      out.blocks.push({ kind: 'paragraph', content, raw });
    }
    para = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim()) {
      flush();
      continue;
    }
    const fence = FENCE.exec(line);
    if (fence && !(fence[1][0] === '`' && fence[2].includes('`'))) {
      flush();
      const close = new RegExp(`^ {0,3}\\${fence[1][0]}{${fence[1].length},}\\s*$`);
      let first = '';
      while (i + 1 < lines.length && !close.test(lines[i + 1])) {
        i++;
        if (!first && lines[i].trim()) first = lines[i];
      }
      i++;
      // a code block gives no record, but its first line is a block of text for an argument's first sentence
      if (first) out.blocks.push({ kind: 'code', content: first.replace(/\s+/g, ' ').trim() });
      continue;
    }
    if (line.trim() === '$$') {
      flush();
      while (i + 1 < lines.length && lines[i + 1].trim() !== '$$') i++;
      i++;
      continue;
    }
    if (EXPRESSION.test(line) && !para.length) {
      // an expression of its own (a comment, a card's text): remark-structure records none
      continue;
    }
    const tag = tagLine(line);
    if (tag) {
      flush();
      const { closing, name, attrs, selfClosing } = tag;
      if (closing) continue;
      if (SILENT.has(name)) {
        if (!selfClosing) i = closeOf(lines, i, name);
        continue;
      }
      if (name === 'FortranArg') {
        if (selfClosing) {
          out.args.push({ name: nameAttr(attrs), doc: { headings: [], text: [], args: [], blocks: [] }, anchor });
          continue;
        }
        const end = closeOf(lines, i, name);
        out.args.push({ name: nameAttr(attrs), doc: scan(lines.slice(i + 1, end), anchor), anchor });
        i = end;
        continue;
      }
      // another element (FortranArgs, Cards, Card, Callout, …): its children are read as they come
      continue;
    }
    const h = HEADING.exec(line);
    if (h) {
      flush();
      const id = HEADING_ID.exec(h[2]);
      const content = contentOf(h[2].replace(HEADING_ID, ''));
      anchor = id ? id[1] : content.toLowerCase().replace(/[^\w]+/g, '-');
      if (content) {
        out.headings.push({ content, anchor });
        out.blocks.push({ kind: 'heading', content });
      }
      continue;
    }
    if (ROW.test(line) && DELIMITER.test(lines[i + 1] ?? '')) {
      // a table: a record per row after its header, which fumadocs writes as a table of the header and the row
      flush();
      const head = `${line.trim()}\n${lines[i + 1].trim()}`;
      for (i += 2; i < lines.length && ROW.test(lines[i]); i++) {
        const content = contentOf(`${head}\n${lines[i].trim()}`);
        if (content) out.text.push({ content, anchor });
      }
      i--;
      continue;
    }
    // a list item is a record of its own, as a quote is
    if (ITEM.test(line) || (QUOTE.test(line) && !QUOTE.test(lines[i - 1] ?? ''))) flush();
    para.push(ITEM.test(line) ? line.replace(ITEM, '') : line);
  }
  flush();
  return out;
}

/** The line that closes the element `name` opened at lines[at], counting elements of that name nested in it. */
function closeOf(lines, at, name) {
  let depth = 0;
  for (let i = at; i < lines.length; i++) {
    const tag = tagLine(lines[i]);
    if (!tag || tag.name !== name) continue;
    if (!tag.closing) depth += tag.selfClosing ? 0 : 1;
    else if (--depth <= 0) return i;
  }
  return lines.length - 1;
}

/**
 * The records a generated page gives the search index, by kind: its title and description (`page`), its headings,
 * its doc text outside the components (`text`), the arguments level's line per documented argument, `<name>: <first
 * sentence of its doc>` (`arguments`), and the full level's records of the arguments' docs (`components`). Each is
 * `{ content, anchor }`.
 * @param {{ title?: string, description?: string, mdx: string }} page the page's MDX, its front matter or only its body
 */
export function pageRecords(page) {
  const body = page.mdx.replace(/^---\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/, '');
  const found = scan(body.split(/\r?\n/));
  const pageOwn = [page.title, page.description].filter(Boolean).map((content) => ({ content, anchor: '' }));
  const all = (r) => [...r.text, ...r.headings, ...r.args.flatMap((a) => all(a.doc))];
  return {
    page: pageOwn,
    headings: found.headings,
    text: found.text,
    // as withFortran's search plugin records them: an argument without a doc gives none
    arguments: found.args.flatMap((a) => {
      const first = argSentence(a.name, a.doc.blocks);
      return first ? [{ content: a.name ? `${a.name}: ${first}` : first, anchor: a.anchor }] : [];
    }),
    components: found.args.flatMap((a) => all(a.doc)),
  };
}

/**
 * The projected bytes of the search index of a reference's pages at each level, as fumadocs' static index would hold
 * their records (INDEX_COST), and the records' count.
 * @param {Array<{ url: string, title?: string, description?: string, mdx: string }>} pages
 * @returns {{ full: number, arguments: number, entities: number, records: { full: number, arguments: number,
 *   entities: number } }}
 */
export function projectSearch(pages) {
  const out = { full: 0, arguments: 0, entities: 0, records: { full: 0, arguments: 0, entities: 0 } };
  for (const p of pages) {
    const records = pageRecords(p);
    const url = bytes(p.url ?? '');
    // each record once: the levels share their headings and doc text
    const price = (list) => list.reduce((n, r) => n + INDEX_COST.record + INDEX_COST.content * bytes(r.content)
      + INDEX_COST.url * (url + (r.anchor ? url + 1 + bytes(r.anchor) : url)), 0);
    const shared = [...records.page, ...records.headings, ...records.text];
    const base = price(shared) + INDEX_COST.heading * records.headings.length;
    out.full += base + price(records.components);
    out.arguments += base + price(records.arguments);
    out.entities += base;
    out.records.full += shared.length + records.components.length;
    out.records.arguments += shared.length + records.arguments.length;
    out.records.entities += shared.length;
  }
  for (const level of SEARCH_LEVELS) out[level] = Math.round(INDEX_COST.index + out[level]);
  return out;
}

/**
 * The level of `search` when it names one (full, arguments, entities); for `auto` (and when it is not given) the
 * richest level whose projected index is at most `budget` bytes, or entities when none is.
 * @param {{ full: number, arguments: number, entities: number }} projection
 * @param {'auto' | 'full' | 'arguments' | 'entities'} [search]
 * @param {number} [budget]
 * @returns {'full' | 'arguments' | 'entities'}
 */
export function chooseLevel(projection, search = 'auto', budget = SEARCH_BUDGET) {
  checkLevel(search);
  if (search !== 'auto') return search;
  return SEARCH_LEVELS.find((level) => projection[level] <= budget) ?? 'entities';
}

/**
 * The search level of a reference's pages: `search` when it names a level, else the richest within `budget`, with
 * the projection it was chosen by (null when a level was given, which needs none).
 * @param {Array<{ url: string, title?: string, description?: string, mdx: string }>} pages
 * @param {'auto' | 'full' | 'arguments' | 'entities'} [search]
 * @param {number} [budget]
 * @returns {{ level: 'full' | 'arguments' | 'entities', projection: ReturnType<typeof projectSearch> | null }}
 */
export function searchLevel(pages, search = 'auto', budget = SEARCH_BUDGET) {
  checkLevel(search);
  if (search !== 'auto') return { level: search, projection: null };
  const projection = projectSearch(pages);
  return { level: chooseLevel(projection, 'auto', budget), projection };
}

/** A number of bytes in MB (1,000,000 bytes), to two significant digits: 9.8, 12, 0.031. */
const megabytes = (bytes) => String(Number((bytes / 1e6).toPrecision(2)));

/**
 * generate's line about the search level that `auto` chose: `search: arguments (9.8 MB of index projected)`. When the
 * leanest level's projected index is over `budget`, as auto takes it when no level is within, it says so: `search:
 * entities (24 MB of index projected; no level is within 8 MB)`. Without the projected bytes, the level alone.
 * @param {{ level: string, bytes?: number | null }} search
 * @param {number} [budget]
 * @returns {string}
 */
export function searchLine({ level, bytes }, budget = SEARCH_BUDGET) {
  if (typeof bytes !== 'number') return `search: ${level}`;
  const over = level === SEARCH_LEVELS.at(-1) && bytes > budget ? `; no level is within ${megabytes(budget)} MB` : '';
  return `search: ${level} (${megabytes(bytes)} MB of index projected${over})`;
}

function checkLevel(search) {
  if (search !== 'auto' && !SEARCH_LEVELS.includes(search)) {
    throw new TypeError(`search takes auto, full, arguments or entities, not ${JSON.stringify(search)}`);
  }
}
