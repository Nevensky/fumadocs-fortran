// How Markdown reads the lines of a doc: how far in one stands, the list items, the fence and the code spans it opens,
// and which lines are code. A list marker and a fence count at any indentation, as in MDX, which has no indented code;
// that is read as Python-Markdown reads it, which FORD uses.

/** The line with the tabs at its start as spaces, each to the next multiple of 4. */
export const detab = (l) => l.replace(/^[ \t]+/, (ws) => {
  let n = 0;
  for (const c of ws) n = c === '\t' ? n + 4 - (n % 4) : n + 1;
  return ' '.repeat(n);
});

/** How far in the line's text stands, in columns. */
export const columns = (l) => {
  const d = detab(l);
  return d.length - d.trimStart().length;
};

/** A list item, or the definition of a footnote, whose text goes on 4 columns in as an item's does in its column. */
export const LIST_ITEM = /^\s*(?:(?:[-*+]|\d{1,9}[.)])(?:\s|$)|\[\^[^\]\s]+\]:)/;

/** What is no list item right below a line of text, but more of the text: no text of its own, or a number after 1. */
export const NO_ITEM = /^\s*(?:(?:[-*+]|\d{1,9}[.)])\s*$|(?!1[.)])\d{1,9}[.)]\s)/;

/** A rule, which Markdown reads before a list item: `- - -`, `***`. */
export const RULE = /^\s*([-*_])[ \t]*(?:\1[ \t]*){2,}$/;

/** What makes the line above it a heading. */
export const UNDERLINE = /^\s*(=+|-+)\s*$/;

/** A heading of Markdown: its marks, and its text with the blanks before it. Two marks or more need none: `##NAME`. */
export const HEADING = /^(?:[ \t]*(?=#{1,6}(?:[ \t]|$))|(?=#{2,6}[^\s#]))(#{1,6})(.*)$/;

/** An HTML heading that opens a line: its depth, its text and what follows its end tag. */
export const HTML_HEADING = /^[ \t]*<h([1-6])(?:\s[^<>]*)?>(.*?)<\/h\1\s*>(.*)$/i;

/**
 * Where the text starts of each list item that a line opens (one a marker: `- 1. text` opens two): past the marker and
 * the blanks after it (a tab to the next multiple of 4); for an item with no text, one column past its marker; and for
 * a footnote, 4.
 */
export const textColumns = (line) => {
  if (/^\s*\[\^/.test(line)) return [4];
  const out = [];
  let n = 0;
  for (let rest = line, m; (m = /^([ \t]*)([-*+]|\d{1,9}[.)])([ \t]+|$)/.exec(rest)); rest = rest.slice(m[0].length)) {
    for (const c of m[1]) n = c === '\t' ? n + 4 - (n % 4) : n + 1;
    n += m[2].length;
    if (m[0].length === rest.length) {
      out.push(n + 1);
      break;
    }
    for (const c of m[3]) n = c === '\t' ? n + 4 - (n % 4) : n + 1;
    out.push(n);
  }
  return out;
};

/**
 * Text that starts a line only because a block before it on its line was broken off it: what Markdown or MDX would
 * read there as a list item, a heading, a quote, a rule, a fence or a module statement stays text.
 */
export const textStart = (s) => s.replace(
  /^(?:(import|export)\b|(\d{1,9})(?=[.)](?:\s|$))|(?=~{3}|#{1,6}(?:\s|$)|[-*+](?:\s|$)|>|([-*_=])[ \t]*(?:\3[ \t]*)*$))/,
  (m, word, number) => (word ? `&#${word.charCodeAt(0)};${word.slice(1)}` : `${number ?? ''}\\`),
);

const FENCE = /^((?:[ \t]*(?:[-*+]|\d{1,9}[.)])(?=[ \t]))*[ \t]*)(`{3,}|~{3,})(.*)$/;

/**
 * The fence that a line opens, or null: what stands before it (blanks, and the markers of the list items that open on
 * its line), its marks, what follows them, and the pattern of the line that closes it. What follows backticks holds no
 * backtick, so a line that opens with inline ```code``` is text, and so is a title between tildes, ~~~ Title ~~~; but
 * a title after the language can have them, as in ~~~text title="a ~~~ b".
 */
export function fenceOf(line) {
  const [, before, marks, info] = FENCE.exec(line) ?? [];
  if (!marks || (marks[0] === '`' ? /`/ : /~{3}\s*$/).test(info)) return null;
  return { before, marks, info, close: new RegExp(`^\\s*${marks[0]}{${marks.length},}\\s*$`) };
}

/**
 * The fence that opens at lines[i], as fenceOf gives it, with `end`, the line that closes it: -1 where none does. On
 * the line of a list item's marker, marks that no line closes in the item are text: the next item ends it, and so does
 * a line that is not right of the marker after a blank one.
 */
export function fenceAt(lines, i) {
  const fence = fenceOf(lines[i]);
  if (!fence) return null;
  const listed = fence.before.trim() !== '';
  for (let k = i + 1; k < lines.length; k++) {
    if (listed && lines[k].trim() && columns(lines[k]) <= columns(lines[i])
      && (LIST_ITEM.test(lines[k]) || !lines[k - 1].trim())) break;
    if (fence.close.test(lines[k])) return { ...fence, end: k };
  }
  return listed ? null : { ...fence, end: -1 };
}

/** Which lines stand in fenced code, its marks included: the only code of a page, as MDX has no indented code. */
export function fencedLines(lines) {
  const fenced = new Array(lines.length).fill(false);
  for (let i = 0; i < lines.length; i++) {
    const fence = fenceAt(lines, i);
    if (!fence) continue;
    const end = fence.end < 0 ? lines.length : fence.end + 1;
    fenced.fill(true, i, end);
    i = end - 1;
  }
  return fenced;
}

const BLOCKS = 'blockquote|caption|center|colgroup|dd|div|dl|dt|li|ol|table|tbody|td|tfoot|th|thead|tr|ul';
const BLOCK_TAG = new RegExp(`<(/?)(${BLOCKS})(?=[\\s/>])[^<>]*>`, 'gi');
const ELEMENT = new RegExp(`<(/?)(p|${BLOCKS})(?=[\\s/>])[^<>]*>`, 'gi');

/** A <pre> block that opens on a line: what stands before it, as in fenceOf, and the text after its tag. */
export const PRE = /^((?:\s*(?:[-*+]|\d{1,9}[.)])(?=\s))*\s*)<pre(?:\s[^>]*)?>(.*)$/i;
/** The last line with the end tag of a <pre> block, below which none closes; -1 for none. */
export const lastPre = (lines) => lines.findLastIndex((l) => /<\/pre\s*>/i.test(l));

// whether the text from line[from] to line[to] ends a block element of HTML that opened before it on the line
function leaves(line, from, to) {
  if (!line.slice(from, to).includes('</')) return false;
  const open = [];
  for (const m of line.slice(0, to).matchAll(ELEMENT)) {
    const name = m[2].toLowerCase();
    if (!m[1]) open.push([name, m.index]);
    else {
      const k = open.findLastIndex((e) => e[0] === name);
      if (k < 0) continue;
      if (m.index >= from && open[k][1] < from) return true;
      open.length = k;
    }
  }
  return false;
}

/**
 * The end of the code span that opens at line[k], a backtick: past the next run of as many backticks, or -1 when none
 * closes it in the element of HTML it stands in, as in <td>`a'</td><td>`b'</td>.
 */
export function spanEnd(line, k) {
  let j = k;
  while (line[j] === '`') j++;
  const run = j - k;
  for (let p = line.indexOf('`', j); p >= 0; p = line.indexOf('`', p)) {
    const at = p;
    while (line[p] === '`') p++;
    if (p - at === run) return leaves(line, j, at) ? -1 : p;
  }
  return -1;
}

/** The mark that a FORD note leaves where it stands, on a line of its own; the text below one is no indented code. */
export const NOTE_PLACE = /^\s*(\uE052\d+\uE053)\s*$/;

/** A line that holds display maths (./math-spans.js) and nothing else: maths however far in it stands, never code. */
export const DISPLAY_LINE = /^[ \t]*\uE002\d+\uE003[ \t]*$/;

/** The [start, end) ranges of the code spans of a line. */
export function codeSpans(line) {
  const spans = [];
  for (let k = 0; k < line.length;) {
    if (line[k] !== '`') {
      k += line[k] === '\\' ? 2 : 1;
      continue;
    }
    const end = spanEnd(line, k);
    if (end >= 0) {
      spans.push([k, end]);
      k = end;
    } else while (line[k] === '`') k++;
  }
  return spans;
}
/** Whether a place is in one of the ranges, which are in order. */
export function inSpan(spans, at) {
  let k = 0;
  for (let end = spans.length; k < end;) {
    const mid = (k + end) >> 1;
    if (spans[mid][1] <= at) k = mid + 1;
    else end = mid;
  }
  return k < spans.length && spans[k][0] <= at;
}

/** A line with the backticks that open no code escaped, so that they pair with none put into it. */
export function escapeTicks(line) {
  if (!line.includes('`') || fenceOf(line)) return line;
  const spans = codeSpans(line);
  return line.replace(/\\.|`+/g, (m, at) => (m[0] === '\\' || inSpan(spans, at) ? m : m.replace(/`/g, '\\`')));
}

// those whose end tag no sibling's start tag stands for
const HOLDERS = /^(blockquote|center|div|dl|ol|table|ul)$/;

/**
 * The tags of block elements on a line, outside its code: where each starts, its `name`, whether it is an end tag
 * (`close`), and whether its element is a list, a table or a box (`holds`), not an item, a row or a cell of one.
 */
export function blockTags(line) {
  if (!line.includes('<')) return [];
  const spans = codeSpans(line);
  return [...line.matchAll(BLOCK_TAG)].filter((m) => !inSpan(spans, m.index))
    .map((m) => ({ at: m.index, close: !!m[1], name: m[2].toLowerCase(), holds: HOLDERS.test(m[2].toLowerCase()) }));
}

/**
 * The block elements of HTML that are open while a doc's lines are read, one after the other: a line in an element
 * whose end tag comes later is no indented code, however far in it stands, as Markdown leaves the element as it is. One
 * opens at the start of a line; `a <table> of` names a tag in a text.
 */
export function openBlocks(lines) {
  const tags = lines.map((line) => {
    const list = blockTags(line);
    list.named = list.length > 0 && !/^(?:\s*(?:[-*+]|\d{1,9}[.)])(?=\s))*\s*$/.test(line.slice(0, list[0].at));
    return list;
  });
  const ends = new Map(); // the last line with an end tag of a name
  tags.forEach((list, i) => list.forEach((t) => { if (t.close) ends.set(t.name, i); }));
  const open = [];
  return {
    /** Takes line i. */
    read(i) {
      for (const { close, name, holds } of open.length || !tags[i].named ? tags[i] : []) {
        // its end tag, or a sibling's start tag, closes an element and all in it
        let k = open.length - 1;
        while (k >= 0 && open[k] !== name && (close || !HOLDERS.test(open[k]))) k--;
        if (k >= 0 && open[k] === name && (close || !holds)) open.length = k;
        if (!close) open.push(name);
      }
    },
    /** Whether line i is in an open element. */
    holds: (i) => open.some((name) => ends.get(name) >= i),
    /** Whether line i holds end tags alone, of elements that are not open: they are left off. */
    stray: (i) => tags[i].length > 0 && !lines[i].replace(BLOCK_TAG, '').trim()
      && tags[i].every((t) => t.close && !open.includes(t.name)),
  };
}

/**
 * The line with the end tag of the <pre> block that opens at lines[i], or of the last of those that open right behind
 * the one before them; -1 for no such block.
 */
function preEnd(lines, i) {
  let rest = PRE.exec(lines[i])?.[2];
  let end = -1;
  for (let k = i; rest !== undefined; rest = lines[++k]) {
    for (let m; (m = /<\/pre\s*>[ \t]*(.*)$/i.exec(rest)); rest = PRE.exec(m[1])[2]) {
      end = k;
      if (!PRE.test(m[1])) return end;
    }
  }
  return end;
}

/** The last line of the fence (its first, where nothing closes it) or the <pre> block that opens at lines[i], or -1. */
export function codeEnd(lines, i) {
  const fence = fenceAt(lines, i);
  return fence ? Math.max(fence.end, i) : preEnd(lines, i);
}

const NEVER_CODE = (line) => NOTE_PLACE.test(line) || DISPLAY_LINE.test(line);

/**
 * Which lines are code, as Markdown (Python-Markdown, which FORD uses) reads them: a fence or a <pre> block that closes
 * (a stray ``` hides nothing), and indented code, 4 columns past the list level and outside the block elements of HTML,
 * after a blank line, a heading, a rule or a block of code. With `pre: false`, the lines of a <pre> block are not; an
 * array `below` gets for each of them how far in a text below the block stands, in its list item but not as code.
 */
export function codeLines(lines, { pre = true, below } = {}) {
  const code = new Array(lines.length).fill(false);
  const html = openBlocks(lines);
  const last = pre ? lastPre(lines) : -1;
  let depth = 0;
  let starts = true; // whether a block starts at the line, as after a blank one
  let para = 0; // the lines of the paragraph above it: an underline makes one line a heading
  let from = -1; // how far in the paragraph's text stands, or that of the list item it goes on with
  let within = false; // whether the line above ends a block of code in a list item
  const level = (line, ind, blank) => {
    const item = LIST_ITEM.test(line) && !RULE.test(line)
      && !(para && NO_ITEM.test(line) && (!depth || ind >= from));
    if (item && ind < 4 * depth + 4) depth = Math.floor(ind / 4) + 1;
    // text right below code in an item is in the item, where it stands right of the marker
    else if (blank) depth = Math.min(depth, Math[within ? 'ceil' : 'floor'](ind / 4));
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const blank = starts;
    const ind = columns(line);
    const coded = line.trim() !== '' && blank && ind >= 4 * depth + 4 && !html.holds(i) && !NEVER_CODE(line);
    const listed = coded && LIST_ITEM.test(line);
    const fence = listed ? null : fenceAt(lines, i);
    const end = fence ? fence.end : i <= last && !listed ? preEnd(lines, i) : -1;
    if (end >= 0) {
      if (!coded) level(line, ind, blank);
      code.fill(true, i, end + 1);
      if (!fence) below?.fill(Math.min(textColumns(line).at(-1) ?? ind, 4 * depth + 3), i, end + 1);
      i = end;
      starts = true;
      para = 0;
      within = ind > 0 || LIST_ITEM.test(line);
      continue;
    }
    if (coded) {
      const cut = 4 * depth + 4;
      const inCode = (l) => l !== undefined && l.trim() !== '' && columns(l) >= cut && !NEVER_CODE(l);
      for (; i < lines.length && (inCode(lines[i]) || (!lines[i].trim() && inCode(lines[i + 1]))); i++) {
        code[i] = !!lines[i].trim();
      }
      i--;
      starts = !lines[i].trim();
      para = 0;
      continue;
    }
    if (line.trim()) level(line, ind, blank);
    within = false;
    html.read(i);
    starts = !line.trim() || HEADING.test(line) || RULE.test(line) || HTML_HEADING.exec(line)?.[3].trim() === ''
      || (para === 1 && UNDERLINE.test(line));
    if (starts || NOTE_PLACE.test(line)) from = -1;
    else if (LIST_ITEM.test(line)) from = textColumns(line).at(-1);
    else if (from < 0) from = ind;
    para = starts || LIST_ITEM.test(line) || NOTE_PLACE.test(line) ? 0 : para + 1;
  }
  return code;
}

// a line that no paragraph holds: a blank one, a heading or its underline, a table's row, the place of a note
const alone = (l) => /^\s*(?:$|\||\uE052)/.test(l) || HEADING.test(l) || UNDERLINE.test(l) || RULE.test(l);
// a line that starts a paragraph of its own: a list item, a footnote, a quote, one of FORD's notes
const STARTS = /^\s*(?:[-*+]\s|\d{1,9}[.)]\s|\[\^[^\]\s]+\]:|>|@(?:end)?(?:note|warning|todo|bug|history)\b)/i;
// where the code of a fence that nothing closes ends: at a marker of FORD's notes, or the place of one
const NOTE_MARK = /^\s*(?:@(?:end)?(?:note|warning|todo|bug|history)\b|\uE052)/i;
// a line that goes on with the paragraph above it
const goesOn = (l) => !alone(l) && !STARTS.test(l) && !blockTags(l).length;
/** The row of hyphens below the head of a table. */
export const TABLE_DELIM = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;

/** Where a code span ends at the latest that opens on the line of a text at `from`: the end of the line's paragraph. */
export function spanRoom(text, from) {
  const lineAt = (at) => text.slice(at, (text.indexOf('\n', at) + 1 || text.length + 1) - 1);
  let end = from + lineAt(from).length;
  let next = lineAt(end + 1);
  if (alone(lineAt(from)) || next.includes('|')) return end;
  // the head of a table is no part of the paragraph above it
  for (let after; goesOn(next); next = after) {
    after = lineAt(end + next.length + 2);
    if (after.includes('|') && TABLE_DELIM.test(after)) break;
    end += 1 + next.length;
  }
  return end;
}

const INLINE_TAG = new RegExp('<(/?)(a|abbr|b|cite|code|del|dfn|em|i|ins|kbd|mark|q|s|samp|small|span|strike|strong|sub'
  + '|sup|tt|u|var)(?=[\\s/>])[^<>]*>', 'gi');
// a line of nothing but tags, after the markers of its list items: MDX takes it for a block
const TAGS_ALONE = /^(?:(?:[-*+]|\d{1,9}[.)])\s+)*(?:<\/?[a-z][^<>]*>\s*)+$/i;

/**
 * The parts of a paragraph that stand on one line, as [start, end) ranges of its joined lines: its code spans, the tags
 * of inline HTML, and its elements with a tag on a line of nothing but tags.
 */
function oneLiners(texts) {
  const all = texts.join(' ');
  const spans = codeSpans(all);
  if (!texts.some((t) => TAGS_ALONE.test(t) || /<[^<>]*$/.test(t))) return spans;
  const lone = [];
  let at = 0;
  for (const t of texts) {
    if (TAGS_ALONE.test(t)) lone.push([at, at + t.length]);
    at += t.length + 1;
  }
  const open = [];
  const elements = [];
  for (const m of all.matchAll(INLINE_TAG)) {
    if (inSpan(spans, m.index)) continue;
    elements.push([m.index, m.index + m[0].length]);
    const name = m[2].toLowerCase();
    if (!m[1]) {
      open.push([name, m.index]);
      continue;
    }
    const k = open.findLastIndex((e) => e[0] === name);
    if (k < 0) continue;
    if (inSpan(lone, open[k][1]) || inSpan(lone, m.index)) elements.push([open[k][1], m.index + m[0].length]);
    open.length = k;
  }
  return [...spans, ...elements].sort((a, b) => a[0] - b[0]);
}

/** What stands before the text of a line: its indentation, or the marks of a quote. */
const lead = (l) => /^\s*(?:>[ \t]?)*/.exec(l)[0];
const depthOf = (l) => lead(l).replace(/[^>]/g, '').length;

const AFTER_PRE = /^(.*?<\/pre\s*>)[ \t]*(\S.*)$/i;
// the lines, with what follows the end tag of a <pre> block on a line of its own: FORD reads it as a block of its own
function breakPre(lines) {
  if (!lines.some((l) => AFTER_PRE.test(l))) return lines;
  const below = new Array(lines.length);
  codeLines(lines, { below });
  return lines.flatMap((line, i) => {
    const out = [];
    let rest = line;
    // the block that ends on the line, and those that open and end behind it
    for (let m; below[i] !== undefined && (!out.length || PRE.test(rest)) && (m = AFTER_PRE.exec(rest));) {
      out.push(m[1]);
      rest = ' '.repeat(below[i]) + m[2];
    }
    return [...out, rest];
  });
}

// a line that ends within the address of a link, a line with nothing but more of it, and the end of one
const ADDRESS = /(?:(?<!\\)\]\([ \t]*|\b(?:href|src)\s*=\s*["'])[^\s()<>"'`]+$/i;
const MORE_ADDRESS = /^[^\s()<>"'`]+$/;
const ADDRESS_END = /^[^\s()<>"'`]+(?=[ \t]*\)|[ \t]*["'])/;

/**
 * The lines, with the address of a link that goes over several of them on one, as FORD makes the link and a browser
 * drops the line's end in it; `origins`, a number for each line, are those of the lines returned. The address stays as
 * written on a line with a backtick that pairs with none there: code may open at it.
 */
export function joinAddresses(written, origins = []) {
  if (!written.some((l) => ADDRESS.test(l))) return { lines: written, origins };
  const code = codeLines(written);
  const lines = [];
  const from = [];
  let table = false;
  for (let i = 0, next; i < written.length; i = next) {
    let line = written[i];
    next = i + 1;
    table = line.trim() !== '' && (table || (line.includes('|') && TABLE_DELIM.test(written[next] ?? '')));
    // a further line of the paragraph, without the marks of its quote, which it may leave out
    const text = (k) => (k < written.length && !code[k] && depthOf(written[k]) <= depthOf(line)
      ? written[k].slice(lead(written[k]).length).trim() : '');
    while (!code[i] && !table && ADDRESS.test(line) && escapeTicks(line) === line) {
      let end = next;
      while (MORE_ADDRESS.test(text(end))) end++;
      if (!ADDRESS_END.test(text(end))) break;
      for (; next <= end; next++) line += text(next);
    }
    lines.push(line);
    from.push(origins[i]);
  }
  return { lines, origins: from };
}

/**
 * The lines, with each code span that goes over several of them put on one, a blank for each line's end: what makes a
 * doc safe reads it line by line. So is an HTML tag within the text, and an element with a tag on a line of its own,
 * which MDX would take for a block. A span or an element ends with its paragraph. What follows a <pre> block goes on a
 * line of its own.
 */
export function joinSpans(written) {
  if (!written.some((l) => /[`<]/.test(l))) return written;
  const lines = breakPre(written);
  const code = codeLines(lines);
  const out = [];
  let table = false;
  for (let i = 0, j; i < lines.length; i = j) {
    j = i + 1;
    table = lines[i].trim() !== '' && (table || (lines[i].includes('|') && TABLE_DELIM.test(lines[j] ?? '')));
    // a quote's text without its marks, where a fence is text, as FORD reads it; a further line may leave them out
    const depth = depthOf(lines[i]);
    const quoted = (l) => l.slice(lead(l).length);
    if (code[i] || table || alone(depth ? quoted(lines[i]) : lines[i])) {
      out.push(lines[i]);
      continue;
    }
    // a page shows what is below a fence that nothing closes as code
    if (!depth && fenceAt(lines, i)) {
      while (j < lines.length && !NOTE_MARK.test(lines[j])) j++;
      out.push(...lines.slice(i, j));
      continue;
    }
    const on = (l) => (depthOf(l) ? depthOf(l) === depth && goesOn(quoted(l)) : goesOn(l) && (depth || !fenceOf(l)));
    while (j < lines.length && !code[j] && on(lines[j])) j++;
    // the paragraph's lines in one, what goes over a line's end keeping the next line on it
    const texts = lines.slice(i, j).map((l) => quoted(l).trim());
    const all = texts.join(' ');
    const spans = oneLiners(texts);
    let at = 0;
    let s = 0;
    for (let n = 0; n < texts.length; n++) {
      const first = n;
      let end = at + texts[n].length;
      for (; s < spans.length && spans[s][0] < end; s++) while (spans[s][1] > end) end += texts[++n].length + 1;
      out.push(n === first ? lines[i + n] : lead(lines[i + first]) + all.slice(at, end));
      at = end + 1;
    }
  }
  return out;
}
