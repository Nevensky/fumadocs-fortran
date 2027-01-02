// The doc-comment engine and the MDX safety layer.
import { renderDoc } from '../src/docs/index.js';
import { buildPages, parseSource } from '../src/index.js';
import { escapeText, safeMarkdown, attr, inlineCode, plainText, codeLang } from '../src/emit/mdx.js';

const block = (text, dir = 'after') => [{ dir, line: 1, lines: text.split('\n').map((l) => ` ${l}`) }];
// the nodes of an MDX syntax tree that pass a test, in document order
const nodesOf = (tree, test) => {
  const out = [];
  const walk = (n) => {
    if (test(n)) out.push(n);
    for (const c of n.children ?? []) walk(c);
  };
  walk(tree);
  return out;
};

export default async function ({ ok, eq, out }) {
  // ---- escaping
  eq(escapeText('B(LDB,*) and A * X = B'), 'B(LDB,\\*) and A \\* X = B', 'LAPACK text is not emphasis');
  eq(escapeText('norm2_parallel, x_1, _OPENMP, a__b and USE_MPI_ (n_é)'),
    'norm2_parallel, x_1, \\_OPENMP, a\\_\\_b and USE_MPI\\_ (n\\_é)',
    'an underscore between two ASCII letters or digits stays as written, as Markdown never reads it as emphasis, so '
      + 'that search finds the name whole; the others are escaped');
  eq(escapeText('N >= 0 and x < {y}'), 'N &gt;= 0 and x &lt; \\{y\\}', 'comparisons and braces');
  eq(escapeText('# not a heading\n- not a list\n1. not a list'), '\\# not a heading\n\\- not a list\n1\\. not a list', 'line starts');
  eq(escapeText('import x from y'), '&#105;mport x from y', 'an ES import is neutralised');
  eq(safeMarkdown('a {b} `c {d}` costs $5'), 'a \\{b\\} `c {d}` costs \\$5', 'braces and dollars escaped outside code');
  eq(safeMarkdown('<div class="x" style="color:red" onclick="f()">d</div>'), '<div className="x">d</div>', 'HTML attributes as JSX, unsafe ones dropped');
  eq(safeMarkdown('x<br>y <!-- hidden --> <https://x.org> a < b'), 'x<br />y  [https://x.org](https://x.org) a &lt; b', 'HTML normalised');
  eq(safeMarkdown('text\n# Title\ntext'), 'text\n\n**Title**\n\ntext', 'headings become bold paragraphs of their own');
  eq(safeMarkdown('text\n\n    code line\n\nmore'), 'text\n\n```text\ncode line\n```\n\nmore', 'indented code becomes fenced');
  eq(safeMarkdown('```fortran\nx = {1}\n```'), '```f90\nx = {1}\n```', '```fortran becomes ```f90, contents untouched');
  eq(attr('type', 'character(len=*)'), ' type="character(len=*)"', 'string attribute');
  eq(attr('init', 'a "b"'), ' init={"a \\"b\\""}', 'an attribute with a quote');
  eq(attr('line', 3) + attr('optional', true) + attr('x', false), ' line={3} optional', 'number and boolean attributes');
  eq(inlineCode('a`b'), '``a`b``', 'inline code with a backtick');
  eq(plainText('**Bold** `code` [link](/x) $x^2$ a \\* b &lt;'), 'Bold code link x^2 a * b <', 'plain text');
  eq(plainText('`stdlib_linalg_lapack` wraps a_b_c and B(LDB,\\*) with *emphasis*'), 'stdlib_linalg_lapack wraps a_b_c and B(LDB,*) with emphasis', 'plain text keeps identifiers');
  eq(safeMarkdown('```fortran``` is inline code here'), '```fortran``` is inline code here', 'a line opening with inline ```code``` is not a fence');
  eq(safeMarkdown('Usage\n=====\ntext\n\nNotes\n-----'), '**Usage**\n\ntext\n\n**Notes**', 'setext headings become bold paragraphs');

  // ---- code blocks name languages a fumadocs site can highlight
  eq(['Python', '{.python}', '.python', '{ .python #id }', 'f#', 'none', 'output', 'fortran77', 'ftn', 'fypp', 'F08', 'math'].map((l) => codeLang(l)),
    ['python', 'python', 'python', 'python', 'f#', 'text', 'text', 'f77', 'f77', 'f90', 'f90', 'math'], "languages fumadocs' highlighters know, Fortran ones as f90 and f77");
  eq(['fortran90', 'Fortran95', 'fortran2008', 'fortranfixed'].map((l) => codeLang(l)), ['f90', 'f90', 'f90', 'f77'],
    'the names of Fortran that no grammar has');
  eq(['txt', 'plain', 'plaintext', 'ANSI'].map((l) => codeLang(l)), ['txt', 'plain', 'plaintext', 'ansi'],
    "the names of plain text that fumadocs' highlighters take stay");
  eq(safeMarkdown('```Python title="x.py"\nprint(1)\n```'), '```python title="x.py"\nprint(1)\n```', 'a fence keeps its meta');
  ok(renderDoc(block('\\brief Code.\n\\code{.unparsed}\nx\n\\endcode', 'before')).body.includes('```text\nx\n```'), 'Doxygen \\code{.unparsed} becomes text');

  // ---- and those a plugin of the site draws (output.languages), kept as the option writes them
  {
    const languages = ['feynman', 'D2'];
    eq(['feynman', 'Feynman', '{.feynman}', 'd2', 'python', 'nosuch', ''].map((l) => codeLang(l, { languages })),
      ['feynman', 'feynman', 'feynman', 'D2', 'python', 'text', ''], 'a language of the option stays; the others as ever');
    eq([codeLang('fpp', { languages: ['fpp'] }), codeLang('math', { math: 'code', languages: ['math'] }), codeLang('feynman')],
      ['fpp', 'math', 'text'], 'before the Fortran names and maths as code; text without the option');
    const code = 'fan-migdal dressed vertex=disk';
    const diagram = `\`\`\`feynman caption="The self-energy $\\Sigma$"\n${code}\n\`\`\``;
    const asText = diagram.replace('feynman', 'text');
    eq([safeMarkdown(diagram, { languages }), safeMarkdown(diagram)], [diagram, asText],
      'a fence keeps its language with its meta; without the option it becomes text');
    const styles = { ford: `The self-energy.\n\n${diagram}`, doxygen: `\\brief The self-energy.\n\\details\n${diagram}`,
      lapack: `\\brief The self-energy.\n\\param[in] N\n\\verbatim\n  N is INTEGER\n\\endverbatim\n\\details\n${diagram}` };
    for (const [style, text] of Object.entries(styles)) {
      const [kept, plain] = [renderDoc(block(text, 'before'), { languages }), renderDoc(block(text, 'before'))];
      eq([kept.style, kept.summary, kept.body.includes(diagram), plain.body.includes(asText)],
        [style, 'The self-energy.', true, true], `${style}: a fence in a doc comment: ${kept.body}`);
    }
    ok(renderDoc(block(`\\brief A diagram.\n\\code{.feynman}\n${code}\n\\endcode`, 'before'), { languages }).body
      .includes(`\`\`\`feynman\n${code}\n\`\`\``), 'and Doxygen\'s \\code{.feynman}');
  }
  // ---- a fence's info string: the language, bare or in braces, then the words, but for the classes and ids in braces;
  // both styles read it alike, and where it names no language that is Fortran in Doxygen's, and text in FORD's before
  // words, whose first MDX would read as one
  const doxygen = (text) => renderDoc(block(text, 'before'));
  for (const [info, ford, dox = ford] of [
    ['fortran title="solve.f90"', 'f90 title="solve.f90"'], ['Python title="x.py"', 'python title="x.py"'],
    [' python', 'python'], ['c++', 'c++'], ['js {1,3} title="x.js"', 'js {1,3} title="x.js"'], ['', '', 'f90'],
    ['python{1,3-5}', 'python {1,3-5}'], ['{1,3}', 'text {1,3}', 'f90 {1,3}'], ['{2}', 'text {2}', 'f90 {2}'],
    ['title="my x.f90"', 'text title="my x.f90"', 'f90 title="my x.f90"'],
    ['{title="x.f90"}', 'text title="x.f90"', 'f90 title="x.f90"'], ['{#fig:one}', '', 'f90'], ['{}', '', 'f90'],
    ['{.py #fig:one .wide title="x.py"}', 'py title="x.py"'], ['{#fig:one .py title="a } b"}', 'py title="a } b"'],
    ['{ .py .numberLines }', 'py'], ['{.py', 'py'], ['{.py title="x.py"', 'py title="x.py"'],
    ['{.f90 lineNumbers} {1,3}', 'f90 lineNumbers {1,3}'], ['{.f90 title="x"}{1,3}', 'f90 title="x" {1,3}'],
    ["{title='Step #1 {a .mod file}' .fortran}", "f90 title='Step #1 {a .mod file}'"],
    ['{python}', 'python'], ['{ python title="a .b"}', 'python title="a .b"'], ['{.nosuch title="x"}', 'text title="x"'],
    ['{#one} title="x"', 'text title="x"', 'f90 title="x"'], ['python:solve.py', 'text'], ['sh,ignore', 'text'],
    ['  python  title="x"', 'python  title="x"'],
  ]) {
    eq([safeMarkdown(`\`\`\`${info}\nx = 1\n\`\`\``), doxygen(`\\brief Code.\n\n\`\`\`${info}\nx = 1\n\`\`\``).body],
      [`\`\`\`${ford}\nx = 1\n\`\`\``, `Code.\n\n\`\`\`${dox}\nx = 1\n\`\`\``], `a fence's info string: ${JSON.stringify(info)}`);
  }
  const ruled = doxygen('\\brief Ruled.\n\\details\n~~~~ Title ~~~~\nText.\n~~~~~~~~~~~~~~~').body;
  ok(ruled.includes(' Title ') && ruled.includes(' Text. ') && !ruled.includes('```'),
    `a line ruled at both ends opens no fence: ${ruled}`);
  eq(['printing ~~~', '~~~ rules'].map((title) => doxygen(`\\brief Tildes.\n\\details\n~~~cpp title="${title}"\n\\param x\n~~~`).body),
    ['printing ~~~', '~~~ rules'].map((title) => `Tildes.\n\n\`\`\`cpp title="${title}"\n\\param x\n\`\`\``),
    'but one with tildes in its title does');
  const ticks = '~~~cpp title="uses `std::vector`"\nstd::vector<int> v;\n~~~';
  eq(doxygen(`\\brief Ticks.\n\\details\n${ticks}`).body, `Ticks.\n\n${ticks}`,
    'words with a backtick keep the tildes: MDX reads no such fence of backticks');
  const quoted = '```fortran title="With \\param lines"\n!> \\param[in] a the \\note\nfunction add(a, b)\n```';
  eq(doxygen(`\\brief Adds.\n\\details\n${quoted}`).body, `Adds.\n\n${quoted.replace('fortran', 'f90')}`,
    'the commands in a fence start no section');
  eq(doxygen('\\param[in] a as in\n  ```fortran title="a.f90"\n  call s(a)\n  ```').params.a,
    'as in\n\n```f90 title="a.f90"\ncall s(a)\n```', "an indented fence under a \\param stays in the argument's text");
  ok(doxygen('\\brief Solves.\n\n```call s``` solves it.\n```\nx = 1\n```').body
    .endsWith(' solves it.\n\n```f90\nx = 1\n```'), 'a line that opens with inline ```code``` opens no fence');
  const nested = '````text\n```\nx = 1\n```\n````';
  eq(doxygen(`\\brief Nested.\n\n${nested}`).body, `Nested.\n\n${nested}`, 'a fence of four marks holds one of three');
  eq(['A.\n', '\\brief A.\n'].map((a) => renderDoc(block(`${a}\n\`\`\`math\nx\n\`\`\``), { math: 'code' }).body),
    Array(2).fill('A.\n\n```text\nx\n```'), 'maths as code: a ```math block is text');

  // ---- a summary holds no code: a block ends the brief, and the first paragraph is one of prose
  for (const code of ['```fortran title="x.f90"\ncall s(x)\n```', '\\code\ncall s(x)\n\\endcode', '<pre>\ncall s(x)\n</pre>',
    '\\verbatim\n  call s(x)\n    b = 1\n\\endverbatim']) {
    const d = doxygen(`\\brief Solves.\n\n${code}\n\nMore.`);
    ok(d.summary === 'Solves.' && /^Solves\.\n\n```(f90|text).*\ncall s\(x\)\n(  b = 1\n)?```\n\nMore\.$/.test(d.body),
      `a code block after a brief: ${JSON.stringify([d.summary, d.body])}`);
  }
  eq(['\\code\ncall s(x)\n\\endcode\n', ''].map((code) => doxygen(`\\brief Solves.\n${code}It writes x.\n\\details By hand.`).body),
    ['Solves.\n\n```f90\ncall s(x)\n```\n\nIt writes x.\n\nBy hand.', 'Solves. It writes x.\n\nBy hand.'],
    'a \\details after the text that follows a block, as after the brief: a paragraph of its own');
  for (const [text, summary] of [['~~~text\ncode\n~~~\n\nProse.', 'Prose.'], ['```text\none\n\ntwo\n```\n\nProse.', 'Prose.'],
    ['Prose.\n```text\ncode\n```\nMore.', 'Prose.'], ['```text\ncode\n```', '']]) {
    const d = renderDoc(block(text, 'before'));
    eq([d.style, d.summary, d.body], ['ford', summary, text], `the summary of ${JSON.stringify(text)}`);
  }
  // indented text in a block of HTML is prose: rendered text has its code in fences
  eq(renderDoc(block('<div class="abstract">\n    Solves sparse linear systems.\n</div>\n\nWritten by hand.', 'before')).summary,
    'Solves sparse linear systems.', 'the summary of an indented text in HTML');
  eq(['The energy is\n$$E = m c^2$$\nin full.', '\\brief The energy is \\f[ E = m c^2 \\f] in full.'].map((text) =>
    ['katex', 'code'].map((math) => plainText(renderDoc(block(text), { math }).summary))),
  Array(2).fill(Array(2).fill('The energy is E = m c^2 in full.')), 'a formula in a summary, as code without its language');
  eq(['``a\nb`` c', '`a\nb` c', '  ```latex\n  x\n  ``` c', 'a ```b\nc``` d', '```a ` b\nc``` d'].map((md) => plainText(md)),
    ['a b c', 'a b c', 'x c', 'a b c d', 'a ` b c d'], 'a code span over two lines keeps both; a fenced block loses its first alone');

  // ---- HTML: phrasing tags pair within their paragraph, block elements stand as blocks, the rest is text
  eq(safeMarkdown('Valid when a<b and b>c holds.'), 'Valid when a&lt;b and b>c holds.', 'a comparison is not a tag');
  eq(safeMarkdown('Unclosed <b>bold and <i>it</i>.'), 'Unclosed &lt;b&gt;bold and <i>it</i>.', 'a tag that does not pair is text');
  eq(safeMarkdown('See <div>a block</div> here.'), 'See\n\n<div>a block</div>\n\nhere.', 'a block element in a paragraph stands on its own');
  eq(safeMarkdown('<table><tr><td>a<td>b</table>'), '<table><tbody><tr><td>a</td><td>b</td></tr></tbody></table>', 'left-out end tags and <tbody> added');
  eq(safeMarkdown('<ul>\n<li>one\n<li>two\n</ul>'), '<ul>\n\n<li>one </li>\n\n<li>\n\ntwo\n\n</li>\n\n</ul>', 'a list over lines');
  eq(safeMarkdown('a <td>x</td> b'), 'a x b', 'table parts outside a table are dropped, as a browser drops them');
  eq(safeMarkdown('text<p>more'), 'text\n\nmore', '<p> is a paragraph break');
  eq(safeMarkdown('<a href="https://x.org">https://x.org</a>'), '[https://x.org](https://x.org)', '<a href> becomes a Markdown link (no autolink nested in it)');
  eq(safeMarkdown(`<span title='say "hi"'>x</span>`), '<span title="say &quot;hi&quot;">x</span>', 'an attribute with a quote');
  eq(safeMarkdown('<td nowrap>'), '', 'a boolean attribute is an attribute');
  eq(safeMarkdown('<https://a.org/{u}/x>'), '[https://a.org/\\{u\\}/x](https://a.org/{u}/x)', 'an autolink with braces');
  eq(safeMarkdown('Visible.\n<!--\nTODO secret {x}\n-->\nAfter.'), 'Visible.\n\nAfter.', 'a comment over lines is dropped');
  eq(safeMarkdown('The marker <!-- starts nothing.'), 'The marker &lt;!-- starts nothing.', 'an unclosed comment is text');
  eq(safeMarkdown('![logo](|media|/logo.png) and ![](rel.png) and ![x](https://x.org/x.png)'), '*logo* and  and ![x](https://x.org/x.png)', 'an image a site cannot import is its alt text');

  // ---- import and export, headings, lists
  eq(safeMarkdown('```fortran\nimport :: dp\n```\nexport the results'), '```f90\nimport :: dp\n```\n&#101;xport the results', 'export at the start of any line is not ESM; code keeps import');
  eq(renderDoc(block('\\[ a = b \\] import x')).body, '$$\na = b\n$$\n&#105;mport x', 'nor after a display formula');
  eq(safeMarkdown('Intro.\n#\nText.\n\n## ##'), 'Intro.\n\nText.', 'an ATX heading with no text ends the paragraph');
  eq(safeMarkdown('# Interop with C#\n\n## Title ##'), '**Interop with C#**\n\n**Title**', 'closing hashes');
  {
    const t0 = Date.now();
    eq(safeMarkdown(`# ${'x'.repeat(20)}${' '.repeat(5000)}y`), `**${'x'.repeat(20)}${' '.repeat(5000)}y**`, 'a heading with a long run of blanks');
    ok(Date.now() - t0 < 500, 'is read in linear time');
  }
  eq(safeMarkdown('- a\n\n    para of a\n\n- b'), '- a\n\n    para of a\n\n- b', 'a list item continued after a blank line (FORD nests lists 4 columns a level)');
  eq(safeMarkdown('- a\n\n        code'), '- a\n\n    ```text\n    code\n    ```', 'code in a list item is 8 columns in');
  eq(safeMarkdown('```text\n@note x\n```'), '```text\n@note x\n```', 'fenced code is left alone');
  eq(safeMarkdown('Further Details\n~~~~~~~~~~~~~~~\ntext'), 'Further Details\n~~~~~~~~~~~~~~~\ntext\n~~~~~~~~~~~~~~~',
    'a fence the doc leaves open is closed by as long a run (a LAPACK-style ~~~ underline is a fence to Markdown)');
  eq(safeMarkdown('```fortran\nx = 1'), '```f90\nx = 1\n```', 'and a short one by its own run');
  eq(safeMarkdown('- a list item\n\n    ```fortran\n    a = 1'), '- a list item\n\n    ```f90\n    a = 1\n    ```',
    'and one opened in a list item inside the item, as far in as the line that opened it');
  // MDX ends a list item at a line left of its text, and a fence in the item with it: the fence closes in the item
  eq(safeMarkdown('- a list item\n\n    ```fortran\n    a = 1\n\nSee {x}.'),
    '- a list item\n\n    ```f90\n    a = 1\n    ```\n\nSee \\{x\\}.', 'before the text that ends the item, which is text');
  eq(safeMarkdown('- outer\n    - inner\n\n        ```fortran\n        a = 1\n\n    more of outer\n- next'),
    '- outer\n    - inner\n\n        ```f90\n        a = 1\n        ```\n\n    more of outer\n- next', 'in a nested list');
  eq(safeMarkdown('- item\n\n    ```fortran\n    a = 1\n```\nafter'), '- item\n\n    ```f90\n    a = 1\n    ```\nafter',
    'a closer left of the item\'s text is moved into the item');
  eq([safeMarkdown('- item\ncarried on\n\n    ```fortran\n    a = 1\nafter'), safeMarkdown('```fortran\n- x\na = 1\n```'),
    safeMarkdown('1. item\n\n  ```fortran\na = 1\n```')],
  ['- item\ncarried on\n\n    ```f90\n    a = 1\n    ```\nafter', '```f90\n- x\na = 1\n```', '1. item\n\n  ```f90\na = 1\n```'],
  'a line that carries on an item\'s paragraph keeps the item; a fence outside any item holds lines at the margin');
  ok(!renderDoc(block('Text.\n\n```text\n@note this is code\n```')).body.includes('Callout'), 'a @note in code is code');
  eq(attr('attrs', "= '&lt;'"), " attrs=\"= '&amp;lt;'\"", 'an ampersand in a quoted attribute');

  // ---- plain text
  eq(plainText('Solver &mdash; &#x2014; &#128512; &amp;mdash; &#9999999;'), 'Solver — — \u{1F600} &mdash; �', 'character references in plain text');
  eq(plainText('Don\\`t call `foo` twice[^1].'), 'Don`t call foo twice.', 'escaped backticks and footnote marks');

  // ---- URLs, entities and HTML in Doxygen text
  {
    const d = renderDoc(block('\\brief Uses LU, see https://en.wikipedia.org/wiki/LU_decomposition for details.', 'before'));
    ok(d.summary.includes('](https://en.wikipedia.org/wiki/LU_decomposition)'), 'a bare URL becomes a link, its href as written');
    const h = renderDoc(block("\\brief Returns 1 if x &lt; 0, else&nbsp;0; x<sup>2</sup><br>next, <a href='https://x.org'>here</a>.", 'before'));
    eq(h.summary, 'Returns 1 if x &lt; 0, else 0; x<sup>2</sup><br />next, [here](https://x.org).', 'Doxygen entities, phrasing tags and links');
    const c = renderDoc(block('\\brief Commands.\n\\pre x is set\n\\li first\n\\li second\n\\callgraph\nUse \\c .true. or \\b (optional).', 'before'));
    ok(c.body.includes('**Precondition:** x is set') && c.body.includes('- first\n- second') && !c.body.includes('callgraph') && c.body.includes('`.true.`'), 'Doxygen \\pre, \\li, \\callgraph and \\c .true.');
    const md = renderDoc(block('\\brief Markdown in Doxygen.\n\n```fortran\ncall solve(a, b)\n```\n- item one\n- item two\n\nThis is **important**, but A**T and B**H are not.', 'before'));
    ok(md.body.includes('```f90\ncall solve(a, b)\n```') && md.body.includes('- item one\n- item two') && md.body.includes('This is **important**, but A\\*\\*T and B\\*\\*H'), "Doxygen's Markdown: fences, lists and emphasis, but not LAPACK's exponents");
  }

  // ---- footnotes and link definitions stay with their doc
  {
    const d = renderDoc(block('First[^1] and [docs].\n\n[^1]: A note.\n\n[docs]: https://x.org'), { ns: 'n4' });
    ok(d.body.includes('First[^n4-1]') && d.body.includes('[^n4-1]: A note.') && d.body.includes('[docs][n4-docs]') && d.body.includes('[n4-docs]: https://x.org'), 'labels take the namespace');
  }
  {
    const ir = parseSource('module m\n  integer :: a\n  !! doc for a\n  !> doc for b\n  integer :: b\nend module\n', { root: out });
    const docs = (id) => ir.entities[id].doc?.blocks.map((b) => b.lines.join('|'));
    eq([docs('module:m/variable:a'), docs('module:m/variable:b')], [[' doc for a'], [' doc for b']], 'a `!>` line after a `!!` block documents the next item');
    const meta = renderDoc(block('  author: A. Person\n  version: experimental\n\nThe text.'));
    eq([meta.meta, meta.summary], [{ author: 'A. Person', version: 'experimental' }, 'The text.'], 'indented FORD metadata');
    const joined = renderDoc([{ dir: 'after', line: 3, lines: [' the vector'], inline: true }, { dir: 'after', line: 4, lines: [' of values, continued.'] }]);
    eq(joined.body, 'the vector\nof values, continued.', 'a trailing doc continued on the next line is one paragraph');
  }

  // ---- FORD
  {
    const d = renderDoc(block('author: A. Person\ndate: 2026\n\nThe module, with \\( A x = b \\).\n\n@note\nA note.\n@endnote\n\nSee [[dense_matrix]] and [[other]].'), { resolve: (n) => (n === 'dense_matrix' ? '/x#dense_matrix' : null) });
    eq(d.style, 'ford', 'FORD style');
    eq(d.meta, { author: 'A. Person', date: '2026' }, 'FORD metadata');
    ok(d.body.includes('$A x = b$'), 'FORD inline maths');
    ok(d.body.includes('<Callout type="info" title="Note">\n\nA note.\n\n</Callout>'), '@note becomes a Callout');
    ok(d.body.includes('[`dense_matrix`](/x#dense_matrix)') && d.body.includes('`other`'), '[[links]] resolve, or become code');
    eq(d.summary, 'The module, with $A x = b$.', 'summary is the first paragraph');
    ok(d.body.includes('<small>Author: A. Person · Date: 2026</small>'), 'metadata line');
  }
  {
    const d = renderDoc(block('deprecated: use solve2 instead\n\nOld solver.'));
    ok(d.deprecated && d.body.startsWith('<Callout type="warn" title="Deprecated">'), 'FORD deprecated');
    const bad = renderDoc(block('DEPRECATED: this is not metadata FORD can parse, so it stays text'));
    ok(bad.body.length > 0, 'a metadata-like line never throws the doc away');
  }

  // ---- Doxygen
  {
    const blocks = [
      { dir: 'before', line: 1, lines: [' @file x.f90', ' @brief The file.'] },
      { dir: 'before', line: 4, lines: [' @brief Eigenvalues with \\c zheevd.', ' @param[in,out] a the matrix', ' @param[out] w eigenvalues', ' @returns nothing', ' @note Careful.', ' @see zheevd', ' @author A. Person'] },
    ];
    const d = renderDoc(blocks);
    eq(d.style, 'doxygen', 'Doxygen style');
    eq(d.summary, 'Eigenvalues with `zheevd`.', 'brief, with \\c as code; the @file block is dropped');
    eq(d.params, { a: 'the matrix', w: 'eigenvalues' }, 'params');
    eq(d.paramIntents, { a: 'inout', w: 'out' }, 'param intents');
    eq(d.returns, 'nothing', 'returns');
    ok(d.body.includes('<Callout type="info" title="Note">') && d.body.includes('**See also:** `zheevd`'), 'note and see');
    eq(d.meta.author, 'A. Person', 'author');
    const blas = renderDoc(block('\\brief \\b DGEMM\n\n\\par Purpose:\n\\verbatim\n\n DGEMM  performs one of the matrix-matrix operations.\n\\endverbatim', 'before'), { name: 'DGEMM' });
    eq(blas.summary, 'DGEMM performs one of the matrix-matrix operations.', "BLAS's bare \\brief \\b NAME takes the first Purpose sentence");
  }

  // ---- LAPACK
  {
    const d = renderDoc(block([
      '\\brief <b> DGESV computes the solution to A * X = B</b>',
      '\\param[in] N',
      '\\verbatim',
      '         N is INTEGER',
      '         The order of the matrix A.  N >= 0.',
      '\\endverbatim',
      '\\param[out] INFO',
      '\\verbatim',
      '         INFO is INTEGER',
      '         = 0:  successful exit',
      '         < 0:  if INFO = -i, the i-th argument had an illegal value',
      '\\endverbatim',
      '\\ingroup gesv',
    ].join('\n'), 'before'));
    eq(d.style, 'lapack', 'LAPACK style');
    eq(d.summary, '**DGESV computes the solution to A \\* X = B**', '<b> brief, escaped');
    eq(d.params.n, 'The order of the matrix A. N &gt;= 0.', 'argument prose; a bare "N is INTEGER" line says nothing the row does not');
    eq(d.paramTypes, { n: 'INTEGER', info: 'INTEGER' }, 'argument types from "X is …"');
    ok(d.params.info.startsWith('```text\n= 0:  successful exit\n< 0:'), 'a laid-out list stays a text block');
    const cont = renderDoc(block('\\param[out] IPIV\n\\verbatim\n   IPIV is INTEGER array, dimension\n   (min(M,N))\n   The pivot indices.\n\\endverbatim', 'before'));
    eq(cont.params.ipiv, '*IPIV is INTEGER array, dimension (min(M,N)).*\n\nThe pivot indices.', 'a type line that runs on to the next line');
    const opts = renderDoc(block("\\param[in] TRANS\n\\verbatim\n   TRANS is CHARACTER*1\n   Specifies the operation:\n   = 'N':  A * X = B\n   = 'T':  A**T * X = B\n\\endverbatim", 'before'));
    ok(opts.params.trans.includes("```text\nSpecifies the operation:\n= 'N':  A * X = B\n= 'T':  A**T * X = B\n```"), 'an option list keeps its lines');
    const blas = renderDoc(block('\\brief \\b DSCAL\n\n\\par Purpose:\n\\verbatim\n\n DSCAL scales a vector by a constant.\n\\endverbatim', 'before'), { name: 'DSCAL' });
    eq([blas.summary, (blas.body.match(/DSCAL scales/g) ?? []).length], ['DSCAL scales a vector by a constant.', 1], 'a summary made from Purpose is not repeated in the body');
    eq(d.group, 'gesv', '\\ingroup');
  }

  // ---- generated pages as MDX reads them: checked where @mdx-js/mdx can be imported, skipped, with one line, where
  // it cannot (it is not a dependency of the package)
  let mdx = null;
  try {
    mdx = await import('@mdx-js/mdx');
  } catch {
    console.log('MDX checks skipped: @mdx-js/mdx is not installed');
  }
  if (mdx) {
    // argument docs that leave a fence open, at the top level and in a list item (as FORD nests lists): each fence
    // closes in its own row, and the tags after it stay tags
    const src = [
      'module fences',
      'contains',
      '  subroutine add(a, b, c)',
      '    !> the first',
      '    !>',
      '    !> ```fortran',
      '    !> a = 1',
      '    integer, intent(inout) :: a',
      '    !> the second',
      '    !>',
      '    !> - a list item',
      '    !>',
      '    !>     ```fortran',
      '    !>     b = 2',
      '    integer, intent(in) :: b',
      '    !> the third, after both',
      '    integer, intent(in) :: c',
      '  end subroutine add',
      'end module fences',
    ].join('\n');
    // a page's body; each row of it: its name, then the code blocks inside it; why it does not compile, or ''
    const bodyOf = (text, file) => {
      const page = buildPages(parseSource(text, { root: out, path: file })).pages
        .find((p) => p.path === file.replace(/\.f90$/, '.mdx')).mdx;
      return page.slice(page.indexOf('\n---\n', 4) + 5);
    };
    const rowsOf = (body) => {
      try {
        const tree = mdx.createProcessor().parse(body);
        return nodesOf(tree, (n) => n.type === 'mdxJsxFlowElement' && n.name === 'FortranArg').map((n) => [
          n.attributes.find((a) => a.name === 'name')?.value,
          ...nodesOf(n, (c) => c.type === 'code').map((c) => c.value),
        ]);
      } catch (e) {
        return e.message;
      }
    };
    const errorOf = async (body) => {
      try {
        await mdx.compile(body);
        return '';
      } catch (e) {
        return e.message;
      }
    };
    // escaped text reads back as written, with no emphasis: underscores inside a word or not, stars, brackets
    const words = 'norm2_parallel and x_local, _OPENMP_, a__b, c_ d, _e and *f* or [g] DGETRF_2 dense_matrix_t_';
    const read = mdx.createProcessor().parse(escapeText(words));
    eq([nodesOf(read, (n) => n.type === 'emphasis' || n.type === 'strong').length,
      nodesOf(read, (n) => n.type === 'text').map((n) => n.value).join('')], [0, words],
    'text with underscores inside words and around them reads back as written, with no emphasis');
    const body = bodyOf(src, 'fences.f90');
    eq(rowsOf(body), [['a', 'a = 1'], ['b', 'b = 2'], ['c']],
      'a fence a doc leaves open closes in its own row, in a list item or not');
    eq(await errorOf(body), '', 'and the page compiles');
    // a fence left open in a list item that the doc goes on after, at the margin: MDX ends the item there
    const after = bodyOf([
      'module after',
      'contains',
      '  subroutine add(a, b, c)',
      '    !> - a list item',
      '    !>',
      '    !>     ```fortran',
      '    !>     a = 1',
      '    !>',
      '    !> See also the notes.',
      '    integer, intent(inout) :: a',
      '    !> - one',
      '    !>',
      '    !>     ```fortran',
      '    !>     b = 2',
      '    !> - two',
      '    integer, intent(in) :: b',
      '    !> the third, after both',
      '    integer, intent(in) :: c',
      '  end subroutine add',
      'end module after',
    ].join('\n'), 'after.f90');
    eq(rowsOf(after), [['a', 'a = 1'], ['b', 'b = 2'], ['c']],
      'a fence left open in a list item that the doc goes on after closes in its row');
    eq(await errorOf(after), '', 'and that page compiles');
  }

  // ---- the headings option (SPEC §2.9's guides, the overview's introduction): headings stay headings, with unique ids
  {
    const text = ['# Getting started', 'Read this {first}.', '', 'Setext *one*', '---', '', 'Two', 'lines', '---', '',
      '```text', '# not a heading', '```', '', '## Getting started', '', 'Top level', '===', '', '- an item', '', '#hashtag is text', '', '## Links: [[x]]'].join('\n');
    const d = renderDoc(block(text, 'before'), { headings: true, resolve: (n) => (n === 'x' ? '/x' : null) });
    eq(d.body.split('\n\n'), ['# Getting started [#getting-started]', 'Read this \\{first\\}.',
      '## Setext *one* [#setext-one]', 'Two\nlines', '---', '```text\n# not a heading\n```', '## Getting started [#getting-started_1]',
      '# Top level [#top-level]', '- an item', '#hashtag is text', '## Links: [`x`](/x) [#links-x]'],
    'ATX headings and setext ones, of a line, keep their depth and get ids, repeated ids a number; code, list items and '
      + '#text stay');
    eq(d.summary, 'Read this \\{first\\}.', 'the summary is the first paragraph, not a heading');
    eq(renderDoc(block('# Title\ntext', 'before')).body, '**Title**\n\ntext', 'without the option, a heading is a bold paragraph');
    eq([renderDoc(block('# The *fast* path\n\nRuns fast.', 'before')).summary,
      renderDoc(block('# Title\ntext on the next line', 'before')).summary,
      renderDoc(block('# The `a*b` op\n\nMultiplies.', 'before')).summary,
      renderDoc(block('**Bold** start and **bold** end.\n\nMore.', 'before')).summary],
    ['Runs fast.', 'text on the next line', 'Multiplies.', '**Bold** start and **bold** end.'],
    'without the option, a heading is passed over too: with emphasis or code in it, or with text on its next line; a '
      + 'paragraph that only starts and ends in bold is no heading');
    const ids = new Set(['modules']);
    eq([renderDoc(block('## Modules', 'before'), { headings: { ids } }).body,
      renderDoc(block('## Modules', 'before'), { headings: { ids } }).body, [...ids]],
    ['## Modules [#modules_1]', '## Modules [#modules_2]', ['modules', 'modules_1', 'modules_2']],
    'ids taken on the page are kept apart, and the docs of one page share them');
    // as FORD 7.0.13 has them, but that a repeated id gets a number and that {a, b} stays
    const named = ['## Own {#Own_Id}', '### solve', '### Closed ## {: #closed .x }', 'Below {#solve}', '---', 'In C#', '---', '### Set {a, b}',
      '### Ten {.x}', '<h3 class="x" id="html">Tag</h3>', '### Again {#Own_Id}', '### `code {#c}`', '### An odd one {#a]b}',
      '<h3 id="a]b">Tag</h3>'].join('\n\n').replace(/\n\n---/g, '\n---');
    eq(renderDoc(block(named, 'before'), { headings: true }).body.split('\n\n'), ['## Own [#Own_Id]', '### solve [#solve_1]',
      '### Closed [#closed]', '## Below [#solve]', '## In C# [#in-c]', '### Set \\{a, b\\} [#set-a-b]', '### Ten [#ten]', '### Tag [#html]',
      '### Again [#Own_Id_1]', '### `code {#c}` [#code-c]', '### An odd one [#an-odd-one]', '### Tag [#tag]'],
    'a heading has the id that its attributes give it, which one made of a text makes way for, and does not show them');
    const formulas = '## The $x^2$ of `f(x)`\n\n## \\(y_1 + \\alpha\\)\n\n$\\sum_{i=1}^{N} x_i$\n---';
    eq(['katex', 'code'].map((math) => [...renderDoc(block(formulas, 'before'), { headings: true, math }).body.matchAll(/ \[#(.*)\]$/gm)]
      .map((m) => m[1])), Array(2).fill(['the-x2-of-fx', 'y_1-alpha', 'sum_i1n-x_i']),
    "and one with a formula has its TeX in its id, as FORD 7.0.13's has");
    const images = ['![Build](https://a.org/b.svg "State") status', '[![b](b(1).svg)](https://a.org) The [plan](x.html)',
      'With ![alt](<a b.png>)', '![a][ref]Own', 'Code `![c](d)`'].map((t) => `## ${t}`).join('\n\n');
    eq([...renderDoc(block(images, 'before'), { headings: true }).body.matchAll(/ \[#(.*)\]$/gm)].map((m) => m[1]),
      ['status', 'the-plan', 'with', 'own', 'code-cd'], 'and nothing of an image, also of one that shows as its alt text');
    eq(renderDoc(block('Text.\n\n@note\n# In a note\n@endnote', 'before'), { headings: true }).body,
      'Text.\n\n<Callout type="info" title="Note">\n\n**In a note**\n\n</Callout>', 'a note\'s heading stays bold');
  }
}
