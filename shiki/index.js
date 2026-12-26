// fumadocs-fortran/shiki: Shiki grammars for Fortran code blocks (free and fixed form; OpenMP, OpenACC, CUDA Fortran
// and compiler directives; fypp), and transformers for fumadocs: notations in ! comments, directive lines, and links
// on the names of a reference's entities and of library routines. Plain ESM without dependencies: neither Shiki nor
// fumadocs is imported, so this works with the versions the site has.
import { free, fixed, directives, fypp, compilerSentinels } from './grammars.js';
import {
  checkLineLength, commentStart, isFixedForm, isFortran, SHIKI_ENGINES, transformerFortranSyntax,
} from './syntax.js';

export { transformerFortranSyntax };

// ---------------------------------------------------------------- languages

const variants = new Map();

/** The fixed-form grammar with its column limit at `limit` (or none, for false). */
function fixedForm(limit) {
  if (limit === 72) return fixed;
  if (!variants.has(limit)) {
    const rule = fixed.repository['line-end-comment'];
    let { injections, repository } = fixed;
    if (limit === false) {
      // the injection that holds the rule also brings in the directives: drop the rule only
      const key = Object.keys(injections).find((k) => k.startsWith('L:'));
      const patterns = injections[key].patterns.filter((p) => p.include !== '#line-end-comment');
      injections = { ...injections, [key]: { ...injections[key], patterns } };
    } else {
      repository = { ...repository, 'line-end-comment': { ...rule, begin: rule.begin.replace('{72}', `{${limit}}`) } };
    }
    variants.set(limit, Object.freeze({ ...fixed, injections, repository }));
  }
  return variants.get(limit);
}

/**
 * The grammars, for Shiki's `createHighlighter({ langs })` and fumadocs' `rehypeCode` `langs`. Load them as a set:
 * the fixed-form grammar includes the free-form one, and the injections need both.
 */
export function getFortranLanguages(options = {}) {
  const { fixedLineLength = 72, directives: withDirectives = true, fypp: withFypp = true } = options;
  checkLineLength(fixedLineLength);
  const langs = [free, fixedForm(fixedLineLength)];
  if (withDirectives) langs.push(directives);
  if (withFypp) langs.push(fypp);
  return langs;
}

/** The grammars with their defaults: fixed-form lines end at column 72, directives and fypp are highlighted. */
export const fortranLanguages = getFortranLanguages();

/** The names of the grammars that Highlights does not know, each with the name of its own lexer for that form. */
const HIGHLIGHTS_ALIASES = { f23: 'f90', fpp: 'f90', fypp: 'f90', ftn: 'f77', 'fortran-fixed': 'f77' };

/**
 * Options for fumadocs' rehypeCode (through fumadocs-mdx's `applyMdxPreset({ rehypeCodeOptions })`): `base` with the
 * Fortran grammars added to its `langs` and the Fortran transformers to its `transformers`. Pass fumadocs'
 * `rehypeCodeDefaultOptions` (or your own options) as `base`: rehypeCode replaces its default transformers with the
 * ones given. No `langAlias` is used, since that makes fumadocs create a second highlighter. Shiki's time limit for a
 * line is off unless `base` sets it: it counts 500 ms by the clock, so on a busy machine lines lose their colours part
 * of the way, others in every build.
 *
 * All that is for Shiki, fumadocs 16's highlighter. 17's is Highlights, on which a TextMate grammar is an error: there
 * its own Fortran lexers colour the code, transformerFortranSyntax what they leave out, and `langAlias` names a lexer
 * for the fences that they do not know. `options.highlighter` says which of the two the site has, 'shiki' or
 * 'highlights'; without it, fumadocs' defaults in `base` do: 16's name one of Shiki's engines, 17's none.
 */
export function fortranRehypeCode(base = {}, options = {}) {
  // the defaults of both versions hold a parseMetaString: without it, `base` says nothing, and the grammars go in
  const shiki = SHIKI_ENGINES.has(base.engine) || !('parseMetaString' in base);
  const { highlighter = shiki ? 'shiki' : 'highlights', ...grammars } = options;
  const own = [transformerFortranNotation(), transformerFortranDirectives()];
  if (highlighter === 'highlights') {
    return {
      ...base,
      // the site's own languages, without what a 16's options may still hold for Shiki: names, and TextMate grammars
      langs: (base.langs ?? []).flat().filter((lang) => lang && typeof lang !== 'string' && !lang.scopeName),
      langAlias: { ...HIGHLIGHTS_ALIASES, ...base.langAlias },
      // first, so that every other transformer gets its tokens
      transformers: [transformerFortranSyntax(grammars), ...(base.transformers ?? []), ...own],
    };
  }
  return {
    ...base,
    tokenizeTimeLimit: base.tokenizeTimeLimit ?? 0,
    langs: [...(base.langs ?? []), ...getFortranLanguages(grammars)],
    transformers: [...(base.transformers ?? []), ...own],
  };
}

// a block has the line ends of its page, which Git for Windows writes as \r\n
const LINE_END = /\r?\n/;

// ---------------------------------------------------------------- notations

// Shiki's notation transformers, which fumadocs uses, do not know ! comments; this one reads the same notations
// in Fortran comments and gives lines, words and the block the classes those transformers give, which fumadocs-ui
// styles. A notation alone on a comment line applies to the next line, otherwise to its own line; :n extends it
// to n lines (a word notation without :n reaches the end of the block).
const NOTATION = /\[!code (?:(highlight|hl|focus|\+\+|--)|word:((?:\\.|[^:\]])+))(?::(\d+))?\]/gi;
const CLASSES = {
  highlight: ['highlighted', 'has-highlighted'],
  hl: ['highlighted', 'has-highlighted'],
  focus: ['focused', 'has-focused'],
  '++': ['diff add', 'has-diff'],
  '--': ['diff remove', 'has-diff'],
};
const WORD_CLASS = 'highlighted-word';
const NOTATION_KEY = 'fumadocs-fortran:notation';

/** The notations in a line's comment, and the line without them; null when there are none. */
function readNotations(line, fixedForm) {
  const at = commentStart(line, fixedForm);
  if (at < 0) return null;
  const comment = line.slice(at);
  const found = [...comment.matchAll(NOTATION)];
  if (!found.length) return null;
  const notations = found.map((m) => ({
    kind: m[1]?.toLowerCase(),
    word: m[2]?.replace(/\\(.)/g, '$1'),
    count: m[3] ? Number(m[3]) : undefined,
  }));
  // drop the notations, then a comment mark they leave empty
  let rest = (line.slice(0, at) + comment.replace(NOTATION, '')).replace(/[ \t]*!+[ \t]*$/, '').trimEnd();
  if (fixedForm && at === 0 && /^[cC*dD!][ \t]*$/.test(rest)) rest = '';
  return { rest, notations, standalone: rest.trim() === '' };
}

const textOf = (node) => (node.type === 'text' ? node.value : (node.children ?? []).map(textOf).join(''));

/** Split the line's tokens at [start, end) and give the part inside the word class, as Shiki's transformer does. */
function markRange(context, line, start, end) {
  const children = [];
  let pos = 0;
  for (const child of line.children) {
    const text = textOf(child);
    const from = pos;
    pos += text.length;
    const token = child.type === 'element' && child.children.length === 1 && child.children[0].type === 'text';
    if (!token || pos <= start || from >= end) {
      children.push(child);
      continue;
    }
    const a = Math.max(start, from) - from;
    const b = Math.min(end, pos) - from;
    const piece = (value) => ({ ...child, properties: { ...child.properties }, children: [{ type: 'text', value }] });
    if (a > 0) children.push(piece(text.slice(0, a)));
    const inside = piece(text.slice(a, b));
    context.addClassToHast(inside, WORD_CLASS);
    children.push(inside);
    if (b < text.length) children.push(piece(text.slice(b)));
  }
  line.children = children;
}

/** fumadocs' `[!code highlight]`, `[!code focus]`, `[!code ++]`, `[!code --]` and `[!code word:x]` in ! comments. */
export function transformerFortranNotation() {
  return {
    name: 'fumadocs-fortran:notation',
    preprocess(code, options) {
      if (!this.meta || !isFortran(options.lang) || !code.includes('[!code')) return;
      const fixedForm = isFixedForm(options.lang);
      const kept = [];
      const marks = []; // { notation, at: the index of the line in kept }
      let pending = []; // from comment lines removed, for the next line kept
      let changed = false;
      for (const line of code.split(LINE_END)) {
        const read = readNotations(line, fixedForm);
        if (read) changed = true;
        if (read?.standalone) {
          pending.push(...read.notations);
          continue;
        }
        kept.push(read ? read.rest : line);
        for (const notation of [...pending, ...(read?.notations ?? [])]) marks.push({ notation, at: kept.length - 1 });
        pending = [];
      }
      if (!changed) return;
      this.meta[NOTATION_KEY] = marks;
      return kept.join('\n');
    },
    code(node) {
      const marks = this.meta?.[NOTATION_KEY];
      if (!marks) return;
      const lines = node.children.filter((c) => c.type === 'element');
      for (const { notation, at } of marks) {
        const end = Math.min(lines.length, at + (notation.count ?? (notation.word ? Infinity : 1)));
        if (notation.word) {
          const { word } = notation;
          for (let i = at; i < end; i++) {
            const text = textOf(lines[i]);
            for (let j = text.indexOf(word); j >= 0; j = text.indexOf(word, j + word.length)) markRange(this, lines[i], j, j + word.length);
          }
          continue;
        }
        const [lineClass, preClass] = CLASSES[notation.kind];
        for (let i = at; i < end; i++) this.addClassToHast(lines[i], lineClass);
        this.addClassToHast(this.pre, preClass);
      }
    },
  };
}

// ---------------------------------------------------------------- directive lines

const SENTINEL = /^(?:[cC*!]|[ \t]*!)\$(omp|ompx|acc|cuf)(?![\w$])/i;
const CONDITIONAL = /^(?:[cC*!]\$(?=[ \t\d]|$)|[ \t]*!\$(?=[ \t&]|$)|[ \t]*!@cuf(?=[ \t&]|$))/i;
const COMPILER = new RegExp(
  `^(?:[cC*!]|[ \\t]*!)(?:${compilerSentinels.map((s) => s.replace(/[$*]/g, '\\$&')).join('|')})`,
  'i',
);
const KINDS = { omp: 'openmp', ompx: 'openmp', acc: 'openacc', cuf: 'cuf' };
const TONES = { openmp: 'fdf-kind-omp', openacc: 'fdf-kind-acc', cuf: 'fdf-kind-cuda' };

/** What directive a line is (openmp, openacc, cuf, conditional for !$ and !@cuf lines, compiler), and its tone. */
function directive(line) {
  const m = SENTINEL.exec(line);
  if (m) {
    const kind = KINDS[m[1].toLowerCase()];
    return { kind, tone: TONES[kind] };
  }
  if (CONDITIONAL.test(line)) return { kind: 'conditional', tone: /^[ \t]*!@/.test(line) ? TONES.cuf : TONES.openmp };
  if (COMPILER.test(line)) return { kind: 'compiler' };
  return null;
}

/**
 * Marks directive lines, so that a stylesheet can tint them whatever the theme: the line gets `className`
 * (default `fdf-directive`), the HPC tone of fumadocs-fortran's style.css (`fdf-kind-omp`, `fdf-kind-acc`,
 * `fdf-kind-cuda`) and `data-directive` (openmp, openacc, cuf, conditional or compiler).
 */
export function transformerFortranDirectives(options = {}) {
  const { className = 'fdf-directive' } = options;
  return {
    name: 'fumadocs-fortran:directives',
    code(node) {
      if (!isFortran(this.options?.lang)) return;
      const source = this.source.split(LINE_END);
      const lines = node.children.filter((c) => c.type === 'element');
      lines.forEach((line, i) => {
        const found = directive(source[i] ?? '');
        if (!found) return;
        this.addClassToHast(line, found.tone ? [className, found.tone] : className);
        line.properties['data-directive'] = found.kind;
      });
    },
  };
}

// ---------------------------------------------------------------- links

// The language's words, which never link, though a project may have an entity of the name: statements, attributes,
// types, and the words inside them (intent's in and out, kind= and len=)
const KEYWORDS = new Set(`
  abstract allocatable allocate assign assignment associate asynchronous backspace bind block blockdata byte call case
  character class close codimension common complex concurrent contains contiguous continue critical cycle data
  deallocate default deferred dimension do double doublecomplex doubleprecision elemental else elseif elsewhere end
  endassociate endblock endblockdata endcritical enddo endenum endfile endforall endfunction endif endinterface
  endmodule endprocedure endprogram endselect endsubmodule endsubroutine endtype endwhere entry enum enumeration
  enumerator equivalence exit extends external final flush forall format function generic go goto if implicit import
  impure in include inout inquire integer intent interface intrinsic is kind len logical module namelist none
  non_intrinsic non_overridable nopass nullify only open operator optional out parameter pass pause pointer precision
  print private procedure program protected public pure read real recursive result return rewind save select sequence
  stop submodule subroutine sync target then to type use value volatile wait where while write
`.trim().split(/\s+/));

// The kinds of an inventory's entities whose names link: not a program's or a block data's, which no code names, nor a
// type's components and bindings (named only after %), nor files and pages
const LINKED_KINDS = new Set(['module', 'submodule', 'type', 'interface', 'absinterface', 'subroutine', 'function',
  'procedure', 'variable', 'parameter', 'enum', 'enumerator']);
const NAME = /^[a-z]\w*$/;
// FORD's order between entities of one name, as remarkFortran ranks them for [[name]] (remark/inventory.js's rankOf on
// src/docs/index.js's LINK_RANK, an abstract interface ranked as an interface and an enumerator as a variable), for the
// kinds that link here: lower first. Kept here, as this file imports nothing; test/shiki/links.test.mjs checks the two
// agree.
const RANK = { module: 0, submodule: 1, type: 2, subroutine: 3, function: 3, interface: 3, absinterface: 3, variable: 9,
  enumerator: 9, enum: 10 };
const rankOf = (kind) => (Object.hasOwn(RANK, kind) ? RANK[kind] : 99);

/**
 * The names of the inventories' entities, in lower case, each with its link and title (`subroutine linalg::solve`),
 * as remarkFortran resolves [[name]]: the first inventory that has a name, and in it the entity of that name whose kind
 * FORD ranks first (a module before a type, a procedure before a variable), ties in the inventory's order. An
 * inventory is a manifest's `inventory`, or the manifest.
 */
function nameIndex(inventories) {
  const out = new Map();
  for (const inventory of inventories) {
    const entities = inventory?.entities ?? inventory?.inventory?.entities;
    if (!Array.isArray(entities)) continue;
    const best = new Map();
    for (const e of entities) {
      if (!e || typeof e.ref !== 'string' || typeof e.url !== 'string' || !e.url || e.ref.includes('%')) continue;
      const kind = typeof e.kind === 'string' ? e.kind.toLowerCase() : '';
      if (!LINKED_KINDS.has(kind)) continue;
      const name = (typeof e.name === 'string' && e.name ? e.name : e.ref.split('::').pop()).toLowerCase();
      if (!NAME.test(name) || out.has(name)) continue;
      const rank = rankOf(kind);
      if (!best.has(name) || rank < best.get(name).rank) {
        best.set(name, { rank, href: e.url, title: `${kind} ${e.ref}` });
      }
    }
    for (const [name, { href, title }] of best) out.set(name, { href, title });
  }
  return out;
}

// a number, without the . of an operator after it (1.eq.n), and its kind: 1, 1.5, .5, 1.0d0, 1.0_dp, 4_int64
const NUMBER = /^(?:\d+(?:\.(?![a-z]+\.)\d*)?|\.\d+)(?:[deq][+-]?\d+)?(?:_(\w+))?/i;
const OPERATOR = /^\.[a-z]+\./i;
const LETTER = /[a-z]/i;
const WORD = /\w/;
const isQuote = (c) => c === "'" || c === '"';

/**
 * The names each line of a code block uses in its code: [{ start, end, name, call }], `name` in lower case and `call`
 * true for the name a CALL statement calls. Comments, strings, directive lines (!$omp, !$acc, !dir$, …), preprocessor
 * and fypp lines, fypp's ${…}$, @{…}@ and #{…}#, and in fixed form what follows column `limit` (or nothing, for
 * false) have none; a conditional line (!$ or !@cuf and a blank, C$ in fixed form) is code after its sentinel. Left out
 * as well: the language's keywords, a name after % (a component or a binding), a name before => (a local name, a
 * binding or a pointer) and a keyword argument (name= inside parentheses). A number's kind (1.0_dp) is a name.
 */
function namesOf(lines, fixedForm, limit) {
  const out = [];
  // the statement so far: the quote of a string still open, the parentheses open, the last token (a name in lower
  // case, or a character), and, in free form, whether the line before ended with &
  let quote = '';
  let depth = 0;
  let prev = '';
  let continued = false;
  const restart = () => {
    quote = '';
    depth = 0;
    prev = '';
  };
  for (const text of lines) {
    const names = [];
    out.push(names);
    const line = fixedForm && limit ? text.slice(0, limit) : text;
    let i = 0;
    if (fixedForm) {
      const conditional = /^[cC*!]\$(?=[ \t\d]|$)/.test(line);
      // a comment, debug, preprocessor or blank line: no names, and the statement may go on after it
      if (!conditional && (/^[cCdD*!#]/.test(line) || !line.trim())) continue;
      // a character other than a blank or 0 in column 6 continues the statement; after a tab, a digit other than 0
      const tab = /^[^\t]{0,5}\t/.exec(line);
      const goesOn = tab ? /[1-9]/.test(line[tab[0].length] ?? '') : line.length > 5 && !' 0'.includes(line[5]);
      if (!goesOn) restart();
      i = goesOn ? (tab ? tab[0].length + 1 : 6) : conditional ? 2 : 0;
    } else {
      const lead = /^[ \t]*/.exec(line)[0].length;
      if (quote) {
        // the string the line before left open goes on, after the & that may start this line
        i = line[lead] === '&' ? lead + 1 : 0;
      } else {
        const sentinel = /^(?:!\$|!@cuf)(?=[ \t&]|$)/i.exec(line.slice(lead));
        const [first, second] = [line[lead], line[lead + 1]];
        // a blank, comment or directive line: no names, and the statement may go on after it
        if (!sentinel && (first === undefined || first === '!')) continue;
        if (!sentinel && ((first === '#' && second !== '{') || ((first === '$' || first === '@') && second === ':'))) {
          // a preprocessor or fypp line
          restart();
          continued = false;
          continue;
        }
        if (!continued) restart();
        i = lead + (sentinel ? sentinel[0].length : 0);
        if (continued) i += /^[ \t]*&?/.exec(line.slice(i))[0].length;
      }
    }
    let last = ''; // the line's last character outside its strings and comment
    for (; i < line.length; i++) {
      const c = line[i];
      if (quote) {
        if (c === quote) {
          if (line[i + 1] === quote) i++;
          else {
            quote = '';
            prev = c;
          }
        }
        continue;
      }
      if (c === ' ' || c === '\t') continue;
      if (c === '!') break;
      last = c;
      if (c === '&') continue;
      if (isQuote(c)) {
        quote = c;
        continue;
      }
      if (LETTER.test(c)) {
        let j = i + 1;
        while (j < line.length && WORD.test(line[j])) j++;
        let name = line.slice(i, j).toLowerCase();
        const quoted = isQuote(line[j]);
        if (quoted && /^[boz]$/.test(name)) {
          // a BOZ literal, z'ff'
          prev = name;
          i = j - 1;
          continue;
        }
        if (quoted && name.endsWith('_')) name = name.slice(0, -1); // a string's kind, ucs4_'…'
        let k = j;
        while (line[k] === ' ' || line[k] === '\t') k++;
        const arrow = line[k] === '=' && line[k + 1] === '>';
        const keyword = depth > 0 && line[k] === '=' && line[k + 1] !== '=' && line[k + 1] !== '>';
        if (name && prev !== '%' && !arrow && !keyword && !KEYWORDS.has(name)) {
          names.push({ start: i, end: i + name.length, name, call: prev === 'call' });
        }
        prev = name;
        i = j - 1;
        continue;
      }
      if (/\d/.test(c) || (c === '.' && /\d/.test(line[i + 1] ?? ''))) {
        const m = NUMBER.exec(line.slice(i));
        const kind = m[1];
        if (kind && LETTER.test(kind[0]) && !KEYWORDS.has(kind.toLowerCase())) {
          const end = i + m[0].length;
          names.push({ start: end - kind.length, end, name: kind.toLowerCase(), call: false });
        }
        prev = '0';
        i += m[0].length - 1;
        continue;
      }
      if (c === '.') {
        const m = OPERATOR.exec(line.slice(i));
        if (m) {
          prev = '.';
          i += m[0].length - 1;
          continue;
        }
      }
      if ((c === '$' || c === '@' || c === '#') && line[i + 1] === '{') {
        // fypp's ${…}$, @{…}@ and #{…}#, which hold Python
        const close = line.indexOf(`}${c}`, i + 2);
        if (close < 0) break;
        prev = c;
        i = close + 1;
        continue;
      }
      if (c === ';') {
        restart();
        continue;
      }
      if (c === '(') depth++;
      else if (c === ')') depth = Math.max(0, depth - 1);
      prev = c;
    }
    // in fixed form, column 6 of the next line says whether the statement, and a string left open, go on
    if (fixedForm) continue;
    if (quote) {
      continued = /&[ \t]*$/.test(line);
      if (!continued) quote = '';
    } else continued = last === '&';
  }
  return out;
}

/**
 * Puts each link's range of a line in an <a>, which holds its tokens, cut at the range's ends; a range that would cut
 * a node other than a token is left as it is.
 */
function linkLine(context, line, links, className) {
  const cuts = [...new Set(links.flatMap((l) => [l.start, l.end]))].sort((a, b) => a - b);
  // the line's nodes, cut, each with where it starts and ends in the line's text
  const parts = [];
  let pos = 0;
  for (const child of line.children) {
    const text = textOf(child);
    const from = pos;
    pos += text.length;
    const inside = cuts.filter((c) => c > from && c < pos);
    const token = child.type === 'element' && child.children?.length === 1 && child.children[0].type === 'text';
    if (!inside.length || !token) {
      parts.push({ node: child, from, to: pos });
      continue;
    }
    let at = from;
    for (const cut of [...inside, pos]) {
      const piece = { type: 'text', value: text.slice(at - from, cut - from) };
      parts.push({ node: { ...child, properties: { ...child.properties }, children: [piece] }, from: at, to: cut });
      at = cut;
    }
  }
  const out = [];
  let k = 0;
  for (let i = 0; i < parts.length; i++) {
    while (k < links.length && links[k].start < parts[i].from) k++;
    const link = links[k];
    let j = i;
    if (link && parts[i].from === link.start) while (j < parts.length && parts[j].to < link.end) j++;
    if (!link || parts[i].from !== link.start || parts[j]?.to !== link.end) {
      out.push(parts[i].node);
      continue;
    }
    const children = parts.slice(i, j + 1).map((p) => p.node);
    const a = { type: 'element', tagName: 'a', properties: { href: link.href }, children };
    if (link.title) a.properties.title = link.title;
    context.addClassToHast(a, className);
    out.push(a);
    i = j;
    k++;
  }
  line.children = out;
}

/**
 * Links in Fortran code blocks: a name the code uses becomes a link to its page, when it is an entity of the
 * references (`inventories`, the first that has the name; a type's components and bindings, programs, files and pages
 * left out) or, failing that, a routine `routines` knows; so a project's dgemm links to the project's page. Names in
 * comments, strings, directive and preprocessor lines stay plain, as do the language's keywords, a name after %, before
 * => or as a keyword argument. The link, `<a href title class>`, holds the name's tokens, so it keeps their colours.
 */
export function transformerFortranLinks(options = {}) {
  const { inventories = [], routines, className = 'fdf-code-link', fixedLineLength = 72 } = options ?? {};
  if (!Array.isArray(inventories) && typeof inventories !== 'function') {
    throw new TypeError('transformerFortranLinks: inventories must be a list of inventories, or a function that '
      + 'returns one');
  }
  if (routines !== undefined && typeof routines !== 'function') {
    throw new TypeError('transformerFortranLinks: routines must be a function of a name');
  }
  checkLineLength(fixedLineLength);
  // the names of the inventories, made again when the list holds other inventories (a manifest read again)
  let seen = null;
  let index = null;
  const project = () => {
    const given = typeof inventories === 'function' ? inventories() : inventories;
    const list = Array.isArray(given) ? given : [];
    if (!seen || list.length !== seen.length || list.some((inv, i) => inv !== seen[i])) {
      seen = [...list];
      index = nameIndex(list);
    }
    return index;
  };
  return {
    name: 'fumadocs-fortran:links',
    code(node) {
      const { lang } = this.options ?? {};
      if (!isFortran(lang)) return;
      const fixedForm = isFixedForm(lang);
      const lines = node.children.filter((c) => c.type === 'element');
      const found = namesOf(lines.map(textOf), fixedForm, fixedForm && fixedLineLength);
      const names = project();
      lines.forEach((line, i) => {
        const links = [];
        for (const { start, end, name, call } of found[i]) {
          const to = names.get(name) ?? routines?.(name, { call });
          if (typeof to?.href === 'string' && to.href) links.push({ start, end, href: to.href, title: to.title });
        }
        if (links.length) linkLine(this, line, links, className);
      });
    },
  };
}
