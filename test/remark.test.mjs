// remarkFortran (fumadocs-fortran/remark): [[links]], |aliases|, {!file!} and <auto-fortran> in a site's own pages,
// against a generated folder written by hand (test/fixtures/remark: a manifest whose inventory is in SPEC §2.6's
// format, a module page, a split unit's index page and parts, a page of external procedures, a media folder) and
// against the folder generate writes for examples/modern. Its options, sections, link kinds and syntax are checked
// everywhere, the syntax with remark's parser where it can be imported; the rest through fumadocs-mdx's pipeline, as
// test/fumadocs.test.mjs runs it (applyMdxPreset(withFortran(…)) and @mdx-js/mdx's compile), where fumadocs-core,
// fumadocs-mdx and @mdx-js/mdx can be imported, as in the docs site's node_modules. What cannot run is skipped with
// one line.
import fs from 'node:fs';
import path from 'node:path';
import { remarkFortran } from '../remark/index.js';
import { MANIFEST as READ, findLink, readInventory, sectionOf } from '../remark/inventory.js';
import { MANIFEST } from '../src/emit/generate.js';
import { generate, loadConfig } from '../src/index.js';

const optional = async (spec) => {
  try {
    return await import(spec);
  } catch {
    return null;
  }
};

/** The message of what `run` throws or rejects with, or '' when it does not. */
const failure = async (run) => {
  try {
    await run();
    return '';
  } catch (e) {
    return e.message;
  }
};

export default async function ({ ok, eq, here, out }) {
  const SITE = path.join(here, 'fixtures/remark/site');
  const API = path.join(SITE, 'content/api');

  // ---------------------------------------------------------------- the options, the manifest's name, the sections
  eq(READ, MANIFEST, "remarkFortran reads the manifest generate writes, by generate's name for it");
  const typeError = (options) => {
    try {
      remarkFortran(options);
      return '';
    } catch (e) {
      return `${e.name}: ${e.message}`;
    }
  };
  eq([typeError({ api: 'a' }), typeError({ api: ['a', 'b'], aliases: { x: 'y' }, root: '.' }), typeError()], ['', '', ''],
    'a folder or a list, aliases and a root; or no options');
  eq([typeError('a'), typeError({ api: 3 }), typeError({ api: ['a', ''] }), typeError({ aliases: { x: 1 } }),
    typeError({ root: '' }), typeError({ apis: 'a' })], [
    'TypeError: remarkFortran: options must be an object',
    'TypeError: remarkFortran: api must be a folder or a list of folders',
    'TypeError: remarkFortran: api must be a folder or a list of folders',
    'TypeError: remarkFortran: aliases must be an object of names and their text',
    'TypeError: remarkFortran: root must be a folder',
    'TypeError: remarkFortran: unknown option apis; the options are api, aliases and root',
  ], 'options of the wrong type, and an option it does not know (a misspelt api)');
  {
    const page = fs.readFileSync(path.join(API, 'linalg.mdx'), 'utf8');
    const solve = sectionOf(page, 'solve');
    ok(solve.startsWith('### solve [#solve]\n') && solve.endsWith('</FortranSource>') && !solve.includes('norm2 [#norm2]'),
      `a section: its heading up to the next heading of level 1 to 3: ${JSON.stringify(solve.slice(-40))}`);
    ok(solve.includes('## a line of code that starts as a heading would'), 'a line of fenced code that reads as a heading does not end it');
    eq(sectionOf(page, 'tol').split('\n').pop(), 'The tolerance of the solves.', 'the last section ends with the page');
    eq(sectionOf(page, 'point').split('\n')[0], '### point [#point]', 'the heading of the anchor, not one of the same text');
    eq(sectionOf(page, 'point-interface').split('\n').slice(-1)[0], 'Makes a point from its coordinates.',
      'and the heading of the other anchor, up to the next section');
    const head = sectionOf(page, '');
    ok(head.startsWith('<FortranBadges>') && head.endsWith('href="https://example.org/team/linalg/blob/v1.0/src/linalg.f90#L1-L60" />'),
      `no anchor: the page's head, without its front matter and banner, up to its first heading: ${JSON.stringify(head.slice(0, 40))}`);
    eq([sectionOf(page, 'nope'), sectionOf('---\ntitle: x\n---\n\n## Types\n', '')], [null, ''],
      'no heading of the anchor: null; a page with no head: empty');
    eq(sectionOf('```f90\nx = 1\n```\n\nText.\n\n## Types\n', ''), '```f90\nx = 1\n```\n\nText.', 'a head that opens with code');
    eq(sectionOf('### a [#a]\n\nText.\n\n#### Not the end\n\nMore.\n\n# The end\n', 'a'),
      '### a [#a]\n\nText.\n\n#### Not the end\n\nMore.', 'a heading of level 4 is part of the section, one of level 1 ends it');
    const listed = '### a [#a]\n\n- ```md\n  ## In code\n  ```\n1. ~~~md\n   # So is this\n   ~~~';
    eq([sectionOf(`${listed}\n\n### b [#b]\n\nText.\n`, 'a'), sectionOf(`${listed}\n\n### b [#b]\n\nText.\n`, 'b')],
      [listed, '### b [#b]\n\nText.'], 'code on the line of a list item\'s marker is code, and the heading after it ends the section');
  }

  // ---------------------------------------------------------------- [[name(kind)]], as the generated pages read it
  // LINK_KINDS (src/docs/index.js): FORD's kinds and synonyms, FORD's order between entities of one name, and its
  // fallback from subroutine and function to any procedure, on an inventory in another order than FORD's
  {
    const dir = path.join(out, 'remark-kinds');
    fs.mkdirSync(dir, { recursive: true });
    const e = (ref, kind) => ({ ref, kind, name: ref.split(/::|%/).pop(), url: `/docs/k/${ref.replace(/::|%/g, '/')}`,
      file: 'k.mdx', anchor: '' });
    fs.writeFileSync(path.join(dir, MANIFEST), JSON.stringify({
      generator: 'fumadocs-fortran', version: '0.9.0', baseUrl: '/docs/k', files: ['k.mdx'], inventory: {
        version: 1, aliases: {}, entities: [e('a::x', 'variable'), e('b::x', 'type'), e('x', 'module'), e('a::cb', 'absinterface'),
          e('a::run', 'subroutine'), e('a::t', 'type'), e('a::t%v', 'component'), e('a::t%go', 'binding'), e('a::e', 'enum'),
          e('a::red', 'enumerator')],
      },
    }));
    const inv = readInventory(dir);
    const at = (name, kind, child, childKind) => findLink(inv, { name, kind, child, childKind })?.ref ?? null;
    eq([at('x'), at('x', 'type'), at('x', 'variable'), at('x', 'module')], ['x', 'b::x', 'a::x', 'x'],
      "FORD's order between entities of one name, a module before a type before a variable, whatever the inventory's order");
    eq([at('cb', 'interface'), at('cb', 'procedure'), at('cb', 'proc'), at('cb', 'absinterface'), at('cb', 'subroutine')],
      ['a::cb', 'a::cb', 'a::cb', 'a::cb', 'a::cb'], "an abstract interface's body is an interface and a procedure too, as on "
        + 'the generated pages');
    eq([at('run', 'proc'), at('run', 'modproc'), at('run', 'function'), at('run', 'type'), at('run', 'thing')],
      ['a::run', 'a::run', 'a::run', null, null], "FORD's synonyms proc and modproc; a function that finds none takes any "
        + 'procedure, as FORD does; another kind finds none');
    eq([at('t', undefined, 'v', 'variable'), at('t', undefined, 'go', 'bound'), at('t', undefined, 'go', 'binding'),
      at('red', 'variable'), at('red', 'enum')], ['a::t%v', 'a::t%go', 'a::t%go', 'a::red', 'a::red'],
    "a component is a variable, bound is FORD's binding, and an enumerator is a variable and the enum's");
  }

  // ---------------------------------------------------------------- the syntax of {!file!}, with remark's parser
  const remark = await optional('remark');
  const remarkMdx = await optional('remark-mdx');
  if (!remark?.remark || !remarkMdx) {
    console.log('{!file!} syntax checks skipped: remark or remark-mdx is not installed');
  } else {
    const types = (tree) => tree.children.map((n) => (n.type === 'fortranInclude' ? `include ${n.value}` : n.type));
    const md = remark.remark().use(remarkFortran, { api: API, root: SITE });
    eq(types(md.parse('a\n\n{!  one.md  !}\n\n  {!two words.md!}  \n\nb\n{!three.md!}\nc\n')),
      ['paragraph', 'include one.md', 'include two words.md', 'paragraph', 'include three.md', 'paragraph'],
      '{!file!} on a line of its own, blanks around it and in the path, and between two lines of a paragraph');
    eq(types(md.parse('a {!x.md!}\n\n{!x.md!} b\n\n{!!}\n\n{! !}\n\n`{!x.md!}`\n\n```\n{!x.md!}\n```\n')),
      ['paragraph', 'paragraph', 'paragraph', 'paragraph', 'paragraph', 'code'],
      'not in a line of text, without a path, in code or in a code block');
    const node = md.parse('{!a!b.md!}\n').children[0];
    eq([node.type, node.value, node.position.start.offset, node.position.end.offset], ['fortranInclude', 'a!b.md', 0, 10],
      'a ! in the path, and the position of the line');
    eq(md.stringify(md.parse('{!x.md!}\n')), '{!x.md!}\n', 'written back as it was');
    const mdx = remark.remark().use(remarkMdx.default).use(remarkFortran, { api: API, root: SITE });
    eq(types(mdx.parse('{!x.md!}\n\n{1 + 1}\n\n<Callout>\n{!y.md!}\n</Callout>\n')), ['include x.md', 'mdxFlowExpression', 'mdxJsxFlowElement'],
      "in MDX, where {…} is an expression: an include line, MDX's expressions as they were, and an include in JSX");
    eq(types(mdx.parse('<Callout>\n{!y.md!}\n</Callout>\n').children[0]), ['include y.md'], 'the include in JSX');
    // below a list or a quote, with blank lines between or none, it ends them, as MDX's own {…} does
    const above = ['- a\n', '- a\n\n', '1. a\n\n\n', '- a\n  - b\n\n', '- # a\n', '-\n', '> a\n', '> a\n\n'];
    for (const [name, of] of [['Markdown', md], ['MDX', mdx]]) {
      eq(above.map((text) => types(of.parse(`${text}{!x.md!}\n\n{!y.md!}\n`)).join(', ')),
        above.map((text) => `${text[0] === '>' ? 'blockquote' : 'list'}, include x.md, include y.md`), `an include below a list or a quote, in ${name}`);
      eq(types(of.parse('- a\n  - b\n\n  {!x.md!}\n').children[0].children[0]), ['paragraph', 'list', 'include x.md'],
        `in an item, below the list in it, in ${name}`);
    }
  }

  // ---------------------------------------------------------------- through fumadocs-mdx's pipeline
  const real = await optional('../fumadocs/mdx.js');
  const preset = await optional('fumadocs-mdx/config');
  const mdx = await optional('@mdx-js/mdx');
  if (!real || !preset || !mdx) {
    console.log('remarkFortran checks through fumadocs-mdx skipped: fumadocs-core, fumadocs-mdx or @mdx-js/mdx is not installed');
    return;
  }
  const plugins = await import('fumadocs-core/mdx-plugins');
  const pluginName = (e) => (Array.isArray(e) ? e[0] : e);
  // the site's remarkFortran, with its own root and aliases, which withFortran moves first
  const own = (extra = {}, options = {}) => real.withFortran({
    graphs: true, ...options, remarkPlugins: [[remarkFortran, { api: API, root: SITE, ...extra }]],
  });
  const compile = async (options, value, { page = 'content/guide.mdx', data = {}, format, wrap } = {}) => {
    // remark-image reads an image's size from its file, rather than importing it: fumadocs-mdx 15 does so for the
    // 'runtime' environment, which 16 no longer passes on
    let processor = await preset.applyMdxPreset({ remarkImageOptions: { useImport: false }, ...options })('runtime');
    if (wrap) processor = wrap(processor);
    if (format) processor = { ...processor, format };
    return mdx.compile({
      value, path: path.join(SITE, page), data: { frontmatter: { title: 'Guide' }, unstable_runtimeOutputs: true, ...data },
    }, processor);
  };
  const hrefs = (file) => [...String(file).matchAll(/href: "([^"]*)"/g)].map((m) => m[1]);
  const toc = (file) => [...String(file).matchAll(/url: "(#[^"]*)"/g)].map((m) => m[1]);
  const records = (file) => file.data.structuredData.contents.map((r) => r.content);
  const messages = (file) => file.messages.map((m) => `${m.source}:${m.ruleId} ${m.line}:${m.column} ${m.reason}`);
  const rel = (p) => path.relative(SITE, p).split(path.sep).join('/');

  {
    // withFortran({ api }): first among fumadocs' remark plugins, before remarkHeading, remarkImage and remark-structure
    const { remarkPlugins } = await preset.applyMdxPreset(real.withFortran({ api: API }))('runtime');
    const at = (p) => remarkPlugins.findIndex((e) => pluginName(e) === p);
    eq([at(remarkFortran), remarkPlugins.filter((e) => pluginName(e) === remarkFortran).length], [0, 1],
      "withFortran({ api }): remarkFortran first in fumadocs' list, once");
    ok([plugins.remarkHeading, plugins.remarkImage, plugins.remarkStructure].every((p) => at(p) > 0),
      'before remarkHeading, remarkImage and remark-structure');
    eq(remarkPlugins[0][1], { api: API }, 'with the folders of api');
    const moved = (await preset.applyMdxPreset(own({}, { api: '/elsewhere' }))('runtime')).remarkPlugins;
    eq([pluginName(moved[0]) === remarkFortran, moved[0][1].root, moved[0][1].api, moved.filter((e) => pluginName(e) === remarkFortran).length],
      [true, SITE, API, 1], "the site's own remarkFortran moves first, with its options over withFortran's api");
  }

  // ---- a function form of remarkPlugins: the site's own remarkFortran moves first there too, so that what it puts in is
  // seen by fumadocs' plugins and by the site's, such as one that draws a language's code blocks (fumadocs-feynman's
  // remarkFeynman), which stop the build when they reach fumadocs' code blocks
  {
    const root = path.join(out, 'remark-function');
    fs.mkdirSync(root, { recursive: true });
    fs.writeFileSync(path.join(root, 'drawing.md'), '## A drawing [#drawing]\n\n```drawing\na -> b\n```\n');
    const element = (name, attributes = []) => ({ type: 'mdxJsxFlowElement', name, attributes, children: [] });
    const draw = () => (tree) => {
      tree.children = tree.children.map((n) => (n.type === 'code' && n.lang === 'drawing' ? element('Drawing') : n));
    };
    const fortran = [remarkFortran, { root }];
    const page = path.relative(SITE, path.join(root, 'page.mdx'));
    const made = (remarkPlugins, value) => compile(real.withFortran({ api: API, graphs: true, remarkPlugins }), value, { page });
    const drawn = await made((v) => [draw, fortran, ...v], '{!drawing.md!}\n\nSee [[solve]].\n');
    eq([toc(drawn), hrefs(drawn), String(drawn).includes('Drawing')], [['#drawing'], ['/docs/api/linalg#solve'], true],
      "a function form with remarkFortran after a plugin that draws a code block: an included file's block is drawn, and "
        + "withFortran's api gives the links");
    const embed = '## Guide [#guide]\n\n{!drawing.md!}\n\n<auto-fortran entity="linalg::solve" />\n';
    eq(String(await made((v) => [draw, ...v, fortran], embed)), String(await made((v) => [fortran, draw, ...v], embed)),
      'with remarkFortran last, the page that it gives first: heading ids, table of contents, graph and records');
    // a plugin that writes what remarkFortran reads goes in front of what withFortran's remarkPlugins make
    const writes = () => (tree) => {
      tree.children.push(element('auto-fortran', [{ type: 'mdxJsxAttribute', name: 'entity', value: 'norm2' }]));
    };
    const options = real.withFortran({ api: API });
    eq(toc(await compile({ ...options, remarkPlugins: (v) => [writes, ...options.remarkPlugins(v)] }, 'Text.\n')), ['#norm2'],
      "a plugin in front of what withFortran's remarkPlugins make runs before remarkFortran");
  }

  // ---- [[links]] and |aliases|
  {
    const file = await compile(own({ aliases: { gh: 'https://github.com/team', url: '/docs/v2' } }), [
      '## Guide [#guide]', '',
      'See [[solve]], [[point(type)]], [[point(interface)]], [[linalg:solve]], [[point:norm]], [[point:x(variable)]],',
      '[[ALPHA]], [[dtrids]], [[big:tol]], [[linalg(module)]], [[nope]], [[solve(type)]], [[solve(thing)]] and `[[solve]]`.', '',
      '```text', '[[solve]] |media|', '```', '',
      'The media are under |media|, the reference under |url|, the code on |gh|, and |unknown| stays.', '',
      '[a page](|page|/intro/index.html), [another](|page|/a/b.html#c) and [[[solve]] in a link](/x).',
    ].join('\n'));
    eq(hrefs(file), ['/docs/api/linalg#solve', '/docs/api/linalg#point', '/docs/api/linalg#point-interface', '/docs/api/linalg#solve',
      '/docs/api/linalg#point', '/docs/api/linalg#point', '/docs/api/big/alpha#alpha', '/docs/api/gtsv#dtrids', '/docs/api/big/alpha#tol',
      '/docs/api/linalg', '/docs/guides/intro', '/docs/guides/a/b#c', '/x'],
    '[[links]]: a name in any case, a kind choosing between a type and an interface, a child of a module and of a type, '
      + 'one with a kind, a part, an external procedure; |page|/a/b.html as the page');
    const text = records(file);
    eq(text[0], 'See `solve`, `point`, `point`, `linalg%solve`, `point%norm`, `point%x`,\n`ALPHA`, `dtrids`, `big%tol`, `linalg`, '
      + '`nope`, `solve`, `solve` and `[[solve]]`.', 'the search records: each link as its name in code, code as it was');
    eq(text.slice(1), ['The media are under ./api/media, the reference under /docs/v2, the code on '
      + 'https://github.com/team, and |unknown| stays.', 'a page, another and [[solve]] in a link.'],
    "aliases: the manifest's, the option's over them (url), one of no name as written; no [[link]] in a link's text");
    // FORD's synonyms and kinds read as the generated pages read them (LINK_KINDS)
    const kinds = await compile(own(), 'See [[solve(proc)]], [[point:norm(bound)]], [[solve(function)]], [[tol(variable)]] '
      + 'and [[norm2(procedure)]].\n');
    eq([hrefs(kinds), messages(kinds)], [['/docs/api/linalg#solve', '/docs/api/linalg#point', '/docs/api/linalg#solve',
      '/docs/api/linalg#tol', '/docs/api/linalg#norm2'], []],
    "a site's page reads [[name(kind)]] as the generated pages do: FORD's synonyms, and a function that finds none takes "
      + 'the procedure');
    ok(String(file).includes('[[solve]] |media|'), 'a code block as it was');
    eq(messages(file), [
      'fumadocs-fortran:link-unresolved 3:1 [[nope]]: no entity nope in the references of '
        + `${path.relative(process.cwd(), API).split(path.sep).join('/')}; it is left as code`,
      'fumadocs-fortran:link-unresolved 3:1 [[solve(type)]]: no entity solve (type) in the references of '
        + `${path.relative(process.cwd(), API).split(path.sep).join('/')}; it is left as code`,
      'fumadocs-fortran:link-unresolved 3:1 [[solve(thing)]]: thing is no kind FORD knows; it is left as code',
    ], 'a link that does not resolve: a warning at its line, with the rule link-unresolved');
  }

  // ---- {!file!}
  {
    const deps = [];
    const file = await compile(own(), [
      '## Guide [#guide]', '',
      '{!snippets/intro.md!}', '',
      '{!snippets/missing.md!}', '',
      '{!../../outside.md!}', '',
      '{!/etc/hostname!}', '',
      '{!snippets/loop.md!}',
    ].join('\n'), { data: { _compiler: { addDependency: (p) => deps.push(p) } } });
    eq(toc(file), ['#guide', '#included'], "an included file's heading is in the table of contents");
    eq(file.data.structuredData.headings.map((h) => h.id), ['guide', 'included'], 'and in the search records');
    eq(records(file), [
      'The included text links `solve` and names the ./api/media folder.',
      'Nested, relative to the file that includes it: `norm2`.',
      '{!snippets/missing.md!}', '{!../../outside.md!}', '{!/etc/hostname!}', 'Before the loop.', '{!loop.md!}',
    ], 'its content, without its front matter, with its links and aliases, and what it includes, relative to itself; '
      + 'the lines that include nothing stay');
    ok(hrefs(file).includes('/docs/api/linalg#norm2') && !String(file).includes('An included file'), 'the nested link; no front matter');
    const where = (p) => path.relative(process.cwd(), path.join(SITE, p)).split(path.sep).join('/');
    eq(messages(file), [
      `fumadocs-fortran:include-missing 5:1 {!snippets/missing.md!}: there is no file ${where('content/snippets/missing.md')}; the line is left as it is`,
      `fumadocs-fortran:include-outside-root 7:1 {!../../outside.md!}: ${where('../outside.md')} is not under the root, ${where('.')}; the line is left as it is`,
      `fumadocs-fortran:include-outside-root 9:1 {!/etc/hostname!}: /etc/hostname is not under the root, ${where('.')}; the line is left as it is`,
      `fumadocs-fortran:include-cycle 11:1 {!loop.md!}: ${where('content/snippets/loop.md')} includes itself; the line is left as it is (in ${where('content/snippets/loop.md')})`,
    ], "warnings: a missing file, one outside the root (refused, by a relative or an absolute path), a file that includes itself, at the page's line");
    eq(deps.map(rel).sort(), ['content/api/.fumadocs-fortran.json', 'content/snippets/intro.md', 'content/snippets/loop.md',
      'content/snippets/nested.md'], "the included files are dependencies of the page, for fumadocs-mdx's dev server, and "
      + 'so is the manifest that their links read');

    // a page that includes itself; a symbolic link under the root to a file outside it is refused too
    const root = path.join(out, 'remark-root');
    fs.mkdirSync(root, { recursive: true });
    fs.writeFileSync(path.join(out, 'remark-secret.md'), 'A secret.\n');
    fs.writeFileSync(path.join(root, 'plain.md'), 'Plain.\n');
    const selfSource = 'Itself:\n\n{!self.mdx!}\n';
    fs.writeFileSync(path.join(root, 'self.mdx'), selfSource);
    const self = await mdx.compile({ value: selfSource, path: path.join(root, 'self.mdx'), data: { frontmatter: {} } },
      await preset.applyMdxPreset(real.withFortran({ remarkPlugins: [[remarkFortran, { root }]] }))('runtime'));
    eq([records(self), self.messages.map((m) => `${m.ruleId} ${m.line}`)], [['Itself:', '{!self.mdx!}'], ['include-cycle 3']],
      'a page that includes itself');
    let linked = true;
    try {
      fs.symlinkSync(path.join(out, 'remark-secret.md'), path.join(root, 'escape.md'));
    } catch {
      linked = false;
    }
    if (!linked) console.log('the check of a symbolic link out of the root skipped: no symbolic link can be made here');
    else {
      const through = await mdx.compile({ value: '{!plain.md!}\n\n{!escape.md!}\n', path: path.join(root, 'page.mdx'), data: { frontmatter: {} } },
        await preset.applyMdxPreset(real.withFortran({ remarkPlugins: [[remarkFortran, { root }]] }))('runtime'));
      eq([records(through), through.messages.map((m) => m.ruleId)], [['Plain.', '{!escape.md!}'], ['include-outside-root']],
        'a symbolic link under the root to a file outside it: refused');
    }
  }

  // ---- an included file's relative links, images and definitions, relative to its folder, made relative to the page
  // that includes it, as an embedded section's are, and what it includes from its own; a site path, an anchor and an
  // address with an alias stay as they were
  {
    const root = path.join(out, 'remark-rebase');
    const deep = path.join(root, 'content/snippets/deep');
    fs.mkdirSync(path.join(deep, 'more'), { recursive: true });
    fs.copyFileSync(path.join(API, 'media/logo.png'), path.join(deep, 'logo.png'));
    fs.writeFileSync(path.join(deep, 'part.md'), [
      'See [the data](./data.csv#L2), [the notes](../notes.txt), [a site page](/docs/x), [here](#top), '
        + '[the media](|media|/x.png) and [the defs][d].', '',
      '![The logo](./logo.png)', '',
      '[d]: defs.txt', '',
      '{!more/inner.md!}', '',
    ].join('\n'));
    fs.writeFileSync(path.join(deep, 'more/inner.md'), 'Inner [data](inner.csv).\n');
    const options = real.withFortran({ remarkPlugins: [[remarkFortran, { api: API, root }]] });
    const included = async (page, line) => {
      const file = String(await compile(options, `${line}\n`, { page }));
      return [hrefs(file), file.match(/src: "([^"]*)"/)?.[1], file.includes('width: "3"') && file.includes('height: "2"')];
    };
    // |media|, the path from the page to the manifest's media folder
    const media = (dir) => `${path.relative(dir, path.join(API, 'media')).split(path.sep).join('/')}/x.png`;
    const page = (p) => path.relative(SITE, path.join(root, p));
    eq([await included(page('content/guide.mdx'), '{!snippets/deep/part.md!}'),
      await included(page('content/deep/page.mdx'), '{!../snippets/deep/part.md!}')], [
      [['./snippets/deep/data.csv#L2', './snippets/notes.txt', '/docs/x', '#top', media(path.join(root, 'content')),
        './snippets/deep/defs.txt', './snippets/deep/more/inner.csv'], './snippets/deep/logo.png', true],
      [['../snippets/deep/data.csv#L2', '../snippets/notes.txt', '/docs/x', '#top', media(path.join(root, 'content/deep')),
        '../snippets/deep/defs.txt', '../snippets/deep/more/inner.csv'], '../snippets/deep/logo.png', true],
    ], "{!file!}: its relative links, image and definition made relative to the page, so remark-image reads the image "
      + 'beside the file; a nested include rebased from its own folder; a site path, an anchor and |media| as they were');
  }

  // ---- <auto-fortran entity="…" />
  {
    const deps = [];
    const page = [
      '## Guide [#guide]', '',
      '<auto-fortran entity="linalg::solve" />', '',
      '<auto-fortran entity="NORM2" />', '',
      '<auto-fortran entity="point%norm" />', '',
      '<auto-fortran entity="linalg::point(interface)" />', '',
      '<auto-fortran entity="big::alpha" />', '',
      '<auto-fortran entity="dtrids" />', '',
      '<auto-fortran entity="linalg" />', '',
      'After.',
    ].join('\n');
    const file = await compile(own(), page, { data: { _compiler: { addDependency: (p) => deps.push(p) } } });
    eq(toc(file), ['#guide', '#solve', '#norm2', '#point', '#point-interface', '#alpha', '#dtrids'],
      "the embedded headings are in the table of contents, with their pages' ids");
    eq(file.data.structuredData.headings.map((h) => `${h.id} ${h.content}`), ['guide Guide', 'solve solve', 'norm2 norm2', 'point point',
      'point-interface point', 'alpha alpha', 'dtrids DTRIDS'], 'and in the search records');
    const sd = file.data.structuredData.contents.map((r) => `${r.heading}: ${r.content}`);
    eq(sd, [
      'solve: Solves the system of the matrix a for the right-hand side b. See `norm2`.',
      'solve: The matrix. On exit, its factors.', 'solve: The right-hand side. On exit, the solution.',
      'norm2: The 2-norm of a vector.',
      'point: A point of the plane.', 'point: **Components:** `x`, `y`; **Bindings:** `norm`',
      'point-interface: Makes a point from its coordinates.',
      "alpha: The first of the big unit's procedures.",
      'dtrids: **DTRIDS** solves a tridiagonal system by the Thomas algorithm.',
      'dtrids: Dense linear algebra: points, solves and norms.', 'dtrids: After.',
    ], "each section's text under its heading; a binding gives its type's section, a split unit's entity its part's, "
      + "a unit its page's head; no graph, no source block");
    const js = String(file);
    ok(js.includes('FortranArgs') && js.includes('Mermaid') && js.includes('https://example.org/team/linalg/blob/v1.0/src/linalg.f90#L20-L24'),
      "the sections' components, their graph as a Mermaid element, and their source block");
    eq(deps.map(rel).sort(), ['content/api/.fumadocs-fortran.json', 'content/api/big/alpha.mdx', 'content/api/gtsv.mdx', 'content/api/linalg.mdx'],
      'the manifest and the generated pages are dependencies of the page');
    // the search levels apply to the embedded sections as to the page
    const levels = await compile(own({}, { search: 'arguments' }), '<auto-fortran entity="linalg::solve" />');
    eq(records(levels), ['Solves the system of the matrix a for the right-hand side b. See `norm2`.', 'a: The matrix.', 'b: The right-hand side.'],
      "withFortran's search level: the embedded argument table as one record per documented argument");

    const fails = async (value, name = 'content/guide.mdx') => failure(() => compile(own(), value, { page: name }));
    const shownApi = path.relative(process.cwd(), API).split(path.sep).join('/');
    const pageName = path.relative(process.cwd(), path.join(SITE, 'content/guide.mdx')).split(path.sep).join('/');
    eq(await fails('Text.\n\n<auto-fortran entity="linalg::nope" />\n'),
      `${pageName}: <auto-fortran entity="linalg::nope" />: no entity linalg::nope in the references of ${shownApi}`,
      'an unknown entity fails the build, with its name and the page');
    eq(await fails('<auto-fortran entity="point" />\n'), `${pageName}: <auto-fortran entity="point" />: point names 2 entities; write `
      + 'linalg::point(type) or linalg::point(interface)', 'a name of two entities in one module fails, and says how to choose');
    eq(await fails('<auto-fortran entity="tol" />\n'), `${pageName}: <auto-fortran entity="tol" />: tol names 2 entities; write `
      + 'linalg::tol or big::tol', 'a name in two modules');
    ok((await fails('<auto-fortran entity="stale" />\n')).endsWith('has no heading #stale for linalg::stale: generate the reference again'),
      'an entity whose heading is not in its page: the reference is stale');
    ok((await fails('<auto-fortran entity="away" />\n')).endsWith('gives linalg::away no file in its folder'),
      'an inventory that names a file outside its folder');
    eq(await fails('Text <auto-fortran entity="solve" /> more.\n'), `${pageName}: <auto-fortran> goes on a line of its own, as a block: `
      + 'it puts a section of a generated page in its place', 'an embed in a line of text');
    eq(await fails('<auto-fortran />\n'), `${pageName}: <auto-fortran> needs the entity to embed, as text: <auto-fortran `
      + 'entity="linalg::solve" />', 'an embed without its entity');
  }

  // ---- a page that fails has its dependencies too, and under Next.js (NEXT_RUNTIME) what the page lacks is one of them:
  // Next.js keeps a page's result between builds, and compiles it again once that is there. Vite's dev server stops the
  // page at a file that is not there.
  {
    const site = path.join(out, 'remark-later');
    fs.mkdirSync(path.join(site, 'api', 'folder'), { recursive: true });
    fs.writeFileSync(path.join(site, 'api', MANIFEST), JSON.stringify({ generator: 'fumadocs-fortran', version: '0.9.0', baseUrl: '/api',
      files: ['m.mdx'], inventory: { version: 1, aliases: {}, entities: [{ ref: 'm::f', kind: 'function', name: 'f', url: '/api/m#f',
        file: 'm.mdx', anchor: '' }] } }));
    const depsOf = async (value, folder = 'api', options = {}) => {
      const deps = new Set();
      await failure(async () => mdx.compile({ value, path: path.join(site, 'page.mdx'), data: { frontmatter: {},
        _compiler: { addDependency: (p) => deps.add(path.relative(site, p).split(path.sep).join('/')) } } },
      await preset.applyMdxPreset(real.withFortran({ api: path.join(site, folder), ...options }))('runtime')));
      return [...deps];
    };
    const lacking = async () => [await depsOf('<auto-fortran entity="nope" />\n'), await depsOf('<auto-fortran entity="f" />\n'),
      await depsOf('{!later.md!}\n'), await depsOf('See [[f]].\n', 'none'),
      await depsOf('```fortran\ncall f()\n```\n', 'none', { codeLinks: true })];
    const manifest = `api/${MANIFEST}`;
    const [cwd, runtime] = [process.cwd(), process.env.NEXT_RUNTIME];
    process.chdir(site);
    try {
      delete process.env.NEXT_RUNTIME;
      eq(await lacking(), [[manifest], [manifest], [], [], []], 'a page that fails depends on the manifest it read');
      process.env.NEXT_RUNTIME = 'nodejs';
      eq(await lacking(), [[manifest], [manifest, 'api/m.mdx'], ['later.md'], ...Array(2).fill([`none/${MANIFEST}`])],
        'under Next.js also on a generated page, an included file and a reference that are not there: links in text and in code');
      // Turbopack stops the whole build at a folder, a path through a file, a name too long and a path outside its root
      eq([await depsOf(`{!api!}\n\n{!api/${MANIFEST}/part.md!}\n\n{!${'x'.repeat(400)}.md!}\n`),
        await depsOf('{!../later.md!}\n', 'api', { remarkPlugins: [[remarkFortran, { root: out }]] })], [[], []],
      'on none that Turbopack would stop at');
    } finally {
      process.chdir(cwd);
      if (runtime === undefined) delete process.env.NEXT_RUNTIME;
      else process.env.NEXT_RUNTIME = runtime;
    }
  }

  // ---- after fumadocs-mdx's remarkInclude, which comes first: an included page's links and embeds get the same
  const include = await optional('fumadocs-core/mdx-plugins/remark-include');
  if (!include?.remarkInclude) console.log("checks after fumadocs' remarkInclude skipped: fumadocs-core has none");
  else {
    const file = await compile(own(), '<include>./snippets/embed.mdx</include>\n', {
      wrap: (p) => ({ ...p, remarkPlugins: [include.remarkInclude, ...p.remarkPlugins] }),
    });
    eq([toc(file), records(file)], [['#norm2'], ['An included page links `solve` and embeds:', 'The 2-norm of a vector.']],
      "fumadocs' <include>: its links and its embeds, as remarkInclude runs first");
  }

  // ---- |media|: the inventory's alias is ./media, the media folder beside the manifest (SPEC §0.6), and each page gets
  // the path from itself to there, which remark-image reads an image by; an embedded section's relative links and
  // images, relative to its generated page, are made relative to the page that embeds it
  {
    const said = async (page) => records(await compile(own(), 'The media are under |media|.\n', { page }))[0];
    eq([await said('content/guide.mdx'), await said('content/deep/er/page.mdx'), await said('content/api/notes.mdx'),
      await said('top.mdx')], ['The media are under ./api/media.', 'The media are under ../../api/media.',
      'The media are under ./media.', 'The media are under ./content/api/media.'],
    "|media|: the path from each page to the manifest's media folder");
    eq(await (async () => records(await compile(own({ aliases: { media: '../static/media' } }), 'Under |media|.\n')))(),
      ['Under ../static/media.'], "the site's own |media|, an option, as written");
    // remark-image finds the image there: it reads its size from the file (its width and height in the page)
    const logo = String(await compile(own(), '![The logo](|media|/logo.png)\n'));
    ok(logo.includes('src: "./api/media/logo.png"') && logo.includes('width: "3"') && logo.includes('height: "2"'),
      `an image through |media|: remark-image reads the file the path names: ${logo.match(/src: "[^"]*"/)?.[0]}`);
    const drawn = async (page) => {
      const file = String(await compile(own(), '<auto-fortran entity="big::draw" />\n', { page }));
      return [hrefs(file), file.match(/src: "([^"]*)"/)?.[1], file.includes('width: "4"') && file.includes('height: "3"')];
    };
    eq([await drawn('content/guide.mdx'), await drawn('content/deep/page.mdx')], [
      [['./api/media/solution.csv#L2', '/docs/guides/plots'], './api/media/plot.png', true],
      [['../api/media/solution.csv#L2', '/docs/guides/plots'], '../api/media/plot.png', true],
    ], "an embedded section's relative link and image, relative to its part page (../media/), made relative to the page "
      + 'that embeds it; a site path stays');
  }

  // ---- an embed from the folder generate writes for examples/modern (the Showcase's config), whose sections hold maths:
  // remark-math in the processor, as withFortran's math puts it there
  {
    const remarkMath = (await optional('remark-math'))?.default;
    const rehypeKatex = (await optional('rehype-katex'))?.default;
    if (!remarkMath || !rehypeKatex) console.log('the embed from examples/modern skipped: remark-math or rehype-katex is not installed');
    else {
      const api = path.join(out, 'remark-modern', 'api');
      const repo = path.resolve(here, '..');
      const config = await loadConfig({ cwd: repo, config: 'docs/showcase.config.mjs', cli: { output: { dir: api } } });
      await generate(config.generate);
      const options = real.withFortran({ graphs: true, math: { remarkMath, rehypeKatex }, api });
      const file = await compile(options, ['## Embedded [#embedded]', '',
        '<auto-fortran entity="solver_kernels::norm2_parallel" />', '', '<auto-fortran entity="dense_matrix" />', '',
        'See [[dense_matrix]], [[solve_dense(interface)]], [[solver_kernels(module)]], [[dense_matrix:matvec]] and [[nowhere]].',
      ].join('\n'));
      const page = fs.readFileSync(path.join(api, 'solver_kernels.mdx'), 'utf8');
      const own = [...sectionOf(page, 'norm2_parallel').matchAll(/href[=:] ?"([^"]*)"/g)].map((m) => m[1]);
      const base = '/docs/showcase/modern/solver_kernels';
      ok(own.some((h) => /#L\d+-L\d+$/.test(h)) && own.every((h) => hrefs(file).includes(h)),
        `examples/modern: the embedded section's links, its source block's among them: ${own.join(' ')}`);
      eq([toc(file).slice(0, 3), hrefs(file).slice(-4)], [['#embedded', '#norm2_parallel', '#dense_matrix'],
        [`${base}#dense_matrix`, `${base}#solve_dense`, base, `${base}#dense_matrix`]],
      "examples/modern: the sections' headings in the table of contents, and the page's links to its entities");
      ok(String(file).includes('katex') && /\$\$/.test(sectionOf(page, 'norm2_parallel') + sectionOf(page, '')),
        'with remark-math in the processor, the maths of the embedded sections is set by KaTeX');
      eq(messages(file).map((m) => m.split(' ')[0]), ['fumadocs-fortran:link-unresolved'], '[[nowhere]]: a warning');
    }
  }

  // ---- the manifests: read when a page needs them, again when one changes
  {
    const api = path.join(out, 'remark-api');
    fs.cpSync(API, api, { recursive: true });
    const manifest = path.join(api, MANIFEST);
    const options = real.withFortran({ remarkPlugins: [[remarkFortran, { api, root: SITE }]] });
    eq(hrefs(await compile(options, '[[solve]]\n')), ['/docs/api/linalg#solve'], 'a copy of the folder');
    fs.writeFileSync(manifest, fs.readFileSync(manifest, 'utf8').replace('"/docs/api/linalg#solve"', '"/docs/v2/linalg#solve"'));
    const later = new Date(Date.now() + 60_000);
    fs.utimesSync(manifest, later, later);
    eq(hrefs(await compile(options, '[[solve]]\n')), ['/docs/v2/linalg#solve'], 'a manifest that changed is read again');
    fs.writeFileSync(manifest, '{ not json');
    const plain = await compile(options, 'A page with nothing for it.\n');
    eq(plain.messages, [], 'a page with nothing for the plugin does not read the manifests');
    const broken = await compile(options, '[[solve]]\n');
    ok(/^fumadocs-fortran:link-unresolved .*its manifest cannot be read/.test(messages(broken)[0] ?? ''),
      `a manifest that cannot be read: the warning says why: ${messages(broken)[0]}`);
    const none = await compile(real.withFortran({ remarkPlugins: [[remarkFortran, { api: path.join(out, 'remark-none'), root: SITE }]] }), '[[solve]]\n');
    ok(/it has no manifest \(\.fumadocs-fortran\.json\): run fumadocs-fortran generate/.test(messages(none)[0] ?? ''),
      `a folder without a manifest: ${messages(none)[0]}`);
  }

  // ---- a page in Markdown (.md), and a page with nothing for the plugin
  {
    const md = await compile(own(), 'Text [[solve]] and |url|.\n\n{!snippets/nested.md!}\n', { page: 'content/plain.md', format: 'md' });
    eq([hrefs(md), records(md)], [['/docs/api/linalg#solve', '/docs/api/linalg#norm2'],
      ['Text `solve` and /docs/api.', 'Nested, relative to the file that includes it: `norm2`.']], 'in a .md page too');
    const source = '## A [#a]\n\nText with `code`, a [link](/x) and a | b.\n\n{1 + 1}\n\n<Callout>Hi</Callout>\n';
    const without = String(await compile(real.withFortran({ graphs: true }), source));
    eq(String(await compile(own(), source)), without, 'a page with nothing for the plugin compiles as without it');
  }

  // ---- a generated page, whose front matter has a `fortran` object: left as it is, as generate resolved its links and
  // aliases, and what reads as one there was escaped in a doc comment
  {
    const source = '## A [#a]\n\nEscaped \\[\\[solve]] and \\|media\\| text.\n';
    const generated = { frontmatter: { title: 'linalg', fortran: { kind: 'module', search: 'full' } } };
    const page = 'content/api/linalg.mdx';
    const file = String(await compile(own(), source, { page, data: generated }));
    eq([hrefs(file), file.includes('Escaped [[solve]] and |media| text.')], [[], true],
      'a generated page: escaped [[solve]] and |media| stay as text');
    eq(file, String(await compile(real.withFortran({ graphs: true }), source, { page, data: generated })),
      'and it compiles as without the plugin');
    const site = String(await compile(own(), source, { page }));
    eq([hrefs(site), site.includes(' and ./media text.')], [['/docs/api/linalg#solve'], true],
      'a page of the site, without the object: the same text is a link and an alias');
  }

  // ---- the processed Markdown (llms.txt), from fumadocs-core's stringifier
  const llms = await optional('fumadocs-core/mdx-plugins/remark-llms');
  if (!llms?.remarkLLMs) console.log('processed Markdown checks skipped: fumadocs-core has no remarkLLMs');
  else {
    const file = await compile(own(), 'See [[solve]] and [the media](|media|/x.png).\n\n{!snippets/nested.md!}\n\n<auto-fortran entity="norm2" />\n', {
      wrap: (p) => ({ ...p, remarkPlugins: [...p.remarkPlugins, [llms.remarkLLMs, { _data: true, output: 'string' }]] }),
    });
    eq(file.data.markdown, 'See [`solve`](/docs/api/linalg#solve) and [the media](./api/media/x.png).\n\n'
      + 'Nested, relative to the file that includes it: [`norm2`](/docs/api/linalg#norm2).\n\n'
      + '### norm2 [#norm2]\n\n```f90\nfunction norm2(x) result(r)\n```\n\nThe 2-norm of a vector.\n',
    'the processed Markdown has the links, the aliases, the included text and the embedded section');
    const drawn = await compile(own(), '<auto-fortran entity="big::draw" />\n', {
      page: 'content/deep/page.mdx',
      wrap: (p) => ({ ...p, remarkPlugins: [...p.remarkPlugins, [llms.remarkLLMs, { _data: true, output: 'string' }]] }),
    });
    ok(drawn.data.markdown.includes('as [its data](../api/media/solution.csv#L2) has it, beside [the guide](/docs/guides/plots).')
      && drawn.data.markdown.includes('![A plot of the solution](../api/media/plot.png)'),
    `and an embedded section's relative link and image as the page has them: ${drawn.data.markdown.slice(-160)}`);
  }
}
