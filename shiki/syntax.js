// The directive and fypp grammars for a highlighter that takes no TextMate grammars: Highlights, which fumadocs 17 has
// in Shiki's place. Its own Fortran lexers colour the code; transformerFortranSyntax colours the lines and parts that
// they leave whole or misread, by the package's two grammars and in the theme's colours. Nothing of fumadocs, Shiki or
// Highlights is imported: the transformer is one of Shiki's, whose `tokens` hook gets a block's tokens, and uses its
// context's options and codeToTokens(). Where one of those is missing or gives something else, a block keeps the
// tokens its highlighter made: the site's build goes on.
import { free, fixed, directives, fypp } from './grammars.js';

const FIXED_IDS = new Set([fixed.name, ...fixed.aliases]);
const FREE_IDS = new Set([free.name, ...free.aliases]);
/** Whether a fence name is Fortran in fixed form, and in either form: in any letter case, as Highlights takes them. */
export const isFixedForm = (lang) => FIXED_IDS.has(String(lang).toLowerCase());
export const isFortran = (lang) => FREE_IDS.has(String(lang).toLowerCase()) || isFixedForm(lang);

/** The values of the `engine` option of fumadocs 16's rehypeCode, Shiki's regex engines; 17's has no such option. */
export const SHIKI_ENGINES = new Set(['js', 'oniguruma']);

/** Throws for a fixed-form line length that is neither a positive integer nor false. */
export function checkLineLength(fixedLineLength) {
  if (fixedLineLength !== false && !(Number.isInteger(fixedLineLength) && fixedLineLength > 0)) {
    throw new TypeError(`fixedLineLength must be a positive integer or false, not ${fixedLineLength}`);
  }
}

/** Where the line's comment starts, or -1: the first ! outside a string, or a comment line in fixed form. */
export function commentStart(line, fixedForm) {
  if (fixedForm && /^[cC*dD!]/.test(line)) return 0;
  let quote = '';
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quote) {
      if (c === quote) quote = line[i + 1] === quote ? (i++, quote) : '';
    } else if (c === "'" || c === '"') quote = c;
    else if (c === '!' && !(fixedForm && i === 5)) return i; // column 6 marks a continuation in fixed form
  }
  return -1;
}

// ---------------------------------------------------------------- the two grammars, line by line

// What directives and fypp use of TextMate's rules: match, or begin and end; captures; includes; a leading (?i); a
// leading \G, right after the open rule's begin; and \1 in an end, the begin's first group. A test compares the result
// with Shiki's scopes, so a rule that needs more fails there. Nothing is compiled before a line needs it, so that a
// site on Shiki pays nothing.
const GRAMMARS = { [directives.scopeName]: directives, [fypp.scopeName]: fypp };
const regexes = new Map();
const lists = new Map();

function regexOf(source) {
  if (!regexes.has(source)) {
    const [, i, g, rest] = /^(\(\?i\))?(\\G)?([^]*)$/.exec(source);
    regexes.set(source, new RegExp(rest, `dm${g ? 'y' : 'g'}${i ? 'i' : ''}`));
  }
  return regexes.get(source);
}

/** The rules of a list of patterns, those of its includes among them. */
function rulesOf(patterns, grammar) {
  if (!lists.has(patterns)) {
    lists.set(patterns, patterns.flatMap((rule) => {
      if (!rule.include) {
        const captures = rule.captures ?? rule.beginCaptures;
        return [{ ...rule, grammar, re: regexOf(rule.match ?? rule.begin), captures }];
      }
      const [scope, key] = rule.include.split('#');
      const from = scope ? GRAMMARS[scope] : grammar;
      const included = from.repository[key];
      return rulesOf(included.match || included.begin ? [included] : included.patterns, from);
    }));
  }
  return lists.get(patterns);
}

/**
 * The parts of a line that `rules` match, in order: [start, end, scope], the scope the innermost rule's or capture's
 * name; what no rule matches is left out. `open` are the rules still open from the line before; those open after this
 * one take their place.
 */
function scan(line, rules, open) {
  const text = `${line}\n`;
  const out = [];
  const put = (start, end, scope) => {
    if (scope && start < end) out.push([start, end, scope]);
  };
  // each rule's next match, which stays its next until the scan is past its start, so that no rule reads a long line
  // again and again
  const next = new Map();
  const search = (re, pos) => {
    let m = next.get(re);
    if (re.sticky || m === undefined || m?.index < pos) {
      re.lastIndex = pos;
      m = re.exec(text);
      next.set(re, m);
    }
    return m;
  };
  let pos = 0;
  let anchor = -1; // where \G matches: right after the begin of the rule opened last on this line
  while (pos <= line.length) {
    const top = open.at(-1);
    // the open rule's end, then the rules in order: the earliest match wins, and the first of those at one place. Only
    // an end may match nothing, as the scan would find such a match at the same place for ever
    let found = null;
    for (const rule of top?.rules ?? rules) {
      if (rule.re.sticky && pos !== anchor) continue;
      const m = search(rule.re, pos);
      if (!m || m.index > line.length || !(m[0] || rule.closes)) continue;
      if (!found || m.index < found.m.index) found = { m, rule };
    }
    if (!found) break;
    const { m, rule } = found;
    const end = m.index + m[0].length;
    put(pos, m.index, top?.scope);
    const scope = rule.name ?? top?.scope;
    // the captures follow one another in the two grammars, none inside another
    let at = m.index;
    for (const [n, { name }] of Object.entries(rule.captures ?? {})) {
      if (!m[n]) continue;
      const [from, to] = m.indices[n];
      put(at, from, scope);
      put(from, to, name);
      at = to;
    }
    put(at, end, scope);
    if (rule.closes) open.pop();
    else if (rule.begin) {
      const re = regexOf(rule.end.replace('\\1', () => m[1]?.replace(/\W/g, '\\$&') ?? ''));
      const closing = { re, captures: rule.endCaptures, closes: true };
      open.push({ scope, rules: [closing, ...(rule.patterns ? rulesOf(rule.patterns, rule.grammar) : [])] });
      anchor = end;
    }
    pos = end;
  }
  put(pos, line.length, open.at(-1)?.scope);
  return out;
}

// a line without any of these has nothing for the two grammars: every sentinel has a $ or an @, but IBM's
const SOMETHING = /[$@]|#[!:{]|ibm\*/i;

/**
 * The parts of a line that the grammars colour, in order: [start, end, scope]. `open` are fypp's rules still open from
 * the line before: a directive of fypp goes on over the lines that start with &.
 */
export function partsOf(line, fixedForm, { directives: withDirectives = true, fypp: withFypp = true }, open) {
  if (!open.length && !SOMETHING.test(line)) return [];
  const parts = withDirectives ? scan(line, rulesOf(directives.repository.lines.patterns, directives), []) : [];
  // a directive takes its line whole; a conditional line's sentinel leaves the code after it to fypp
  if (parts.at(-1)?.[1] === line.length) open.length = 0;
  else if (withFypp && !fixedForm) parts.push(...scan(line, rulesOf(fypp.patterns, fypp), open));
  return parts;
}

// ---------------------------------------------------------------- the lexer's text

/**
 * Where a row that starts in column `from` of a fixed-form line ends: after column 72 at most, and before a blank, a
 * comma or a ), so that no name is cut in two or from its (.
 */
function rowEnd(text, from, end) {
  const most = from + (from ? 66 : 72);
  if (most >= end) return end;
  const cut = /^[^]+(?=[\s,)])/.exec(text.slice(from, most + 1));
  return cut ? from + cut[0].length : most;
}

/**
 * What the lexer gets for a block, and what the grammars colour in it.
 *
 * `own[i]` are line i's parts, [start, end, scope, inline]. In the lexer's text they are blanks, so that a conditional
 * line (!$ and a blank) is code. fypp's inline forms are no blanks, which could take the look of a comment on the line
 * before: letters for ${…}$ and @{…}@, which join the name around them, and semicolons for #{…}#.
 *
 * `rows` are the text's lines, { i, from, skip, text }: what follows the first `skip` characters of `text` is line i
 * from column `from` on, in as many characters. The lexer ends a fixed-form line after column 72, so with another limit
 * a longer line is several rows, each a continuation line of the one before.
 */
function prepare(lines, fixedForm, options) {
  const { fixedLineLength: limit = 72 } = options;
  const rows = [];
  const own = [];
  const open = [];
  lines.forEach((line, i) => {
    const stop = fixedForm && limit ? Math.min(limit, line.length) : line.length;
    const parts = partsOf(line.slice(0, stop), fixedForm, options, open);
    own.push(parts);
    let text = '';
    let at = 0;
    let fill = ' ';
    for (const part of parts) {
      const [start, end, scope] = part;
      if (scope === 'punctuation.section.embedded.begin.fypp') fill = line[start] === '#' ? ';' : 'x';
      part.push(fill !== ' ');
      text += line.slice(at, start) + fill.repeat(end - start);
      at = end;
    }
    // a !$ that starts no directive is a comment, as is a debug line in fixed form
    text = (text + line.slice(at)).replaceAll('!$', '! ');
    if (fixedForm) text = text.replace(/^[dD]/, 'C');
    if (!fixedForm || limit === 72) {
      rows.push({ i, from: 0, skip: 0, text });
      return;
    }
    const comment = stop > 72 ? commentStart(text, true) : -1;
    const end = comment < 0 ? stop : Math.min(comment, stop);
    let from = 0;
    do {
      const to = rowEnd(text, from, end);
      rows.push({ i, from, skip: from ? 6 : 0, text: (from ? '     &' : '') + text.slice(from, to) });
      from = to;
    } while (from < end);
    if (end < line.length) parts.push([end, line.length, 'comment']);
  });
  return { rows, own };
}

// ---------------------------------------------------------------- colours

// The theme's colours come from the highlighter itself: a sample's tokens, by their text, say how a kind of token looks
const SAMPLE = "      call f(1, 'a') ! c\n      x = y + .true.\n#if a";
const LOOKS = {
  call: 'keyword', f: 'function', 1: 'number', "'a'": 'string', '! c': 'comment', x: 'name', '+': 'operator',
  '(': 'bracket', '.true.': 'constant', '#if a': 'sentinel', '#if': 'sentinel',
};
// what a scope of the two grammars is, the first that fits; any other is a name
const KINDS = [
  [/^keyword\.control\.directive/, 'sentinel'],
  [/^keyword\.(?:other|operator\.word)/, 'keyword'],
  [/^(?:entity|support\.function)/, 'function'],
  [/^string/, 'string'],
  [/^constant\.numeric/, 'number'],
  [/^constant/, 'constant'],
  [/^(?:comment|punctuation\.definition\.comment)/, 'comment'],
  [/^keyword\.operator/, 'operator'],
  [/^punctuation/, 'bracket'],
];
const kinds = new Map();
function kindOf(scope) {
  if (!kinds.has(scope)) kinds.set(scope, KINDS.find(([re]) => re.test(scope))?.[1] ?? 'name');
  return kinds.get(scope);
}

/** What a token looks like: the token without its text and place. */
const lookOf = ({ content, offset, ...look }) => look;

/** How each kind of token looks in the site's theme, by the highlighter's tokens of the sample. */
function looksOf(sample) {
  const looks = {};
  for (const token of sample.flat()) {
    const kind = LOOKS[token.content.trim()];
    if (!kind || looks[kind]) continue;
    const look = lookOf(token);
    // kinds that look the same share one object, so that their tokens join
    looks[kind] = Object.values(looks).find((other) => JSON.stringify(other) === JSON.stringify(look)) ?? look;
  }
  // some highlighters leave cpp lines plain
  if (!looks.sentinel || looks.sentinel === looks.name) looks.sentinel = looks.keyword;
  return looks;
}

// ---------------------------------------------------------------- the transformer

const textOf = (line) => line.map((token) => token.content).join('');

/** The tokens of a block with what the grammars colour in it, or undefined where the highlighter's are right. */
function recolour(context, tokens, options) {
  const { lang } = context.options;
  if (!isFortran(lang)) return undefined;
  // the lines as the highlighter's tokens have them, so that the new tokens hold the same text
  const lines = tokens.map(textOf);
  const { rows, own } = prepare(lines, isFixedForm(lang), options);
  if (own.every((parts) => !parts.length) && rows.every(({ i, text }) => text === lines[i])) return undefined;
  const lex = (text) => context.codeToTokens(text, { ...context.options, lang }).tokens;
  const lexed = lex(rows.map(({ text }) => text).join('\n'));
  // the places of its tokens are of no use when they are not those of the text it got
  if (lexed.length !== rows.length || rows.some(({ text }, k) => textOf(lexed[k]) !== text)) return undefined;

  // each character's look, one object for the characters of a token
  const looks = looksOf(lex(SAMPLE));
  const paint = lines.map((line) => new Array(line.length));
  rows.forEach(({ i, from, skip }, k) => {
    let at = from - skip;
    for (const token of lexed[k]) {
      const look = lookOf(token);
      for (const end = at + token.content.length; at < end; at++) if (at >= from) paint[i][at] = look;
    }
  });
  const plain = [looks.comment, looks.string].map((look) => look && JSON.stringify(look));
  own.forEach((parts, i) => {
    for (const [start, end, scope, inline] of parts) {
      const kind = kindOf(scope);
      // in a comment or a string, fypp's braces and names keep its colour
      const quiet = inline && (kind === 'name' || scope.includes('.embedded.'));
      if (quiet && plain.includes(JSON.stringify(paint[i][start]))) continue;
      paint[i].fill(looks[kind] ?? looks.name, start, end);
    }
  });

  return lines.map((line, i) => {
    const row = paint[i];
    const offset = tokens[i][0]?.offset ?? 0;
    const out = [];
    for (let start = 0, from = 0, k = 1; k <= line.length; k++) {
      if (k < line.length) {
        // no token ends inside a character of two code units
        if (line.codePointAt(k - 1) > 0xffff) row[k] = row[k - 1];
        if (row[k] === row[k - 1]) continue;
        // white space alone joins the token after it, as in Shiki
        const blank = !line.slice(from, k).trim();
        from = k;
        if (blank) continue;
      }
      out.push({ content: line.slice(start, k), offset: offset + start, ...row[k - 1] });
      start = k;
    }
    return out;
  });
}

/**
 * Colours what a highlighter without the package's grammars leaves whole or misreads in a Fortran block: directive
 * lines (OpenMP, OpenACC, CUF and compiler directives, in free and fixed form), conditional lines (!$ and !@cuf), whose
 * code it reads as code, fypp's lines and ${…}$, #{…}# and @{…}@, and debug lines. The colours are the site's theme's,
 * those the highlighter gives a keyword, a number, a comment, …. `options` are the grammars' options.
 */
export function transformerFortranSyntax(options = {}) {
  checkLineLength(options.fixedLineLength ?? 72);
  return {
    name: 'fumadocs-fortran:syntax',
    enforce: 'pre', // before the site's own transformers, which then see these tokens
    tokens(tokens) {
      try {
        return recolour(this, tokens, options);
      } catch {
        // a highlighter that has changed: colours are no reason to stop a build
        return undefined;
      }
    },
  };
}
