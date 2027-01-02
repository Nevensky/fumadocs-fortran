// FORD's [[links]] and |aliases| in the pages (SPEC §2.7): each kind, a kind that decides between a type and a generic
// of one name, the order a link looks in, source files with and without a repository, pages, the built-in aliases, and
// the diagnostics, once each, at the line of the doc block that holds them.
import fs from 'node:fs';
import path from 'node:path';
import { buildOutputs, buildPages, parseSource } from '../src/index.js';
import { renderDoc } from '../src/docs/index.js';

const SOURCE = [
  '!> Geometry.',
  '!>',
  '!> Kinds: [[point(type)]], [[point(interface)]], [[point(constructor)]], [[point]] and [[geometry_impl(submodule)]].',
  '!> Procedures: [[move(subroutine)]], [[norm(function)]], [[norm(proc)]], [[move(function)]] and [[shape_area(absinterface)]].',
  '!> More: [[origin(variable)]], [[red(enum)]], [[blk(common)]], [[cfg(namelist)]], [[demo(program)]] and [[init(blockdata)]].',
  '!> Children: [[point:x]], [[point(type):x(variable)]], [[point:shift]] and [[point:missing]].',
  '!> Nothing: [[nothing]] and [[point(bogus)]].',
  '!> Files: [[geometry.f90]], [[geometry.f90(sourcefile)]] and [[other.f90]].',
  '!> Pages: [[install(page)]], [[index(page)]] and [[absent(page)]].',
  '!> Aliases: |proj|, |url|, |page|/tutorial/start.html, |page|/tutorial/index.html#top, |media|/logo.png, \\|proj| and |nope|.',
  'module geometry',
  '  implicit none',
  '  !> A point of |proj|.',
  '  type :: point',
  '    real :: x = 0',
  '    real :: y = 0',
  '  contains',
  '    procedure :: shift',
  '  end type point',
  '  !> The constructor of [[point]].',
  '  interface point',
  '    module procedure make_point',
  '  end interface point',
  '  abstract interface',
  '    !> The area of a shape.',
  '    function shape_area(s) result(a)',
  '      real, intent(in) :: s',
  '      real :: a',
  '    end function shape_area',
  '  end interface',
  '  !> The origin.',
  '  type(point) :: origin',
  '  integer, parameter :: max_points = 10',
  '  enum, bind(c)',
  '    enumerator :: red, green',
  '  end enum',
  'contains',
  '  function make_point(x, y) result(p)',
  '    real, intent(in) :: x, y',
  '    type(point) :: p',
  '    p%x = x',
  '    p%y = y',
  '  end function make_point',
  '  !> Moves [[p]] by [[dx]], with [[helper]] and [[nothing]] again.',
  '  subroutine move(p, dx)',
  '    type(point), intent(inout) :: p !! moved by [[dx]]',
  '    real, intent(in) :: dx !! the step, at most [[max_points]]',
  '    real :: a, b',
  '    common /blk/ a, b',
  '    namelist /cfg/ a, b',
  '    p%x = p%x + dx',
  '  end subroutine move',
  '  subroutine shift(self)',
  '    class(point), intent(inout) :: self',
  '  end subroutine shift',
  '  real function norm(p)',
  '    type(point), intent(in) :: p',
  '    norm = sqrt(p%x**2 + p%y**2)',
  '  end function norm',
  '  !> Geometry\'s helper: [[helper]] is this one.',
  '  subroutine helper()',
  '  end subroutine helper',
  'end module geometry',
  'submodule (geometry) geometry_impl',
  'end submodule geometry_impl',
  'module other',
  '  implicit none',
  'contains',
  '  !> The other helper: [[helper]] is this one, [[geometry:helper]] the other.',
  '  subroutine helper()',
  '  end subroutine helper',
  'end module other',
  'program demo',
  'end program demo',
  'block data init',
  'end block data init',
  '',
].join('\n');

export default async function ({ ok, eq, out }) {
  const ir = parseSource(SOURCE, { root: out, path: 'geometry.f90' });
  const options = {
    baseUrl: '/docs/api', aliases: { proj: 'Geometry' }, repo: { url: 'https://github.com/o/r', rev: 'v1' },
    pages: { dir: 'pages', baseUrl: '/docs/guide', media: 'media' },
    pageFiles: [{ file: 'index.md' }, { file: 'install.md', title: 'Installation' }, { file: 'tutorial/index.md', title: 'Tutorial' }],
  };
  const built = buildPages(ir, options);
  const page = (p) => built.pages.find((x) => x.path === p)?.mdx ?? '';
  const geo = page('geometry.mdx');
  const link = (text, url) => geo.includes(`[\`${text}\`](${url})`);
  const G = '/docs/api/geometry';
  const enumAnchor = /^### red, green \[#([\w-]+)\]$/m.exec(geo)?.[1];

  // ---- each kind
  eq([link('point', `${G}#point`), link('point', `${G}#point-interface`), link('geometry_impl', '/docs/api/geometry_impl')],
    [true, true, true], 'type, interface and submodule');
  ok(geo.includes(`Kinds: [\`point\`](${G}#point), [\`point\`](${G}#point-interface), [\`point\`](${G}#point-interface), `
    + `[\`point\`](${G}#point) and`), 'a kind decides between the type point and its generic: (type) the type, '
    + '(interface) and (constructor) the generic, and no kind the type, as in FORD');
  ok(geo.includes(`Procedures: [\`move\`](${G}#move), [\`norm\`](${G}#norm), [\`norm\`](${G}#norm), [\`move\`](${G}#move) and `
    + `[\`shape_area\`](${G}#shape_area).`), 'subroutine, function, proc, a function that is a subroutine (any '
    + 'procedure of the name, as FORD\'s project) and absinterface');
  ok(!!enumAnchor && geo.includes(`More: [\`origin\`](${G}#origin), [\`red\`](${G}#${enumAnchor}), [\`blk\`](${G}#move), `
    + `[\`cfg\`](${G}#move), [\`demo\`](/docs/api/demo) and [\`init\`](/docs/api/init).`),
  'variable, enum (an enumerator links to its enum), common and namelist (their procedure), program and blockdata');
  ok(geo.includes(`Children: [\`point%x\`](${G}#point), [\`point%x\`](${G}#point), [\`point%shift\`](${G}#point) and `
    + `[\`point%missing\`](${G}#point).`), 'a component and a binding link to their type\'s heading; a child the type '
    + 'lacks links to the type');
  ok(geo.includes('Nothing: `nothing` and `point`.'), 'a name that is nothing, and a kind FORD has not, are code');

  // ---- the order a link looks in: the entity's children, its parent's, the project
  const helpers = [...geo.matchAll(/helper: \[`helper`\]\(([^)]+)\) is this one/g)].map((m) => m[1]);
  const other = page('other.mdx');
  eq([helpers, /helper: \[`helper`\]\(([^)]+)\) is this one/.exec(other)?.[1]], [[`${G}#helper`], '/docs/api/other#helper'],
    'each module\'s [[helper]] is its own: its parent\'s children first');
  ok(other.includes(`[\`geometry%helper\`](${G}#helper) the other`), '[[geometry:helper]] names the other module\'s');
  ok(geo.includes(`Moves [\`p\`](${G}#move) by [\`dx\`](${G}#move), with [\`helper\`](${G}#helper)`),
    'a procedure\'s arguments are its children: they link to its heading');
  ok(geo.includes(`moved by [\`dx\`](${G}#move)`) && geo.includes(`the step, at most [\`max_points\`](${G}#max_points)`),
    'an argument\'s doc looks in its procedure first (its sibling), then the project');

  // ---- source files: their page in the repository, or their path as code
  ok(geo.includes('Files: [`geometry.f90`](https://github.com/o/r/blob/v1/geometry.f90), '
    + '[`geometry.f90`](https://github.com/o/r/blob/v1/geometry.f90) and `other.f90`.'), 'sourcefile with repo');
  const bare = buildPages(ir, { ...options, repo: undefined, sourceRoot: 'src' }).pages.find((x) => x.path === 'geometry.mdx').mdx;
  ok(bare.includes('Files: `src/geometry.f90`, `src/geometry.f90` and `other.f90`.'), 'sourcefile without repo: the path as code');

  // ---- pages: by their file's name, titled
  ok(geo.includes('Pages: [`Installation`](/docs/guide/install), [`index`](/docs/guide) and `absent`.'),
    'page: an index.md is its folder, a page with a title shows it');

  // ---- the aliases: the site's, the built-in url, page (FORD's |page|/a/b.html) and media (the path from the page to
  // <out>/media, where generate copies the media), an escaped one, an unknown one
  ok(geo.includes('Aliases: Geometry, /docs/api, /docs/guide/tutorial/start, /docs/guide/tutorial#top, '
    + './media/logo.png, \\|proj| and |nope|.'), 'the three built-in aliases and FORD\'s page links');
  eq([built.inventory.entities.find((e) => e.name === 'point' && e.kind === 'type').summary,
    geo.includes('"detail":"A point of Geometry."')], ['A point of Geometry.', true],
  "in a type's summary too: the inventory's, and the one on its hover card");
  const noPages = buildPages(ir, { baseUrl: '/docs/api' }).pages.find((x) => x.path === 'geometry.mdx').mdx;
  ok(noPages.includes('Aliases: |proj|, /docs/api, |page|/tutorial/start.html'), 'without pages, |page| is no alias');
  // a link that FORD's own page of the entity, one folder down, follows to a page
  const up = ['[Start](../page/tutorial/start.html#', 'top), <a href="..//page/index.html">pages</a> and `[x](../page/x.html)`.'];
  eq([{ page: '/docs/guide' }, {}].map((aliases) => renderDoc([{ dir: 'before', line: 1, lines: up }], { style: 'ford', aliases }).body),
    ['[Start](/docs/guide/tutorial/start#top), [pages](/docs/guide) and `[x](../page/x.html)`.',
      '[Start](../page/tutorial/start.html#top), [pages](..//page/index.html) and `[x](../page/x.html)`.'],
    'a link to ../page/x.html leads to the page too, outside code, and stays as written without pages');

  // ---- diagnostics: once each, at the file and line of the doc that holds them
  const show = (d) => `${d.file}:${d.line} ${d.severity} ${d.code}: ${d.message}`;
  eq(built.diagnostics.map(show), [
    'geometry.f90:6 warning link-unresolved: [[point:missing]] links to point, which has no missing',
    'geometry.f90:7 warning link-unresolved: [[nothing]] links to nothing: no nothing in the project',
    'geometry.f90:7 warning link-unresolved: [[point(bogus)]] links to nothing: bogus is no kind of entity FORD links to',
    'geometry.f90:8 warning link-unresolved: [[other.f90]] links to nothing: no source file other.f90',
    'geometry.f90:9 warning link-unresolved: [[absent(page)]] links to nothing: no page absent in pages.dir',
    'geometry.f90:10 warning link-unresolved: |page|/tutorial/start.html links to nothing: no page tutorial/start in pages.dir',
    'geometry.f90:10 info alias-unknown: |nope| is no alias: it stays as written',
    'geometry.f90:44 warning link-unresolved: [[nothing]] links to nothing: no nothing in the project',
  ], 'each link that names nothing and each alias that is none, once, at its line');

  // ---- buildPages' resolver, for docs outside the reference (the converted pages): the project, by the final URLs
  eq([built.resolve('point', 'x'), built.resolve('move', undefined, { kind: 'subroutine' }), built.resolve('nothing')],
    [`${G}#point`, `${G}#move`, { unresolved: '[[nothing]] links to nothing: no nothing in the project' }],
    'buildPages gives its resolver');

  // ---- the other kinds: module, procedure, FORD's bound, final, modproc, block and file
  const more = buildPages(parseSource([
    '!> [[m(module)]], [[f(procedure)]], [[t:b(bound)]], [[t(type):destroy(final)]], [[f(modproc)]], [[d(block)]] and '
      + '[[more.f90(file)]].',
    'module m',
    '  type :: t',
    '  contains',
    '    procedure :: b => f',
    '    final :: destroy',
    '  end type t',
    'contains',
    '  subroutine f(x)',
    '    class(t) :: x',
    '  end subroutine f',
    '  subroutine destroy(x)',
    '    type(t) :: x',
    '  end subroutine destroy',
    'end module m',
    'block data d',
    'end block data d',
    '',
  ].join('\n'), { root: out, path: 'more.f90' }), { baseUrl: '/d' });
  ok(more.pages.find((x) => x.path === 'm.mdx')?.mdx.includes('[`m`](/d/m), [`f`](/d/m#f), [`t%b`](/d/m#t), '
    + '[`t%destroy`](/d/m#destroy), [`f`](/d/m#f), [`d`](/d/d) and `more.f90`.') && !more.diagnostics.length,
  'module, procedure, a binding (bound), a final procedure (its heading), modproc, block and file');

  // ---- (constructor) takes only a generic: with a type x and no interface x it links to nothing; (subroutine) that
  // finds none of its kind takes a function of the name, as FORD does
  const ctor = buildPages(parseSource([
    '!> [[x(constructor)]] and [[f(subroutine)]].',
    'module c',
    '  type :: x',
    '  end type x',
    'contains',
    '  function f() result(r)',
    '    integer :: r',
    '    r = 1',
    '  end function f',
    'end module c',
    '',
  ].join('\n'), { root: out, path: 'ctor.f90' }), { baseUrl: '/d' });
  ok(ctor.pages.find((x) => x.path === 'c.mdx')?.mdx.includes('`x` and [`f`](/d/c#f).'),
    'the type x is no constructor, and the function f is what (subroutine) finds');
  eq(ctor.diagnostics.map(show), ['ctor.f90:1 warning link-unresolved: [[x(constructor)]] links to nothing: no constructor x '
    + 'in the project'], 'the constructor that is not there is link-unresolved');

  // ---- buildOutputs lists the pages of pages.dir, with the titles of their FORD metadata
  const dir = path.join(out, 'links-pages');
  fs.rmSync(dir, { recursive: true, force: true });
  for (const [f, text] of Object.entries({
    'm.f90': '!> [[home(page)]], [[intro(page)]], [[intro.md(page)]] and [[notes(page)]].\nmodule m\nend module m\n',
    'pages/home.md': 'title: Home\nauthor: A\n\nThe home page.\n', 'pages/sub/intro.md': '---\ntitle: Introduction\n---\n\nText.\n',
    'pages/sub/notes.md': 'Notes without a title.\n', 'pages/.hidden/x.md': 'title: Hidden\n',
  })) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.writeFileSync(path.join(dir, f), text);
  }
  const listed = await buildOutputs({ root: dir, sources: ['m.f90'], out: 'api', pages: { dir: 'pages', baseUrl: '/g' } });
  ok([...listed.files].find(([k]) => k === 'api/m.mdx')?.[1].includes('[`Home`](/g/home), [`Introduction`](/g/sub/intro), '
    + '[`Introduction`](/g/sub/intro) and [`notes`](/g/sub/notes).') && !listed.diagnostics.length,
  'a page by its name, with or without .md, titled by its metadata (FORD\'s lines or between --- lines)');

  // ---- renderDoc: the resolver gets the kinds, in lower case; a resolver's object answers
  const seen = [];
  const doc = renderDoc([{ dir: 'before', line: 3, lines: ['A [[Point(Type):X(Variable)]], [[f.f90]] and [[gone]].'] }], {
    resolve: (name, child, how) => {
      seen.push([name, child, how]);
      return name === 'f.f90' ? { label: 'src/f.f90' } : name === 'gone' ? null : { url: '/p', unresolved: 'half' };
    },
    report: (d) => seen.push(d),
  });
  eq(seen, [['Point', 'X', { kind: 'type', childKind: 'variable' }], { code: 'link-unresolved', severity: 'warning',
    message: 'half', line: 3 }, ['f.f90', undefined, { kind: undefined, childKind: undefined }],
  ['gone', undefined, { kind: undefined, childKind: undefined }], { code: 'link-unresolved', severity: 'warning',
    message: '[[gone]] links to nothing: no gone is known', line: 3 }], 'the resolver\'s arguments and the reports');
  eq(doc.body, 'A [`Point%X`](/p), `src/f.f90` and `gone`.', 'a link, a label without a link, and code');

  // ---- a source path with a space or a # in it: each folder and the file's name percent-encoded in the link
  {
    const spaced = parseSource('!> A module.\nmodule spaced\nend module spaced\n',
      { root: out, path: 'my src/a b#1.f90' });
    const mdx = buildPages(spaced, { repo: { url: 'https://github.com/o/r', rev: 'v1', root: 'lib dir' } })
      .pages.find((p) => p.path === 'spaced.mdx')?.mdx ?? '';
    const blob = 'https://github.com/o/r/blob/v1/lib%20dir/my%20src/a%20b%231.f90';
    ok(mdx.includes(`href="${blob}#L2-L3"`), `the source box's link: ${mdx}`);
    ok(!/href="[^"]* /.test(mdx), 'no link keeps a literal space');
    // repo.rev's segments are encoded too, its slashes kept (a # in a branch name would end the path), and a
    // repo.root or repo.rev given already encoded keeps its %XX, where the file's path, read from disk, is encoded
    // whole (a literal % in it is %25)
    const pct = parseSource('!> A module.\nmodule pct\nend module pct\n', { root: out, path: 'src/100%25.f90' });
    const page = (repo) => buildPages(pct, { repo: { url: 'https://github.com/o/r', ...repo } })
      .pages.find((p) => p.path === 'pct.mdx')?.mdx ?? '';
    const hrefOf = (mdx) => /<FortranSource[^>]* href="([^"]*)"/.exec(mdx)?.[1];
    eq([hrefOf(page({ rev: 'fix/#12 a', root: 'my%20lib' })), hrefOf(page({ rev: 'v1%2F2', root: 'a%b' }))], [
      'https://github.com/o/r/blob/fix/%2312%20a/my%20lib/src/100%2525.f90#L2-L3',
      'https://github.com/o/r/blob/v1%2F2/a%25b/src/100%2525.f90#L2-L3'],
    "repo.rev's segments encoded with its slashes, an encoded root or rev kept, a bare % encoded, the file's path whole");
  }
}
