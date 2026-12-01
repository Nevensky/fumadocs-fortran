// remarkFortran (fumadocs-fortran/remark): [[links]], |aliases|, {!file!} and <auto-fortran> in a site's own pages,
// against a generated folder written by hand (test/fixtures/remark: a manifest whose inventory is in SPEC §2.6's
// format, a module page, a split unit's index page and part, a page of external procedures). Its options, sections
// and syntax are checked everywhere, the syntax with remark's parser where it can be imported; the rest through
// fumadocs-mdx's pipeline, as test/fumadocs.test.mjs runs it (applyMdxPreset(withFortran(…)) and @mdx-js/mdx's
// compile), where fumadocs-core, fumadocs-mdx and @mdx-js/mdx can be imported, as in the docs site's node_modules.
// What cannot run is skipped with one line.
import fs from 'node:fs';
import path from 'node:path';
import { remarkFortran } from '../remark/index.js';
import { MANIFEST as READ, sectionOf } from '../remark/inventory.js';
import { MANIFEST } from '../src/emit/generate.js';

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
    eq(sectionOf('### a [#a]\n\nText.\n\n#### Not the end\n\nMore.\n\n# The end\n', 'a'),
      '### a [#a]\n\nText.\n\n#### Not the end\n\nMore.', 'a heading of level 4 is part of the section, one of level 1 ends it');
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
    let processor = await preset.applyMdxPreset(options)('runtime');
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
    eq(text.slice(1), ['The media are under /docs/api/media, the reference under /docs/v2, the code on '
      + 'https://github.com/team, and |unknown| stays.', 'a page, another and [[solve]] in a link.'],
    "aliases: the manifest's, the option's over them (url), one of no name as written; no [[link]] in a link's text");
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
      'The included text links `solve` and names the /docs/api/media folder.',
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

  // ---- the processed Markdown (llms.txt), from fumadocs-core's stringifier
  const llms = await optional('fumadocs-core/mdx-plugins/remark-llms');
  if (!llms?.remarkLLMs) console.log('processed Markdown checks skipped: fumadocs-core has no remarkLLMs');
  else {
    const file = await compile(own(), 'See [[solve]] and [the media](|media|/x.png).\n\n{!snippets/nested.md!}\n\n<auto-fortran entity="norm2" />\n', {
      wrap: (p) => ({ ...p, remarkPlugins: [...p.remarkPlugins, [llms.remarkLLMs, { _data: true, output: 'string' }]] }),
    });
    eq(file.data.markdown, 'See [`solve`](/docs/api/linalg#solve) and [the media](/docs/api/media/x.png).\n\n'
      + 'Nested, relative to the file that includes it: [`norm2`](/docs/api/linalg#norm2).\n\n'
      + '### norm2 [#norm2]\n\n```f90\nfunction norm2(x) result(r)\n```\n\nThe 2-norm of a vector.\n',
    'the processed Markdown has the links, the aliases, the included text and the embedded section');
  }
}
