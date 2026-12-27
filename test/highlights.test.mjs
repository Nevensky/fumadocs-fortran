// transformerFortranSyntax without a highlighter, on a stand-in for Highlights, which fumadocs 17 has: what it colours
// and what it leaves as the highlighter made it; that a block's text stays and a site's build goes on, whatever the
// highlighter does; and its time on long lines. test/shiki/syntax.test.mjs runs it on Highlights itself, and holds its
// reading of the two grammars against Shiki's.
import {
  fortranRehypeCode, transformerFortranDirectives, transformerFortranLinks, transformerFortranNotation,
  transformerFortranSyntax,
} from '../shiki/index.js';
import { compilerSentinels, fypp } from '../shiki/grammars.js';
import { partsOf } from '../shiki/syntax.js';

// The stand-in: a token for a word, a string, a number, …, with the blanks before it, and one look for each kind, whose
// colour is the kind's name. In fixed form a line ends after column 72. The offsets count Windows' line ends.
const KINDS = ['comment', 'string', 'constant', 'number', 'keyword', 'function', 'name', 'bracket', 'operator', 'cpp'];
const LOOKS = Object.fromEntries(KINDS.map((kind) => [kind, { htmlStyle: { '--shiki-light': kind } }]));
const TOKEN = new RegExp(String.raw`\s*(?:(?<comment>![^]*)|(?<string>'[^']*'?)|(?<constant>\.(?:true|false)\.)`
  + String.raw`|(?<number>\d+)|(?<keyword>(?:call|do|if|integer)\b)|(?<function>[a-z]\w*(?=\())|(?<name>[a-z]\w*)`
  + String.raw`|(?<bracket>[()])|(?<operator>\S))|\s+`, 'gi');
const FIXED_FORM = /^f(77)?$/i;
function lexLine(line, fixedForm) {
  if (line.startsWith('#')) return [['cpp', line]];
  if (!fixedForm) return [...line.matchAll(TOKEN)].map((m) => [KINDS.find((kind) => m.groups[kind]) ?? 'name', m[0]]);
  if (/^[c*!]/i.test(line)) return [['comment', line]];
  return [...lexLine(line.slice(0, 72)), ...(line.length > 72 ? [['comment', line.slice(72)]] : [])];
}
function tokensOf(code, lang = 'f90') {
  let next = 0;
  return code.split('\n').map((line) => {
    let offset = next;
    next += line.length + 1;
    return lexLine(line.replace(/\r$/, ''), FIXED_FORM.test(lang)).map(([kind, content]) => {
      const token = { content, offset, ...LOOKS[kind] };
      offset += content.length;
      return token;
    });
  });
}
const codeToTokens = (text, { lang }) => ({ tokens: tokensOf(text, lang) });
const textOf = (tokens) => tokens.map((line) => line.map((t) => t.content).join('')).join('\n');

/** What the transformer makes of a block, called as fumadocs calls it: undefined where it leaves the tokens it got. */
const colour = (code, { lang = 'f90', options, context, tokens = tokensOf(code, lang) } = {}) => (
  transformerFortranSyntax(options).tokens.call({ options: { lang }, codeToTokens, ...context }, tokens));
/** The lines of a block, each as `kind:text|kind:text`, from a column on. */
const show = (code, given = {}, column = 1) => (colour(code, given) ?? tokensOf(code, given.lang)).map((line) => {
  let skip = column - 1;
  return line.flatMap(({ content, htmlStyle }) => {
    const text = content.slice(Math.max(0, skip));
    skip -= content.length;
    return text ? [`${htmlStyle['--shiki-light']}:${text}`] : [];
  }).join('|');
});

// lines, and what the transformer makes of them, in one block
const FREE = [
  ['x = f(1) ! a', 'name:x|operator: =|function: f|bracket:(|number:1|bracket:)|comment: ! a'],
  ['!$omp do collapse(4) &', 'keyword:!$omp|keyword: do|function: collapse|bracket:(|number:4|bracket:)|operator: &'],
  ['!$omp& private(i) ! c', 'keyword:!$omp|operator:&|function: private|bracket:(|name:i|bracket:)|comment: ! c'],
  ['!$acc loop if(.true.)', 'keyword:!$acc|keyword: loop|function: if|bracket:(|constant:.true.|bracket:)'],
  ['!$ n = 1', 'keyword:!$|name: n|operator: =|number: 1'],
  ['do i = 1', 'keyword:do|name: i|operator: =|number: 1'], // a d in column 1 is a comment in fixed form alone
  ['!dir$ ivdep', 'keyword:!dir$|keyword: ivdep'],
  ['x = 1 !$omp text', 'name:x|operator: =|number: 1|comment: !$omp text'],
  ["#:if not A == 'b'", "keyword:#:if|keyword: not|name: A |operator:==|string: 'b'"],
  ['call f_${k}$(x)', 'keyword:call|function: f_|bracket:${|name:k|bracket:}$|bracket:(|name:x|bracket:)'],
  ['#{if A}#call g', 'bracket:#{|keyword:if|name: A|bracket:}#|keyword:call|name: g'],
  // in a comment or a string, fypp's braces and names have its colour
  ["s = '${k}$' ! ${k}$", "name:s|operator: =|string: '${k}$'|comment: ! ${k}$"],
  ['! #{if A}#', 'comment:! #{|keyword:if|comment: A}#'],
  ['!$omp do private(${k}$)', 'keyword:!$omp|keyword: do|function: private|bracket:(${|name:k|bracket:}$)'],
  // after a line of fypp's the quick look at a line is not taken
  ["#:if defined('B')", "keyword:#:if|function: defined|name:(|string:'B'|name:)"],
  // free form has no column 72
  [`!$omp do${' '.repeat(70)}schedule(static)`, `keyword:!$omp|keyword: do|function:${' '.repeat(70)}schedule|bracket:(|keyword:static|bracket:)`],
  ['#! a', 'comment:#! a'],
];
const FIXED = [
  ['c$omp parallel', 'keyword:c$omp|keyword: parallel'],
  ['C$    X = 1', 'keyword:C$|name:    X|operator: =|number: 1'],
  ['D     X = 1', 'comment:D     X = 1'],
  ['d     x = 1', 'comment:d     x = 1'],
  ['      X = 1', 'name:      X|operator: =|number: 1'],
  ['      X = ${K}$', 'name:      X|operator: =|operator: $|operator:{|name:K|operator:}|operator:$'],
];

export default async function ({ ok, eq }) {
  // ---------------------------------------------------------------- what it colours
  for (const [lines, langs] of [[FREE, ['f90', 'FYPP', 'Fortran']], [FIXED, ['f77', 'F']]]) {
    for (const lang of langs) {
      const made = show(lines.map(([line]) => line).join('\n'), { lang });
      eq(made.filter((line, i) => line !== lines[i][1]), [], `${lang}: lines with other colours`);
    }
  }
  eq(show('!$omp parallel\n#:if A', { options: { directives: false } }), ['comment:!$omp parallel', 'keyword:#:if|name: A'],
    'directives: false');
  eq(show('!$omp parallel\n#:if A', { options: { fypp: false } }), ['keyword:!$omp|keyword: parallel', 'cpp:#:if A'],
    'fypp: false');
  eq(show('#:set A = &\n  & not B')[1], 'operator:  &|keyword: not|name: B', 'a directive of fypp goes on after an &');
  eq(show('#:set A = &\n!$omp parallel\n& ${x}$')[2], show('& ${x}$')[0], 'until a line that is a directive');

  // ---------------------------------------------------------------- where a fixed-form line ends
  /** What follows the operator in column 70. */
  const past = (text, fixedLineLength, start = '      X = 1') => (
    show(`${start.padEnd(69)}+${text}`, { lang: 'f77', options: { fixedLineLength } }, 71)[0]);
  eq([undefined, 132, false, 74].map((limit) => past('ABCD(1) ! c', limit)), [
    'name:AB|comment:CD(1) ! c',
    'function:ABCD|bracket:(|number:1|bracket:)|comment: ! c',
    'function:ABCD|bracket:(|number:1|bracket:)|comment: ! c',
    'name:ABCD|comment:(1) ! c',
  ], 'code that goes past column 72, where no name is cut in two');
  eq(show(`      X =${'AFUNC(1),'.repeat(16)}`, { lang: 'f77', options: { fixedLineLength: false } }),
    [`name:      X|operator: =${'|function:AFUNC|bracket:(|number:1|bracket:)|operator:,'.repeat(16)}`],
    'a line without blanks');
  eq(show(`      X = 1${' '.repeat(29)}+ 2`, { lang: 'f77', options: { fixedLineLength: 40 } }),
    [`name:      X|operator: =|number: 1|comment:${' '.repeat(29)}+ 2`], 'a limit before column 72');
  eq(show(`      X = 1${' + F(1)'.repeat(60)}`, { lang: 'f77', options: { fixedLineLength: false } }),
    [`name:      X|operator: =|number: 1${'|operator: +|function: F|bracket:(|number:1|bracket:)'.repeat(60)}`],
    'a line of 431 columns');
  eq(['      X = 1 ! (1)', 'C (1)', 'D     X'].map((start) => past('ABCD(1)', 132, start)),
    Array(3).fill('comment:ABCD(1)'), 'a comment that goes past column 72 is one');
  eq([undefined, 132].map((limit) => past('AB,CD', limit, 'C$OMP DO')), ['name:AB|comment:,CD', 'name:AB,CD'],
    'a directive ends at the same column');

  // ---------------------------------------------------------------- what it leaves
  {
    const code = 'integer X Y = f(1)  \n!$omp parallel\n  call  g(x)'; // X and Y: two tokens of one look
    const made = colour(code);
    eq([made[0], made[2]], [0, 2].map((i) => tokensOf(code)[i]), 'the tokens of the lines beside a directive');
    let lexed = 0;
    const context = { codeToTokens: (...given) => (lexed++, codeToTokens(...given)) };
    const left = [['x = 1 ! 50\n#if a\n# 1 "a.f90"', 'f90'], ['!$omp parallel', 'ts'],
      [`${'      X = 1'.padEnd(80)}0010`, 'f77'], ['      X = 1 ! a', 'f77', { fixedLineLength: 132 }]];
    eq([...left.map(([text, lang, options]) => colour(text, { lang, options, context })), lexed],
      [...left.map(() => undefined), 0], 'a block without directives, or of another language, is not lexed again');
    const sentinels = [...compilerSentinels.map((s) => `!${s}`), '!$omp', '!$acc', '!$cuf', '!@cuf', '!$'];
    eq(sentinels.flatMap((s) => [s, s.toUpperCase()]).filter((s) => !partsOf(`${s} x`, false, {}, []).length), [],
      'sentinels that the quick look at a line misses');
    // a theme that gives keywords another kind's colour
    const themed = (kind) => (...given) => ({
      tokens: codeToTokens(...given).tokens.map((line) => line.map((token) => (
        token.htmlStyle === LOOKS.keyword.htmlStyle ? { ...token, htmlStyle: { ...LOOKS[kind].htmlStyle } } : token))),
    });
    eq(['cpp', 'operator'].map((kind) => show('!$omp& do', { context: { codeToTokens: themed(kind) } })[0]),
      ['cpp:!$omp|operator:&|cpp: do', 'operator:!$omp&|operator: do'],
      "a sentinel has a keyword's colour, and two of one colour are one token");
  }

  // ---------------------------------------------------------------- whatever the highlighter does, the build goes on
  {
    const code = '!$omp parallel\nx = 1';
    const changed = (change) => (...given) => ({ tokens: change(codeToTokens(...given).tokens) });
    const lexers = [
      undefined,
      () => { throw new Error('no'); },
      () => undefined,
      () => ({}),
      async (...given) => codeToTokens(...given),
      changed((lines) => lines.slice(1)),
      changed((lines) => [...lines, []]),
      changed((lines) => lines.map((line) => line.slice(1))),
      changed((lines) => lines.map((line) => line.map((t) => t.content))),
    ];
    eq(lexers.map((lexer) => colour(code, { context: { codeToTokens: lexer } })), lexers.map(() => undefined),
      'a codeToTokens that is missing, throws, or gives nothing, a promise, other lines, another text or other tokens');
    const { tokens: hook } = transformerFortranSyntax();
    const shapes = [undefined, null, {}, [undefined], [[undefined]], [[{}]], [code]];
    eq(shapes.map((tokens) => hook.call({ options: { lang: 'f90' }, codeToTokens }, tokens)),
      shapes.map(() => undefined), 'tokens of another shape');
    eq([undefined, {}, { options: {} }].map((context) => hook.call(context, tokensOf(code))),
      [undefined, undefined, undefined], 'a context without options');
    const plain = changed((lines) => lines.map((line) => line.map(({ content, offset }) => ({ content, offset }))));
    eq(textOf(colour(code, { context: { codeToTokens: plain } })), code, 'tokens without a look');
    // the other transformers' hooks, given less than Shiki and Highlights give
    const element = { type: 'element', tagName: 'code', properties: {}, children: [] };
    const run = (transformer, context) => {
      transformer.preprocess?.call(context, `${code} ! [!code highlight]`, { lang: 'f90' });
      return transformer.code.call(context, structuredClone(element));
    };
    eq([transformerFortranNotation, transformerFortranDirectives, transformerFortranLinks].map((made) => (
      [{}, { options: {} }].map((context) => run(made(), context)))),
    Array(3).fill([undefined, undefined]), 'a context without options or meta');
  }

  // ---------------------------------------------------------------- the text stays
  {
    const tokens = tokensOf('!$omp parallel ! hidden\nx = 1');
    tokens[0][0].content = '!$omp parallel';
    eq(textOf(colour('', { tokens })), '!$omp parallel\nx = 1',
      "the text is the tokens', which another transformer may have changed");
    const bits = ['!$omp do ', '!$ ', 'C$OMP DO ', 'D', '!dir$ x', '#:if ', '$:', '${', '}$', '#{', '}#', '@{', '}@',
      "'", '"', '!', '&', '(', ')', ',', '1', ' ', 'x', '\n', '\n', '\r\n', '\t', '\u{1F600}', '\ud83d',
      ' '.repeat(33), 'ab.1'.repeat(9)];
    let seed = 1; // the same blocks in every run
    const pick = (list) => list[(seed = (seed * 48271) % 2147483647) % list.length];
    const half = /\p{Cs}/u; // of a character of two code units
    const wrong = { text: [], offset: [], character: [] };
    let coloured = 0;
    for (let n = 0; n < 4000; n++) {
      const code = Array.from({ length: 1 + n % 40 }, () => pick(bits)).join('');
      const lang = pick(['f90', 'f77']);
      const options = { fixedLineLength: pick([72, 132, 40, 1, false]), directives: pick([true, true, false]) };
      const made = colour(code, { lang, options });
      if (!made) continue;
      coloured++;
      const block = [code, lang, options];
      if (textOf(made) !== textOf(tokensOf(code))) wrong.text.push(block);
      if (!made.flat().every((t) => code.startsWith(t.content, t.offset))) wrong.offset.push(block);
      if (!half.test(code) && made.flat().some((t) => half.test(t.content))) wrong.character.push(block);
    }
    for (const [what, found] of Object.entries(wrong)) eq(found.slice(0, 3), [], `random blocks: each ${what} stays`);
    ok(coloured > 2000, `random blocks coloured: ${coloured}`);
  }

  // ---------------------------------------------------------------- fortranRehypeCode: for Shiki or for Highlights
  const way = (base, options) => (fortranRehypeCode(base, options).langs.length ? 'shiki' : 'highlights');
  const parseMetaString = () => null; // in the defaults of fumadocs 16 and of 17
  eq([way(), way({ themes: {} }), way({ parseMetaString, engine: 'js' }), way({ parseMetaString, engine: 'oniguruma' }),
    way({ parseMetaString }), way({ parseMetaString, engine: 'another' })],
  ['shiki', 'shiki', 'shiki', 'shiki', 'highlights', 'highlights'], "fumadocs' defaults, given as the base, tell");
  eq([way({ parseMetaString }, { highlighter: 'shiki' }), way({ engine: 'js' }, { highlighter: 'highlights' })],
    ['shiki', 'highlights'], 'and the option highlighter');

  // ---------------------------------------------------------------- the options, and the cost
  const wrong = [0, -1, 1.5, '72', true];
  const refused = (make) => wrong.filter((fixedLineLength) => {
    try {
      return !make({ fixedLineLength });
    } catch (e) {
      return e instanceof TypeError;
    }
  });
  eq([refused(transformerFortranSyntax), refused((options) => fortranRehypeCode({ parseMetaString }, options))],
    [wrong, wrong], "a line length that is none is a TypeError where the site's options are read");
  eq(transformerFortranSyntax().enforce, 'pre', "it comes before the site's transformers");
  // reading the rest of the line again for each match would take a minute
  for (const line of [`!$omp parallel ${'if(n > 1) '.repeat(20000)}`, `x = 0${' + ${a}$'.repeat(20000)}`]) {
    const start = performance.now();
    ok(colour(line)[0].length > 40000, 'a long line');
    const ms = performance.now() - start;
    ok(ms < 5000, `a line of ${line.length} characters, ${line.slice(0, 24)}…: ${ms.toFixed(0)} ms`);
  }
  // neither grammar has such a rule; one that comes back to the same place would never end
  {
    const { partsOf: fresh } = await import('../shiki/syntax.js?nothing');
    fypp.patterns.unshift({ begin: '(?=x)', end: '(?=\\n)', name: 'nothing' });
    try {
      eq(fresh('$ x', false, {}, []), [], 'a rule that matches nothing is passed over');
    } finally {
      fypp.patterns.shift();
    }
  }
  // a site on Shiki loads the module too
  {
    const Native = globalThis.RegExp;
    let compiled = 0;
    globalThis.RegExp = class extends Native {
      constructor(...given) {
        super(...given);
        compiled++;
      }
    };
    try {
      const fresh = await import('../shiki/syntax.js?fresh');
      fresh.partsOf('x = 1', false, {}, []);
      const before = compiled;
      fresh.partsOf('!$omp parallel', false, {}, []);
      eq([before, compiled > 0], [0, true], 'no regex is compiled before the first line that has a directive');
    } finally {
      globalThis.RegExp = Native;
    }
  }
}
