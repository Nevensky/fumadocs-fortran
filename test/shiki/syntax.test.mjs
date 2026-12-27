// transformerFortranSyntax(): the directive and fypp grammars without TextMate, for fumadocs 17's Highlights. Its own
// reading of the two grammars is compared with Shiki's, character by character; then its colours, on Shiki with Shiki's
// own Fortran grammars, and on Highlights, through the rehypeCode of each fumadocs-core of 17 or later that
// FUMADOCS_CORE names; and there, with the options withFortran gives, every fence name of the grammars.
// test/highlights.test.mjs has what needs neither highlighter.
import { fortranRehypeCode, transformerFortranSyntax } from '../../shiki/index.js';
import { partsOf } from '../../shiki/syntax.js';
import { directives, fixed, free, fypp } from '../../shiki/grammars.js';
import { bundled, fixture, fumadocsCores, highlighter, pageOf, scoped } from './helpers.mjs';

const FREE = [
  '!$omp target teams distribute parallel do map(to: x(1:n)) &', '!$omp& reduction(+:s) if(n > 100)',
  '!$ call f(x) ! c', '!$acc parallel loop gang vector_length(128) copyin(a, b) async(1) ! c',
  "!$omp critical (name) hint('a')", '!$ompx foo(1)', '!$cuf kernel do(2) <<<*,*>>>', '!@cuf integer, device :: n',
  '!dir$ ivdep', '!DEC$ ATTRIBUTES ALIGN: 64 :: a', '!GCC$ unroll 4', '!ibm* unroll(4)', 'x = 1 !$omp not a directive',
  '!!$omp parallel', "s = '!$omp in a string'", '!$OMP END PARALLEL', '!$omp do private(${k}$) ! c',
  '#:if defined("X") and kind in [1, 2]', "#:for k, t in zip(KINDS, ['a', \"b\"])", '#:def f(x, y=1)', '#:enddef f',
  '#! a comment', '#:set A = &', '    & [1, 2]', 'x = 1 + &', '    & 2', "$:decl('x', 2)", '@:assert(n > 0, "text")',
  'subroutine s_${k1}$_${t}$(x)', 'x = @{f(1, a)}@ + 1', "print *, '${k}$ in a string' ! ${k}$ in a comment",
  'real(${k}$) :: x_#{if A}#a#{endif}#', '#:mute', '#:endmute',
];
const FIXED = [
  'c$omp parallel do private(i)', 'C$OMP+ shared(a)', '*$omp end parallel do', 'c$acc loop', 'C$    X = 1',
  'c$cuf kernel do', 'CDIR$ IVDEP', '!$omp parallel', '      !$omp do', 'C a comment', '      X = 1',
];
const FREE_NAMES = ['fortran', 'fortran-free-form', 'f90', 'f95', 'f03', 'f08', 'f18', 'f23', 'fpp', 'fypp'];
const FIXED_NAMES = ['fortran-fixed', 'fortran-fixed-form', 'f', 'for', 'f77', 'ftn'];
const LINES = [['f90', [...FREE, ...fixture('directives.f90').split('\n'), ...fixture('generic.fypp').split('\n')]],
  ['f77', [...FIXED, ...fixture('fixed.f').split('\n')]]];

export default async function ({ ok, eq }) {
  // ---------------------------------------------------------------- the grammars, as Shiki reads them
  const hl = await highlighter();
  let characters = 0;
  // the scopes that only the two grammars give, which say what the scanner must not leave out
  const names = (...grammars) => new Set([...JSON.stringify(grammars).matchAll(/"name":"([^"]+)"/g)].map((m) => m[1]));
  const fortran = names(free, fixed);
  const theirs = new Set([...names(directives, fypp)].filter((name) => !fortran.has(name)));
  for (const [lang, lines] of LINES) {
    const tokens = scoped(hl, lines.join('\n'), lang);
    const open = [];
    const wrong = [];
    lines.forEach((line, i) => {
      const parts = partsOf(line, lang === 'f77', {}, open);
      if (parts.some(([start], n) => n > 0 && start < parts[n - 1][1])) wrong.push(`${line}: parts over one another`);
      const scopes = tokens[i].flatMap((t) => Array.from({ length: t.text.length }, () => t.scopes));
      for (let k = line.search(/\S/); k >= 0 && k < line.length; k++) {
        const scope = parts.find(([start, end]) => start <= k && k < end)?.[2];
        const want = scopes[k].some((name) => theirs.has(name)) || scope ? scopes[k].at(-1) : undefined;
        if (want) characters++;
        if (scope !== want) wrong.push(`${line} (column ${k + 1}): ${scope}, ${want} in Shiki`);
      }
    });
    eq(wrong.slice(0, 3), [], `${lang}: the scopes of directives and fypp are Shiki's`);
  }
  ok(characters > 2000, `characters compared: ${characters}`);
  hl.dispose();

  // ---------------------------------------------------------------- the colours
  const themes = { light: 'github-light', dark: 'github-dark' };
  const own = await highlighter('js', [await bundled('fortran-free-form'), await bundled('fortran-fixed-form')].flat());
  const ways = {
    "Shiki's own grammars": async (code, lang, transformers) =>
      own.codeToHast(code, { lang, themes, defaultColor: false, transformers }),
  };
  const cores = await fumadocsCores(false);
  if (!cores.length) console.log('  (no fumadocs-core with Highlights)');
  /** A page of one code block, by a package's rehypeCode with the options that `options` makes of its defaults. */
  const page = async (pkg, value, lang, options) => {
    const { rehypeCode, rehypeCodeDefaultOptions } = await import(`${pkg}/mdx-plugins/rehype-code`);
    return pageOf(rehypeCode(options(rehypeCodeDefaultOptions)), lang, value);
  };
  for (const pkg of cores) {
    ways[`Highlights of ${pkg}`] = (code, lang, transformers) =>
      page(pkg, code, lang, (defaults) => ({ ...defaults, transformers }));
  }
  const textOf = (n) => (n.type === 'text' ? n.value : (n.children ?? []).map(textOf).join(''));
  const linesOf = (n) => (n.tagName === 'code' ? n.children.filter((c) => c.type === 'element')
    : (n.children ?? []).flatMap(linesOf));
  // each line as its tokens, [text, light colour]
  const light = (t) => /--shiki-light:\s*(#\w+)/i.exec(t.properties?.style ?? '')?.[1].toLowerCase();
  const read = (root) => linesOf(root).map((line) => line.children.map((t) => [textOf(t).trim(), light(t)]));
  for (const [name, highlight] of Object.entries(ways)) {
    const lines = async (code, lang, options) => read(await highlight(code, lang, [transformerFortranSyntax(options)]));
    const colour = async (text, lang, code) => (await lines(code, lang)).flat().find(([t]) => t === text)?.[1];
    const [keyword, comment] = [await colour('call', 'f90', 'call f(1)'), await colour('! c', 'f90', 'x = 1 ! c')];
    const [number, string] = [await colour('1', 'f90', 'x = 1'), await colour("'a'", 'f90', "x = 'a'")];
    ok(new Set([keyword, comment, number, string]).size > 2, `${name}: the theme tells the kinds of tokens apart`);
    const at = (line, text) => line.find(([t]) => t.includes(text))?.[1];

    const [omp, more, conditional, dir, not] = await lines(['!$omp parallel do num_threads(4) &', '!$omp& private(i)',
      '!$ n = 1', '!dir$ ivdep', 'x = 1 !$omp text'].join('\n'), 'f90');
    eq([at(omp, 'parallel do'), at(omp, '4'), at(more, '!$omp')], [keyword, number, keyword],
      `${name}: a directive and its continuation`);
    eq(at(conditional, '1'), number, `${name}: the code of a conditional line is code`);
    ok(at(dir, 'ivdep') !== comment, `${name}: a compiler directive`);
    eq(at(not, '!$omp text'), comment, `${name}: a sentinel after code starts a comment`);
    const [rule, code, text] = await lines(["#:if defined('X') and N == 4", 'call solve_${k}$(x)',
      '! ${k}$ in a comment'].join('\n'), 'f90');
    eq([at(rule, "'X'"), at(rule, '4'), at(code, 'call')], [string, number, keyword], `${name}: fypp`);
    eq([at(code, '${'), at(code, '}$')], [at(code, '('), at(code, '(')],
      `${name}: fypp's braces look like the brackets`);
    eq(text, [['! ${k}$ in a comment', comment]], `${name}: fypp in a comment has the comment's colour`);
    // beside comments, whose colour a blank line takes in Highlights, the names of a line stay plain
    const [plain, quoted] = [await colour('x', 'f90', 'x = 1'), "s = 'a' #{if A}# // '#{if B}#b#{endif}#'"];
    const beside = await lines(['! c', '!$omp parallel private(zz)', '! c', '#:for k in ITEMS',
      '#{if A}#x = 1#{endif}#', '! #{if A}# c', quoted, '! c'].join('\n'), 'f90');
    eq([[1, 'zz'], [3, 'k'], [3, 'ITEMS'], [4, 'A'], [6, 'A'], [6, 'B']].map(([i, word]) => at(beside[i], word)),
      [plain, plain, plain, plain, plain, string], `${name}: the names in directives and fypp`);
    eq(beside[5].filter(([, c]) => c !== comment), [['if', keyword]], `${name}: #{…}# in a comment`);
    const [cont, debug, wide, words] = await lines(['c$omp parallel do', 'D     X = 1',
      `      X = 1${' '.repeat(70)}+ 2`, `      X = 'one${' two'.repeat(20)} three'`].join('\n'), 'f77',
    { fixedLineLength: 132 });
    eq([at(cont, 'parallel do'), debug.length, at(debug, 'X'), at(wide, '2'), at(words, "three'")],
      [keyword, 1, comment, number, string], `${name}: fixed form`);
    const [off] = await lines('!$omp parallel', 'f90', { directives: false });
    ok(at(off, 'parallel') !== keyword, `${name}: directives: false`);

    // a page with Windows' line ends
    const both = ['!$omp parallel &\n!$omp& private(i)\n#:if A\n!$ n = 1', '      x = ${k}$ ! c'].join('\n');
    eq(await lines(both.replaceAll('\n', '\r\n'), 'f90'), await lines(both, 'f90'), `${name}: CRLF`);

    // the text is what it was, in every line (rehypeCode drops the last line break)
    for (const [lang, all] of LINES) {
      const text = all.join('\n').trimEnd();
      const off = { directives: false, fypp: false };
      for (const options of [{}, { fixedLineLength: 40 }, { fixedLineLength: false }, off]) {
        const root = await highlight(text, lang, [transformerFortranSyntax(options)]);
        eq(textOf(root), text, `${name}, ${lang}, ${JSON.stringify(options)}: the text stays`);
      }
    }
  }
  own.dispose();

  // ---------------------------------------------------------------- the fence names
  for (const pkg of cores) {
    const lost = [];
    for (const lang of [...FREE_NAMES, 'F90', ...FIXED_NAMES, 'F77']) {
      const code = FIXED_NAMES.includes(lang.toLowerCase())
        ? 'C$OMP PARALLEL NUM_THREADS(4)\nC     [!code highlight]\n      X = 1'
        : '!$omp parallel num_threads(4)\n! [!code highlight]\nx = 1';
      const [directive, line] = await page(pkg, code, lang, fortranRehypeCode).then(linesOf, () => []);
      const marks = [directive?.children.length > 1, directive?.properties['data-directive'],
        /\bhighlighted\b/.test(line?.properties.class)];
      if (JSON.stringify(marks) !== '[true,"openmp",true]') lost.push([lang, ...marks]);
    }
    eq(lost, [], `${pkg}: fences without the directives' colours and marks, or their notations`);
  }
}
