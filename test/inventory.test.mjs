// The inventory and modules.json (SPEC §2.6): the showcase's inventory in its manifest, part URLs on a split unit,
// modules.json written in FORD 7.0.13's format and read back as an external project, the order names resolve in, the
// kept copy when the address fails, extraMods in Uses lines and cards, and json-fortran's FORD-written modules.json
// (test/fixtures/external, made by scripts/oracle/ford-external.sh --fixture).
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import zlib from 'node:zlib';
import { buildOutputs, buildPages, extractFiles, generate, loadConfig } from '../src/index.js';
import { CACHE_DIR, externalUrl, loadExternal, readModules } from '../src/model/external.js';
import { MANIFEST } from '../src/emit/generate.js';

/** A folder of files, made anew. */
const tree = (dir, files) => {
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  for (const [f, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    if (text !== null) fs.writeFileSync(path.join(dir, f), text);
  }
  return dir;
};

/** A server of a folder's files on 127.0.0.1, at a free port. */
const serve = (dir) => new Promise((done) => {
  const server = http.createServer((req, res) => {
    const file = path.join(dir, decodeURIComponent(new URL(req.url, 'http://x').pathname));
    fs.readFile(file, (err, data) => {
      if (err || !file.startsWith(dir)) res.writeHead(404).end();
      else res.writeHead(200, { 'content-type': 'application/json' }).end(data);
    });
  });
  server.listen(0, '127.0.0.1', () => done({
    url: `http://127.0.0.1:${server.address().port}`,
    close: () => new Promise((r) => {
      server.closeAllConnections?.();
      server.close(r);
    }),
  }));
});

const SHAPES = [
  '!> Shapes.',
  'module shapes',
  '  implicit none',
  '  !> A circle.',
  '  type :: circle',
  '    real :: radius = 1 !! its radius',
  '  contains',
  '    procedure :: scaled',
  '  end type circle',
  '  !> Makes shapes.',
  '  interface make',
  '    module procedure make_circle',
  '  end interface make',
  '  abstract interface',
  '    !> A function of a shape.',
  '    real function shape_fn(c)',
  '      import :: circle',
  '      type(circle), intent(in) :: c',
  '    end function shape_fn',
  '  end interface',
  '  !> The unit radius.',
  '  real, parameter :: unit_radius = 1',
  '  real, private :: hidden_scale = 2',
  'contains',
  '  !> A circle of radius r.',
  '  type(circle) function make_circle(r)',
  '    real, intent(in) :: r',
  '    make_circle%radius = r',
  '  end function make_circle',
  '  !> Its area.',
  '  real function area(c)',
  '    type(circle), intent(in) :: c',
  '    area = 3.14159 * c%radius**2',
  '  end function area',
  '  !> Grows a circle.',
  '  subroutine grow(c)',
  '    type(circle), intent(inout) :: c',
  '    c%radius = c%radius * 2',
  '  end subroutine grow',
  '  !> Resets a circle.',
  '  subroutine reset(c)',
  '    type(circle), intent(inout) :: c',
  '    c%radius = 1',
  '  end subroutine reset',
  '  real function scaled(self)',
  '    class(circle), intent(in) :: self',
  '    scaled = self%radius',
  '  end function scaled',
  'end module shapes',
  '',
].join('\n');

const CANVAS = [
  '!> A canvas of [[circle]] shapes: [[shapes:grow]], [[circle:radius]], [[area]], [[grow]] and [[shape_fn(absinterface)]].',
  'module canvas',
  '  use shapes, only: circle',
  '  implicit none',
  'contains',
  "  !> The canvas's own area.",
  '  real function area()',
  '    area = 0',
  '  end function area',
  "  !> The canvas's own grow.",
  '  subroutine grow()',
  '  end subroutine grow',
  '  !> Paints a circle.',
  '  subroutine paint(c)',
  '    type(circle), intent(in) :: c',
  '    call reset(c)',
  '  end subroutine paint',
  'end module canvas',
  '',
].join('\n');

export default async function ({ ok, eq, here, out }) {
  const root = path.resolve(here, '..');
  const manifestOf = (built) => JSON.parse([...built.files].find(([k]) => k.endsWith(`/${MANIFEST}`))[1]);
  const pageOf = (built, file) => [...built.files].find(([k]) => k.endsWith(`/${file}`))?.[1] ?? '';
  const anchorsOf = (mdx) => new Set([...mdx.matchAll(/\[#([\w-]+)\]$/gm)].map((m) => m[1]));
  // an entity's URL is its file's page at the output folder's URL, with its anchor
  const urlFor = (base, e) => `${base}/${e.file.replace(/\.mdx$/, '').replace(/\/index$/, '')}${e.anchor ? `#${e.anchor}` : ''}`;
  const fits = (built, m) => m.inventory.entities.filter((e) => !m.files.includes(e.file) || e.url !== urlFor(m.baseUrl, e)
    || (e.anchor && !anchorsOf(pageOf(built, e.file)).has(e.anchor))).map((e) => e.ref);

  // ---- the showcase's inventory, in its manifest
  {
    const config = await loadConfig({ cwd: root, config: 'docs/showcase.config.mjs' });
    const built = await buildOutputs(config.generate);
    const m = manifestOf(built);
    eq(Object.keys(m), ['generator', 'version', 'baseUrl', 'repo', 'files', 'inventory'], 'the manifest\'s keys, in order');
    eq([m.baseUrl, m.repo, m.inventory.version, m.inventory.aliases], ['/docs/showcase/modern',
      { url: 'https://github.com/Nevensky/fumadocs-fortran', rev: 'main' }, 1, { url: '/docs/showcase/modern' }],
    'its base URL, repository, the inventory\'s version and the reference\'s aliases');
    const by = new Map(m.inventory.entities.map((e) => [e.ref, e]));
    const pick = (ref) => (({ kind, url, file, anchor }) => ({ kind, url, file, anchor }))(by.get(ref) ?? {});
    const S = '/docs/showcase/modern';
    eq(['solver_kernels', 'solver_kernels::dense_matrix', 'solver_kernels::dense_matrix%matvec', 'solver_kernels::solve_dense',
      'solver_kernels::norm2_parallel', 'solver_kernels::max_order', 'DTRIDS', 'demo'].map(pick), [
      { kind: 'module', url: `${S}/solver_kernels`, file: 'solver_kernels.mdx', anchor: '' },
      { kind: 'type', url: `${S}/solver_kernels#dense_matrix`, file: 'solver_kernels.mdx', anchor: 'dense_matrix' },
      { kind: 'binding', url: `${S}/solver_kernels#dense_matrix`, file: 'solver_kernels.mdx', anchor: 'dense_matrix' },
      { kind: 'interface', url: `${S}/solver_kernels#solve_dense`, file: 'solver_kernels.mdx', anchor: 'solve_dense' },
      { kind: 'function', url: `${S}/solver_kernels#norm2_parallel`, file: 'solver_kernels.mdx', anchor: 'norm2_parallel' },
      { kind: 'variable', url: `${S}/solver_kernels#max_order`, file: 'solver_kernels.mdx', anchor: 'max_order' },
      { kind: 'subroutine', url: `${S}/gtsv#dtrids`, file: 'gtsv.mdx', anchor: 'dtrids' },
      { kind: 'program', url: `${S}/demo`, file: 'demo.mdx', anchor: '' },
    ], 'units, types, bindings, generics, procedures and variables; an external procedure by its bare name');
    ok(by.get('solver_kernels::dense_matrix')?.summary?.length > 0 && !Object.hasOwn(by.get('solver_kernels::color') ?? {}, 'summary'),
      'a summary where the doc has one, none where it has none');
    eq(fits(built, m), [], 'each entity\'s file is the manifest\'s, its URL its file\'s page, and its anchor a heading there');
    eq(m.inventory.entities.length, new Set(m.inventory.entities.map((e) => e.ref)).size, 'each ref once');
    ok(!built.files.has('docs/public/docs/showcase/modern/modules.json'), 'no modules.json without siteUrl and public');
  }

  // ---- a split unit: its entities at their parts' URLs, in their parts' files
  {
    const built = await buildOutputs({ root, sources: ['examples/modern/src'], out: path.join(out, 'inv-split'),
      baseUrl: '/docs/m', display: ['public', 'protected', 'private'], split: { maxBytes: 30000 } });
    const m = manifestOf(built);
    const sk = m.inventory.entities.filter((e) => e.ref.startsWith('solver_kernels::'));
    ok(m.inventory.entities.find((e) => e.ref === 'solver_kernels')?.file === 'solver_kernels/index.mdx'
      && sk.length > 10 && sk.every((e) => /^solver_kernels\/[\w-]+\.mdx$/.test(e.file) && e.file !== 'solver_kernels/index.mdx'
        && e.url.startsWith('/docs/m/solver_kernels/')), 'the split unit is its index page, its entities on parts');
    eq(fits(built, m), [], 'each entity at its part\'s URL, its anchor a heading of its part');
  }

  // ---- modules.json: written in FORD's format into the site's public folder, and read back as an external project
  const aRoot = tree(path.join(out, 'inv-a'), { 'src/shapes.f90': SHAPES, 'public/.keep': '' });
  const server = await serve(path.join(aRoot, 'public'));
  const S = `${server.url}/docs/api`;
  const bRoot = tree(path.join(out, 'inv-b'), { 'src/canvas.f90': CANVAS });
  const bOptions = { root: bRoot, sources: ['src'], out: 'content/b', baseUrl: '/docs/b', external: { a: S } };
  const cache = path.join(bRoot, CACHE_DIR, 'a.json');
  try {
    const a = await generate({ root: aRoot, sources: ['src'], out: 'content/api', siteUrl: server.url, public: 'public' });
    const file = path.join(aRoot, 'public/docs/api/modules.json');
    const json = JSON.parse(fs.readFileSync(file, 'utf8'));
    eq([a.diagnostics, json['ford-metadata'].version, json['ford-metadata'].url, json.modules.map((x) => x.name)],
      [[], '7.0.13', `${S}/`, ['shapes']], 'modules.json at <public><baseUrl>/modules.json: FORD 7.0.13\'s format, '
        + 'the folder\'s address in its metadata');
    const sh = json.modules[0];
    eq([sh.external_url, sh.obj, Object.keys(sh.pub_types), Object.keys(sh.pub_procs).sort(), Object.keys(sh.pub_absints),
      Object.keys(sh.pub_vars), sh.functions.map((x) => [x.name, x.proctype, x.external_url]),
      sh.subroutines.map((x) => x.name), sh.interfaces.map((x) => [x.name, x.generic]), sh.variables.map((x) => x.name)],
    ['./shapes', 'module', ['circle'], ['area', 'grow', 'make', 'make_circle', 'reset', 'scaled'], ['shape_fn'],
      ['unit_radius'], [['make_circle', 'Function', './shapes#make_circle'], ['area', 'Function', './shapes#area'],
        ['scaled', 'Function', './shapes#scaled']], ['grow', 'reset'], [['make', 'True']], ['unit_radius']],
    'each entity relative to the folder (./…, as FORD\'s reader joins it); a private one the pages hide is left out');
    const circle = sh.types[0];
    eq([circle.external_url, circle.variables.map((x) => [x.name, x.obj, x.vartype, x.external_url]),
      circle.boundprocs.map((x) => [x.name, x.obj, x.deferred, x.generic])],
    ['./shapes#circle', [['radius', 'variable', 'real', './shapes#circle']], [['scaled', 'boundprocedure', 'False', 'False']]],
    'a type with its components and bindings, at its heading; FORD\'s booleans as strings');
    eq(externalUrl(sh.pub_types.circle.external_url, `${S}/`), `${S}/shapes#circle`, 'FORD\'s reader gives the page');
    // a fetched modules.json is not trusted: only http and https, and nothing that ends the link or opens an expression
    eq([externalUrl('https://h/x){globalThis.fetch(1)}', 'https://h/p/'), externalUrl('javascript:alert(1)', 'https://h/p/'),
      externalUrl(' javascript:alert(1)', 'https://h/p/'), externalUrl('data:text/html,x', 'https://h/p/'),
      externalUrl('./a?)x{y}', 'https://h/p/'), externalUrl('https://h/a b<c>\\d', 'https://h/p/')],
    ['https://h/x%29%7BglobalThis.fetch%281%29%7D', null, null, null, 'https://h/p/a?%29x%7By%7D', 'https://h/a%20b%3Cc%3E%5Cd'],
    'hostile external_url values: encoded, or dropped when not http or https');
    const refused = [];
    const hostile = { modules: [{ name: 'm', external_url: 'javascript:alert(1)', obj: 'module',
      functions: [{ name: 'f', obj: 'proc', proctype: 'Function', external_url: './m#f){x}' }] }] };
    eq(readModules(hostile, 'https://h/p/', 'h', refused).map((e) => [e.name, e.url]),
      [['f', 'https://h/p/m#f%29%7Bx%7D']], 'an entity with no http or https address is dropped');
    eq(refused, ['m'], 'and its name kept apart');
    const user = extractFiles(['u.f90'], { root: out }, () => '!> See [[m]] and [[nope]].\nmodule u\nend module');
    const hostileDiags = buildPages(user, { externalProjects: [{ name: 'h', url: 'https://h/p/',
      entities: readModules(hostile, 'https://h/p/', 'h'), refused }] }).diagnostics.map((d) => d.message);
    eq(hostileDiags, ['[[m]] links to nothing: m in h has no http(s) address',
      '[[nope]] links to nothing: no nope in the project or its external projects'],
    'a link to it says that it has no http(s) address, not that the name is unknown');

    // ---- read back: the external project's names in links, Uses, Calls and cards; the project's own first
    const b = await buildOutputs(bOptions);
    const canvas = pageOf(b, 'canvas.mdx');
    eq(b.diagnostics, [], 'every link resolves');
    ok(canvas.includes(`A canvas of [\`circle\`](${S}/shapes#circle) shapes: [\`shapes%grow\`](${S}/shapes#grow), `
      + `[\`circle%radius\`](${S}/shapes#circle), [\`area\`](/docs/b/canvas#area), [\`grow\`](/docs/b/canvas#grow) and `
      + `[\`shape_fn\`](${S}/shapes#shape_fn).`), 'links: the external project\'s names, and the project\'s own before '
      + 'them (area and grow)');
    ok(canvas.includes(`**Uses:** [\`shapes\`](${S}/shapes) (\`circle\`)`), 'Uses: the external module\'s page');
    ok(canvas.includes(`**Calls:** [\`reset\`](${S}/shapes#reset)`), 'Calls: the external procedure\'s page');
    ok(canvas.includes(`refs={${JSON.stringify({ circle: { href: `${S}/shapes#circle`, title: 'circle',
      detail: 'A derived type of shapes, in the external project a', note: 'From the use of shapes at src/canvas.f90:3' } })}}`),
    'a type card: its page in the external project, and the use statement it comes from');
    const kept = JSON.parse(fs.readFileSync(cache, 'utf8'));
    eq([kept.url, kept.data.modules[0].name], [`${S}/modules.json`, 'shapes'], 'the fetched modules.json is kept under the root');

    // ---- a folder: the address fumadocs-fortran wrote into its modules.json
    const viaFolder = await buildOutputs({ ...bOptions, external: { a: path.join(aRoot, 'public/docs/api') } });
    ok(pageOf(viaFolder, 'canvas.mdx') === canvas && !viaFolder.diagnostics.length, 'a folder\'s modules.json links the same');
  } finally {
    await server.close();
  }

  // ---- the address fails: the kept copy, with a warning; without one, the names are not linked
  {
    const offline = await buildOutputs(bOptions);
    const d = offline.diagnostics;
    ok(d.length === 1 && d[0].code === 'external-cached' && d[0].severity === 'warning' && d[0].file === 'external.a'
      && d[0].message.startsWith(`${S}/modules.json could not be fetched (`) && d[0].message.includes(': the copy kept on '),
    `the kept copy is used, with a warning: ${JSON.stringify(d)}`);
    ok(pageOf(offline, 'canvas.mdx').includes(`[\`circle\`](${S}/shapes#circle)`), 'and its names still link');
    fs.rmSync(cache);
    const none = await buildOutputs(bOptions);
    eq(none.diagnostics.map((x) => [x.code, x.severity, x.file, x.line]), [
      ['external-unreachable', 'warning', 'external.a', 0],
      ['link-unresolved', 'warning', 'src/canvas.f90', 1],
      ['link-unresolved', 'warning', 'src/canvas.f90', 1],
      ['link-unresolved', 'warning', 'src/canvas.f90', 1],
      ['link-unresolved', 'warning', 'src/canvas.f90', 1],
    ], 'no copy: external-unreachable, and the links to it do not resolve');
    ok(none.diagnostics[0].message.endsWith('and no copy is kept: names from a are not linked')
      && pageOf(none, 'canvas.mdx').includes('A canvas of `circle` shapes'), 'its names are code');
    const ford = tree(path.join(out, 'inv-ford'), { 'modules.json': '{"ford-metadata": {"version": "7.0.13"}, "modules": []}' });
    const loaded = await loadExternal({ f: ford, gone: path.join(out, 'inv-none') }, { root: out });
    eq([loaded.projects.length, loaded.diagnostics.map((x) => [x.code, x.file])],
      [0, [['external-unreachable', 'external.f'], ['external-unreachable', 'external.gone']]],
    'a folder with a modules.json FORD wrote (no address) or none is unreachable');
    ok(loaded.diagnostics[0].message.endsWith('give the address of its site instead of the folder'), 'saying what to do');
  }

  // ---- extraMods: a module from outside the project links in Uses lines and in the cards of the names its use gives
  {
    const wiki = 'https://fortranwiki.org/fortran/show/iso_fortran_env';
    const legacy = 'https://example.org/legacy';
    const dir = tree(path.join(out, 'inv-extra'), { 'src/e.f90': [
      '!> See [[legacy]] and [[iso_fortran_env]].',
      'module e',
      '  use iso_fortran_env, only: int32',
      '  use legacy, only: legacy_kind',
      '  implicit none',
      'contains',
      '  subroutine s(n, m)',
      '    integer(int32), intent(in) :: n',
      '    integer(legacy_kind), intent(in) :: m',
      '  end subroutine s',
      'end module e',
      '',
    ].join('\n') });
    const built = await buildOutputs({ root: dir, sources: ['src'], out: 'api', extraMods: { iso_fortran_env: wiki, Legacy: legacy } });
    const e = pageOf(built, 'e.mdx');
    ok(e.includes(`**Uses:** [\`iso_fortran_env\`](${wiki}) (\`int32\`); [\`legacy\`](${legacy}) (\`legacy_kind\`)`),
      'Uses: both modules link to their URLs, the names matched in any case');
    ok(e.includes(`See [\`legacy\`](${legacy}) and [\`iso_fortran_env\`](${wiki}).`), 'and [[links]] to them');
    const refs = (name) => JSON.parse(/\srefs=\{(.*)\}(?: \/)?>$/.exec(e.split('\n').find((l) => l.startsWith(`<FortranArg name="${name}" `)))[1]);
    eq([refs('n').int32.href, refs('m')], [wiki, { legacy_kind: { href: legacy, title: 'legacy_kind',
      note: 'From the use of legacy at src/e.f90:4' } }], 'the cards: an intrinsic module\'s names, and a name an only list '
      + 'gives from outside the project, link to the module\'s URL');
  }

  // ---- json-fortran's modules.json, as FORD 7.0.13 wrote it, resolves
  {
    const text = zlib.gunzipSync(fs.readFileSync(path.join(here, 'fixtures/external/json-fortran.modules.json.gz'))).toString('utf8');
    const J = 'https://jacobwilliams.github.io/json-fortran/';
    const entities = readModules(JSON.parse(text), J, 'json-fortran');
    const find = (name, kind) => entities.find((x) => x.name === name && x.kinds.includes(kind));
    eq([find('json_module', 'module')?.url, find('json_core', 'type')?.url, find('initialize', 'binding')?.url,
      find('json_fortran_version', 'function')?.url, find('json_array_callback_func', 'absinterface')?.url,
      find('json_file', 'interface')?.url, find('RK', 'variable')?.url],
    [`${J}module/json_module.html`, `${J}type/json_core.html`, `${J}type/json_file.html#boundprocedure-initialize`,
      `${J}proc/json_fortran_version.html`, `${J}interface/json_array_callback_func.html`, `${J}interface/json_file.html`,
      `${J}module/json_kinds.html#variable-rk`], 'modules, types, bindings, procedures, abstract and generic interfaces, '
      + 'variables, at their pages');
    ok(entities.length > 1000 && entities.every((x) => x.url.startsWith(J)), `${entities.length} entities, every one at a page`);
    // FORD lists the modules in the order it parsed the files, another on each run: read by name, they give the same
    const data = JSON.parse(text);
    eq(readModules({ ...data, modules: [...data.modules].reverse() }, J, 'json-fortran'), entities,
      'the same entities, in the same order, whatever the order of the modules');

    const dir = tree(path.join(out, 'inv-jf'), {
      'site/jf/modules.json': text,
      'src/reader.f90': [
        '!> Uses JSON-Fortran: [[json_core]], [[json_file:initialize]], [[json_fortran_version]] and '
          + '[[json_value_module(module)]].',
        'module reader',
        '  use json_module, only: json_core, json_file',
        '  implicit none',
        'contains',
        '  subroutine load(core)',
        '    type(json_core), intent(inout) :: core',
        '  end subroutine load',
        'end module reader',
        '',
      ].join('\n'),
    });
    const site = await serve(path.join(dir, 'site'));
    try {
      const built = await buildOutputs({ root: dir, sources: ['src'], out: 'api', external: { 'json-fortran': `${site.url}/jf/` } });
      const R = `${site.url}/jf/`;
      const page = pageOf(built, 'reader.mdx');
      eq(built.diagnostics, [], 'its names resolve');
      ok(page.includes(`Uses JSON-Fortran: [\`json_core\`](${R}type/json_core.html), [\`json_file%initialize\`]`
        + `(${R}type/json_file.html#boundprocedure-initialize), [\`json_fortran_version\`](${R}proc/json_fortran_version.html) `
        + `and [\`json_value_module\`](${R}module/json_value_module.html).`), 'links into json-fortran\'s pages');
      ok(page.includes(`**Uses:** [\`json_module\`](${R}module/json_module.html)`)
        && page.includes(`"href":"${R}type/json_core.html"`), 'its module in Uses, its type\'s card');
    } finally {
      await site.close();
    }
  }

  // ---- modules.json needs both siteUrl and an existing public folder; else a note says why
  {
    const dir = tree(path.join(out, 'inv-notes'), { 'm.f90': 'module m\nend module m\n', 'public/.keep': '' });
    const note = async (o) => (await buildOutputs({ root: dir, out: 'api', ...o })).diagnostics.map((d) => `${d.file}: ${d.message} [${d.code}, ${d.severity}]`);
    eq([await note({ siteUrl: 'https://x.org' }), await note({ public: 'public' }), await note({ siteUrl: 'x.org', public: 'public' }),
      await note({ siteUrl: 'https://x.org', public: 'nowhere' }), await note({})], [
      ['output.public: modules.json is not written: output.public is not set [modules-json, info]'],
      ['output.siteUrl: modules.json is not written: output.siteUrl is not set [modules-json, info]'],
      ['output.siteUrl: modules.json is not written: output.siteUrl is no address of a site (https://…): x.org [modules-json, info]'],
      ['output.public: modules.json is not written: the public folder nowhere does not exist [modules-json, info]'],
      [],
    ], 'one note when either is set and it cannot be written, none when neither is');
    const written = await buildOutputs({ root: dir, out: 'api', siteUrl: 'https://x.org/site/', public: 'public', baseUrl: '/ref/' });
    ok(JSON.parse(written.files.get('public/ref/modules.json'))['ford-metadata'].url === 'https://x.org/site/ref/',
      'under the output folder\'s URL, its address the site\'s and that URL');
  }
}
