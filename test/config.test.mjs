// The configuration (src/config/): KEYS, flatten, the layers of loadConfig and their order, the config file's
// discovery and paths, the fpm.toml and FORD imports (SPEC §2.2, §2.3), and the Showcase's config file, which gives the
// options docs/scripts/gen-showcase.mjs gives generate().
import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, loadConfig, generate, DEFAULT_MARKS, EXTENSIONS } from '../src/index.js';
import { KEYS, flatten, findConfig, ConfigError, CONFIG_ERRORS } from '../src/config/index.js';
import { parseSize, parseMacro, parseLinks, defaults, setPath } from '../src/config/defaults.js';
import { deepMerge } from '../src/config/merge.js';
import { readFordFile, preprocessorKind, foldFlags, FORD_FIELDS, FORD_IGNORED, NOT_FORD } from '../src/config/ford.js';

export default async function ({ ok, eq, here, out }) {
  const repo = path.dirname(here);
  const fixtures = path.join(here, 'fixtures/config');
  // JSON with sorted keys: objects compare whatever the order of their keys
  const canon = (v) => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x)
    ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : x));
  const same = (a, b, msg) => eq(JSON.parse(canon(a)), JSON.parse(canon(b)), msg);
  // a folder of files under a repository root of its own (a .git folder), so that discovery stops there
  let trees = 0;
  const tree = (files) => {
    const dir = path.join(out, 'config', `t${++trees}`);
    fs.mkdirSync(path.join(dir, '.git'), { recursive: true });
    for (const [name, text] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
      fs.writeFileSync(path.join(dir, name), text);
    }
    return dir;
  };
  const failure = async (promise) => {
    try {
      await promise;
      return null;
    } catch (e) {
      return e;
    }
  };
  const config = (obj) => `/** @type {import('fumadocs-fortran').Config} */\nexport default ${JSON.stringify(obj)};\n`;

  // ---- KEYS: a row per key, each with a type and a summary
  const keys = KEYS.map((k) => k.key);
  eq(keys.length, new Set(keys).size, 'KEYS has one row per key');
  const missing = KEYS.filter((k) => typeof k.type !== 'string' || !k.type || typeof k.summary !== 'string'
    || !k.summary.trim()).map((k) => k.key);
  eq(missing, [], 'every KEYS row has a type and a summary');
  const example = ['ford', 'root', 'sources.dirs', 'sources.exclude', 'sources.extensions', 'sources.fixedExtensions',
    'sources.freeExtensions', 'sources.form', 'sources.fixedLength', 'cpp.macros', 'cpp.includeDirs',
    'cpp.keepAllBranches', 'cpp.command', 'fypp.command', 'fypp.extensions', 'docs.marks', 'docs.aliases',
    'docs.includeRoot', 'pages.dir', 'pages.out', 'pages.baseUrl', 'output.dir', 'output.baseUrl', 'output.siteUrl',
    'output.public', 'output.mode', 'output.title', 'output.description', 'output.intro', 'output.defaultOpen',
    'output.display', 'output.math', 'output.source', 'output.sourceMaxLines', 'output.graphs', 'output.split',
    'output.search', 'output.hpcPage', 'hpc.links', 'hpc.cards', 'hpc.wrappers', 'repo.url', 'repo.rev', 'repo.root',
    'external', 'extraMods', 'strict'];
  eq(example.filter((k) => !keys.includes(k)), [], "every key of SPEC §2.2's example has a row");
  const flags = KEYS.filter((k) => k.flag).flatMap((k) => [k.flag, k.alias].filter(Boolean));
  eq(flags.length, new Set(flags).size, 'no two rows share a flag');
  const want = ['-D', '-I', '--all-branches', '--form', '--fixed-length', '--exclude', '-o', '--out', '--base-url',
    '--title', '--display', '--repo', '--rev', '--math', '--source', '--graphs', '--library-cards', '--links', '--root',
    '--config', '--ford', '--strict', '--description', '--default-open', '--split', '--search', '--fypp', '--cpp',
    '--source-max-lines', '--languages'];
  eq(want.filter((f) => !flags.includes(f)), [], "today's flags and the new ones are KEYS rows");
  ok(KEY('output.dir').alias === '-o' && KEY('output.dir').flag === '--out', '-o, --out sets output.dir');
  eq(KEYS.filter((k) => k.repeat).map((k) => k.flag), ['--exclude', '-D', '-I', '--links'], 'the repeatable flags');
  eq(KEY('output.graphs').choices, ['mermaid', 'none', 'units'], '--graphs takes mermaid, none or units');
  eq(KEYS.filter((k) => k.parse && typeof k.parse !== 'function').map((k) => k.key), [], 'parse is a function');
  eq(KEYS.filter((k) => k.flag && k.type !== 'boolean' && !k.value).map((k) => k.key), [],
    'a flag that takes a value says how the help writes it');
  const fordKeys = KEYS.flatMap((k) => k.ford ?? []);
  eq(fordKeys.filter((f) => !Object.hasOwn(FORD_FIELDS, f)), [], "the rows' FORD settings are FORD 7.0.13's");
  eq(Object.keys(FORD_FIELDS).filter((f) => !fordKeys.includes(f) && !Object.hasOwn(FORD_IGNORED, f)), [],
    'each FORD setting is mapped by a row or ignored with a reason');
  eq(Object.keys(FORD_IGNORED).filter((f) => fordKeys.includes(f) || !Object.hasOwn(FORD_FIELDS, f)), [],
    'an ignored FORD setting is FORD\'s and maps to nothing');

  // ---- the flags' values
  eq([parseSize('256k'), parseSize('1m'), parseSize('300000'), parseSize('none'), parseSize('1M')],
    [{ maxBytes: 262144 }, { maxBytes: 1048576 }, { maxBytes: 300000 }, false, { maxBytes: 1048576 }],
    '--split: 256k, 1m, bytes and none');
  ok(['12q', '', '0', '-1'].every((s) => { try { parseSize(s); return false; } catch { return true; } }),
    '--split refuses what is no size');
  eq([parseMacro('USE_MPI'), parseMacro('N=4'), parseMacro('F(x)=x+1'), parseMacro('E=')],
    [{ USE_MPI: true }, { N: '4' }, { 'F(x)': 'x+1' }, { E: '' }], '-D NAME[=VALUE]');
  ok(['=1', '1A', 'A B'].every((s) => { try { parseMacro(s); return false; } catch { return true; } }),
    '-D refuses a name that is no macro name');
  eq(parseLinks('lapack=mkl, mpi=mpich'), { lapack: 'mkl', mpi: 'mpich' }, '--links pairs');
  let linkError = '';
  try {
    parseLinks('mpi=nope');
  } catch (e) {
    linkError = e.message;
  }
  ok(linkError.startsWith('--links: mpi takes openmpi, mpich or standard'), `--links checks providers: ${linkError}`);
  eq([KEY('output.display').parse('public,private'), KEY('hpc.cards').parse('none'), KEY('sources.fixedLength')
    .parse('132'), KEY('output.sourceMaxLines').parse('50'), KEY('cpp.includeDirs').parse('inc'),
  KEY('output.languages').parse('feynman, d2')],
  [['public', 'private'], false, 132, 50, ['inc'], ['feynman', 'd2']], '--display, --library-cards, --fixed-length, '
    + '--source-max-lines, -I and --languages as values of their keys');
  ok(['80', 'x'].every((s) => { try { KEY('sources.fixedLength').parse(s); return false; } catch { return true; } }),
    '--fixed-length takes 0, 72 or 132');

  // ---- merging: objects key by key, arrays replace, except the lists that add
  eq(deepMerge({ a: { b: 1, c: [1] }, d: [1, 2] }, { a: { c: [2] }, d: [3] }), { a: { b: 1, c: [2] }, d: [3] },
    'objects merge and arrays replace');
  eq(deepMerge({ s: { x: ['a'] }, t: ['k'] }, { s: { x: ['b'] }, t: ['l'] }, { adding: ['s.x'] }),
    { s: { x: ['a', 'b'] }, t: ['l'] }, 'a list at an adding key joins the one below');
  eq(deepMerge({ g: { depth: 3 } }, { g: 'none' }), { g: 'none' }, 'a value replaces an object');
  eq(deepMerge({ g: 'units' }, { g: { depth: 1 } }), { g: { depth: 1 } }, 'and an object a value');
  const proto = deepMerge({}, JSON.parse('{"__proto__": {"polluted": 1}}'));
  ok(Object.hasOwn(proto, '__proto__') && ({}).polluted === undefined && proto.polluted === undefined,
    'a key __proto__ stays a key');

  // ---- flatten: the flat generate() options of SPEC §2.2's example
  const exampleConfig = {
    ford: 'doc/project.md',
    root: '.',
    sources: { dirs: ['src'], exclude: [], extensions: ['f90', 'F90'], fixedExtensions: ['f'], freeExtensions: ['f90'],
      form: 'free', fixedLength: 132 },
    cpp: { macros: { _OPENMP: 1 }, includeDirs: ['include'], keepAllBranches: false, command: 'cpp -traditional-cpp -E' },
    fypp: { command: ['fypp', '-DMAXRANK=4'], extensions: ['fypp'] },
    docs: { marks: {}, aliases: {}, includeRoot: '.' },
    pages: { dir: 'doc/pages', out: 'docs/content/docs/guide', baseUrl: '/docs/guide' },
    output: { dir: 'docs/content/docs/api', baseUrl: '/docs/api', siteUrl: 'https://org.github.io/code',
      public: 'docs/public', mode: 'commit', title: 'Code', description: 'The code.', intro: 'Hello.',
      defaultOpen: true, display: ['public'], math: 'katex', languages: ['feynman'], source: 'link', sourceMaxLines: 200,
      graphs: 'units', split: { maxBytes: 131072 }, search: 'entities', hpcPage: false },
    hpc: { links: {}, cards: true, wrappers: {} },
    repo: { url: 'https://github.com/org/code', rev: 'main', root: 'lib' },
    external: { other: 'https://org.github.io/other' },
    extraMods: { netcdf: 'https://docs.unidata.ucar.edu/netcdf-fortran' },
    strict: false,
  };
  const flat = {
    root: '.', sources: ['src'], exclude: [], extensions: ['f90', 'F90'], fixedExtensions: ['f'],
    freeExtensions: ['f90'], form: 'free', fixedLength: 132,
    cpp: { macros: { _OPENMP: 1 }, includeDirs: ['include'], keepAllBranches: false, command: 'cpp -traditional-cpp -E' },
    fypp: { command: ['fypp', '-DMAXRANK=4'], extensions: ['fypp'] },
    marks: {}, aliases: {}, includeRoot: '.',
    out: 'docs/content/docs/api', baseUrl: '/docs/api', siteUrl: 'https://org.github.io/code', public: 'docs/public',
    title: 'Code', description: 'The code.', intro: 'Hello.', defaultOpen: true, display: ['public'], math: 'katex',
    languages: ['feynman'], source: 'link', sourceMaxLines: 200, graphs: { calls: false }, split: { maxBytes: 131072 },
    search: 'entities', hpcPage: false, hpc: { links: {}, cards: true, wrappers: {} },
    repo: { url: 'https://github.com/org/code', rev: 'main', root: 'lib' },
    external: { other: 'https://org.github.io/other' },
    extraMods: { netcdf: 'https://docs.unidata.ucar.edu/netcdf-fortran' },
    pages: { dir: 'doc/pages', out: 'docs/content/docs/guide', baseUrl: '/docs/guide' },
  };
  same(flatten(exampleConfig), flat, "flatten: SPEC §2.2's example as generate()'s flat options");
  eq([flatten({ output: { graphs: 'mermaid' } }).graphs, flatten({ output: { graphs: 'none' } }).graphs,
    flatten({ output: { graphs: { depth: 1 } } }).graphs], [true, false, { depth: 1 }], 'graphs: mermaid, none, an object');
  eq(flatten({ repo: { rev: 'main' }, fypp: { extensions: ['fypp'] }, pages: { out: 'x' }, strict: true,
    output: { mode: 'prebuild' }, ford: 'f.md' }), {},
  'no repo without a URL, no fypp without a command, no pages without a folder, and no ford, strict or mode');
  ok(defineConfig(exampleConfig) === exampleConfig, 'defineConfig returns its argument');
  const every = {};
  for (const k of KEYS) setPath(every, k.key, k.default ?? (k.type === 'boolean' ? true : k.type === 'string[]' ? ['x'] : 'x'));
  const flatEvery = flatten(every);
  const lost = KEYS.filter((k) => !['ford', 'config', 'strict', 'output.mode'].includes(k.key)).filter((k) => {
    const [g, s] = k.key.split('.');
    const name = { 'sources.dirs': 'sources', 'output.dir': 'out' }[k.key] ?? s ?? g;
    return !Object.hasOwn(flatEvery, name) && !Object.hasOwn(flatEvery[g] ?? {}, s);
  }).map((k) => k.key);
  eq(lost, [], 'flatten gives every key of KEYS an option, but ford, config, strict and output.mode');

  // ---- loadConfig with the example as a config file: its paths against the root, the defaults below it
  const ex = tree({ 'fumadocs-fortran.config.mjs': config(exampleConfig), 'doc/project.md': 'preprocess: false\n' });
  const r = await loadConfig({ cwd: ex });
  const at = (p) => path.join(ex, p);
  same(r.generate, {
    ...flat, root: ex, sources: [at('src')], marks: { ...DEFAULT_MARKS }, includeRoot: ex,
    cpp: { ...flat.cpp, includeDirs: [at('include')] }, out: at('docs/content/docs/api'), public: at('docs/public'),
    pages: { dir: at('doc/pages'), out: at('docs/content/docs/guide'), baseUrl: '/docs/guide' },
  }, "loadConfig: the example's generate options, every path absolute, the default marks below its {}");
  same({ ...r, generate: undefined }, {
    generate: undefined, pages: { dir: at('doc/pages'), out: at('docs/content/docs/guide'), baseUrl: '/docs/guide' },
    mode: 'commit', strict: false, external: flat.external, extraMods: flat.extraMods, publicDir: at('docs/public'),
    siteUrl: 'https://org.github.io/code', files: { config: at('fumadocs-fortran.config.mjs'), ford: at('doc/project.md') },
    ignored: [], warnings: [],
  }, "loadConfig: the rest of the ResolvedConfig of the example");

  // ---- the defaults alone
  const empty = tree({});
  const d = await loadConfig({ cwd: empty });
  same(d.generate, {
    root: empty, sources: [empty], exclude: [], extensions: EXTENSIONS, fixedLength: 72,
    cpp: { macros: {}, includeDirs: [], keepAllBranches: false }, marks: DEFAULT_MARKS, aliases: {}, includeRoot: empty,
    out: path.join(empty, 'content/docs/api'), baseUrl: '/docs/api', title: 'API reference', defaultOpen: false,
    display: ['public', 'protected'], math: 'katex', languages: [], source: 'embed', sourceMaxLines: 400, graphs: true,
    split: { maxBytes: 262144 }, search: 'auto', hpcPage: true, hpc: { links: {}, cards: true, wrappers: {} },
    external: {}, extraMods: {},
  }, 'the defaults alone: today\'s defaults of generate and of the command line');
  same([d.mode, d.strict, d.files, d.ignored, d.warnings, d.pages], ['commit', false, {}, [], [], undefined],
    'the defaults alone: commit mode, not strict, no files read');
  ok(defaults().sources.extensions !== defaults().sources.extensions, 'each defaults layer is a copy');

  // ---- each layer alone, then their order: the command line, the config file, [extra.fumadocs-fortran], FORD,
  // fpm.toml, the defaults
  const title = async (cwd, options = {}) => (await loadConfig({ cwd, ...options })).generate.title;
  const cli = { output: { title: 'from-cli' } };
  eq(await title(empty, { cli }), 'from-cli', 'the command line alone');
  eq(await title(tree({ 'fumadocs-fortran.config.mjs': config({ output: { title: 'from-config' } }) })), 'from-config',
    'the config file alone');
  eq(await title(tree({ 'fpm.toml': '[extra.fumadocs-fortran]\noutput.title = "from-extra"\n' })), 'from-extra',
    '[extra.fumadocs-fortran] alone');
  eq(await title(tree({ 'fpm.toml': '[extra.ford]\nproject = "from-extra-ford"\n' })), 'from-extra-ford',
    '[extra.ford] alone');
  eq(await title(tree({ 'ford.md': 'project: from-ford\n' }), { ford: 'ford.md' }), 'from-ford',
    'the FORD project file alone, read when named');
  eq(await title(tree({ 'ford.md': 'project: from-ford\n' })), 'API reference', 'and not read when not named');
  eq(await title(tree({ 'fpm.toml': 'name = "from-fpm"\n' })), 'from-fpm', 'fpm.toml alone');
  const all = tree({
    'fpm.toml': 'name = "from-fpm"\n\n[extra.fumadocs-fortran]\noutput.title = "from-extra"\n',
    'ford.md': 'project: from-ford\n',
    'with-title.mjs': config({ ford: 'ford.md', output: { title: 'from-config' } }),
    'without-title.mjs': config({ ford: 'ford.md' }),
  });
  eq([await title(all, { config: 'with-title.mjs', cli }), await title(all, { config: 'with-title.mjs' }),
    await title(all, { config: 'without-title.mjs' })], ['from-cli', 'from-config', 'from-extra'],
  'the command line over the config file over [extra.fumadocs-fortran]');
  const lower = tree({ 'fpm.toml': 'name = "from-fpm"\n', 'ford.md': 'project: from-ford\n' });
  eq([await title(lower, { ford: 'ford.md' }), await title(lower)], ['from-ford', 'from-fpm'],
    'the FORD project file over fpm.toml over the defaults');
  const both = tree({ 'fpm.toml': '[extra.ford]\nproject = "from-extra-ford"\n',
    'ford.md': 'project: from-ford\n\nIts text.\n' });
  const fb = await loadConfig({ cwd: both, ford: 'ford.md' });
  eq([fb.generate.title, fb.generate.intro], ['from-extra-ford', 'Its text.'],
    "[extra.ford] over the project file's settings, as FORD 7.0.13 reads them, and the file's text as the introduction");
  ok(fb.warnings.some((w) => w.includes('ford.md') && w.includes('[extra.ford]')),
    `a warning that the project file's settings are not read: ${fb.warnings}`);

  // ---- deep merge and the command line's adding lists
  const merging = tree({
    'fumadocs-fortran.config.mjs': config({
      sources: { dirs: ['src'], exclude: ['src/old/**'] }, cpp: { macros: { A: 1 }, includeDirs: ['inc1'] },
      hpc: { links: { mpi: 'mpich' } }, docs: { marks: { docmark: '' } }, output: { display: ['public'] },
    }),
  });
  const m = (await loadConfig({ cwd: merging, cli: {
    sources: { dirs: ['lib'], exclude: ['b/**'] }, cpp: { macros: { B: true }, includeDirs: ['inc2'] },
    hpc: { links: { openmp: '6.0' } },
  } })).generate;
  eq(m.cpp.macros, { A: 1, B: true }, '-D adds to the config\'s macros');
  eq(m.cpp.includeDirs, [path.join(merging, 'inc1'), path.join(merging, 'inc2')], '-I adds to its include folders');
  eq(m.exclude, ['src/old/**', 'b/**'], '--exclude adds to its globs');
  eq(m.sources, [path.join(merging, 'lib')], 'the paths given replace its sources');
  eq(m.hpc.links, { mpi: 'mpich', openmp: '6.0' }, 'hpc.links merge library by library');
  eq(m.marks, { ...DEFAULT_MARKS, docmark: '' }, 'one mark switched off, the others kept');
  eq(m.display, ['public'], 'an array replaces the default');

  // ---- unknown keys and bad values
  const code = async (files, options = {}) => {
    const e = await failure(loadConfig({ cwd: tree(files), ...options }));
    return e ? `${e.code}: ${e.message}` : 'no error';
  };
  const unknownKey = await code({ 'fumadocs-fortran.config.mjs': config({ output: { titel: 'x' } }) });
  ok(/^config-key: fumadocs-fortran\.config\.mjs: unknown key output\.titel$/.test(unknownKey),
    `an unknown key in the config file is an error naming it and the file: ${unknownKey}`);
  ok((await code({ 'fumadocs-fortran.config.mjs': config({ outputs: {} }) })).includes('unknown key outputs'),
    'an unknown group too');
  ok((await code({ 'fumadocs-fortran.config.mjs': config({ config: 'other.mjs' }) })).startsWith('config-key'),
    'config is a flag, not a key of the file');
  ok((await code({}, { cli: { output: { colour: 'red' } } })).includes('the command line: unknown key output.colour'),
    'an unknown key of the command line\'s layer');
  for (const [obj, what] of [
    [{ output: { math: 'latex' } }, 'output.math takes katex or code, not "latex"'],
    [{ sources: { fixedLength: 80 } }, 'sources.fixedLength takes 0, 72 or 132, not 80'],
    [{ output: { display: ['public', 'secret'] } }, 'output.display takes a list of public, protected or private'],
    [{ output: { graphs: 'all' } }, 'output.graphs takes mermaid, none or units, true, false or'],
    [{ output: { split: 1000 } }, 'output.split takes false or { maxBytes }'],
    [{ cpp: { macros: { A: [1] } } }, 'cpp.macros takes an object of strings, numbers and booleans'],
    [{ docs: { marks: { docmark: '!!' } } }, 'docs.marks takes marks of one character each'],
    [{ hpc: { links: { mpi: 'intel' } } }, 'hpc.links: mpi takes openmpi, mpich or standard'],
    [{ hpc: { wrappers: { mp_bcast: 'mpich' } } }, 'hpc.wrappers: "mp_bcast" takes a library, mpi, openmp, openacc, cuda, '
      + 'coarray, blas, lapack or scalapack, not "mpich"'],
    [{ hpc: { wrappers: 'mpi' } }, "hpc.wrappers takes an object of procedure → library, such as { mp_bcast: 'mpi' }"],
    [{ strict: 'yes' }, 'strict takes true or false, not "yes"'],
    [{ sources: 'src' }, 'sources takes an object, not "src"'],
  ]) {
    const got = await code({ 'fumadocs-fortran.config.mjs': config(obj) });
    ok(/^config-(value|key): /.test(got) && got.includes(what), `a bad value: ${what}: ${got}`);
  }
  ok((await code({ 'fumadocs-fortran.config.mjs': config({ output: { split: { max: 1 } } }) }))
    .includes('unknown key output.split.max'), 'an unknown key inside an object value');
  const extraUnknown = await loadConfig({ cwd: tree({ 'fpm.toml': '[extra.fumadocs-fortran]\ncolour = "red"\n'
    + 'root = "elsewhere"\noutput.title = "kept"\n' }) });
  eq([extraUnknown.generate.title, extraUnknown.ignored.map((x) => x.key)],
    ['kept', ['extra.fumadocs-fortran.colour', 'extra.fumadocs-fortran.root']],
  'in [extra.fumadocs-fortran] an unknown key, and root, are ignored, not errors');
  ok((await code({}, { config: 'nowhere.mjs' })) === 'config-missing: config file not found: nowhere.mjs',
    'a named config file that does not exist');
  ok((await code({}, { ford: 'nowhere.md' })).startsWith('ford-missing: FORD project file not found: '),
    'a named FORD project file that does not exist');
  const syntax = await code({ 'fumadocs-fortran.config.mjs': 'export default { output: { title: "x" }\n' });
  ok(syntax.startsWith('config-import: fumadocs-fortran.config.mjs: '), `a config file that does not parse: ${syntax}`);
  ok((await code({ 'fumadocs-fortran.config.mjs': 'export const x = 1;\n' })).includes('default export'),
    'a config file without a default export');
  const imports = await code({ 'fumadocs-fortran.config.mjs': "import 'no-such-package-fdf';\nexport default {};\n" });
  ok(imports.startsWith('config-import') && imports.includes('no-such-package-fdf'),
    `a config file whose import fails names it: ${imports}`);
  // a config file saved again within a file system's time resolution (1 s, 2 s): its time unchanged, its new text is
  // read, as the import is keyed on a hash of the bytes; the same bytes again give the module imported before
  {
    const dir = tree({ 'fumadocs-fortran.config.mjs': config({ output: { title: 'First' } }) });
    const file = path.join(dir, 'fumadocs-fortran.config.mjs');
    const at = new Date('2026-01-02T03:04:05Z');
    fs.utimesSync(file, at, at);
    const first = (await loadConfig({ cwd: dir })).generate.title;
    fs.writeFileSync(file, config({ output: { title: 'Second' } }));
    fs.utimesSync(file, at, at);
    const second = (await loadConfig({ cwd: dir })).generate.title;
    fs.writeFileSync(file, config({ output: { title: 'First' } }));
    fs.utimesSync(file, at, at);
    eq([first, second, (await loadConfig({ cwd: dir })).generate.title], ['First', 'Second', 'First'],
      'a config file changed with its time unchanged is imported again: the import follows its bytes');
  }
  const toml = await code({ 'fpm.toml': 'name = "x"\nversion = 1.2.3\n' });
  ok(toml.startsWith('config-toml: fpm.toml:2: '), `fpm.toml that does not parse: file and line: ${toml}`);
  ok((await code({ 'ford.md': 'graph: maybe\n' }, { ford: 'ford.md' }))
    .startsWith('config-ford: ford.md: graph takes true or false, not "maybe"'), 'a FORD setting of the wrong type');
  eq(await code({ 'ford.md': 'parallel: many\nextra_filetypes: .inc\n' }, { ford: 'ford.md' }), 'no error',
    'the values of the settings that map to nothing are not read');
  ok(['config-missing', 'ford-missing', 'config-import', 'config-key', 'config-value', 'config-toml', 'config-ford']
    .every((c) => CONFIG_ERRORS.has(c)) && new ConfigError('config-key', 'x').code === 'config-key',
  'CONFIG_ERRORS lists the codes, for the command line\'s exit 2');

  // ---- a config file without an import loads; discovery from a sub-folder, up to the repository's root
  const found = tree({ 'fumadocs-fortran.config.mjs': 'export default { output: { title: "found" } };\n',
    'a/b/.keep': '' });
  eq(await title(path.join(found, 'a/b')), 'found', 'a config file without an import, found from a sub-folder');
  eq((await loadConfig({ cwd: path.join(found, 'a/b') })).generate.root, found, 'its folder is the root');
  const js = tree({ 'fumadocs-fortran.config.js': 'export default { output: { title: "js" } };\n',
    'package.json': '{ "type": "module" }\n' });
  eq(await title(js), 'js', 'fumadocs-fortran.config.js too');
  const outer = tree({ 'fumadocs-fortran.config.mjs': config({ output: { title: 'outside' } }) });
  fs.mkdirSync(path.join(outer, 'inner/.git'), { recursive: true });
  fs.mkdirSync(path.join(outer, 'inner/sub'), { recursive: true });
  eq([findConfig(path.join(outer, 'inner/sub')), await title(path.join(outer, 'inner/sub'))], [null, 'API reference'],
    "discovery stops at the repository's root (a folder holding .git)");

  // ---- paths: root against the config file's folder, the file's other paths against the root, the command line's
  // against the working folder
  const paths = tree({
    'site/fumadocs-fortran.config.mjs': config({ root: '..', ford: 'doc/ford.md', sources: { dirs: ['src'],
      exclude: ['src/old/**', '*.inc.f90'] }, output: { dir: 'site/content/api', public: 'site/public' },
    external: { other: 'https://example.org/other', local: 'other-docs' } }),
    'doc/ford.md': 'include: ../include\n',
  });
  const p = await loadConfig({ cwd: path.join(paths, 'site'), cli: { sources: { exclude: ['../src/gen/**', '*.tmp'] },
    cpp: { includeDirs: ['local'] } } });
  eq(p.generate.root, paths, "root: against the config file's folder");
  eq([p.generate.sources, p.generate.out, p.generate.public, p.files.ford],
    [[path.join(paths, 'src')], path.join(paths, 'site/content/api'), path.join(paths, 'site/public'),
      path.join(paths, 'doc/ford.md')], "the config file's paths: against the root");
  eq(p.generate.external, { other: 'https://example.org/other', local: path.join(paths, 'other-docs') },
    "an external project's folder against the root, its URL as it is");
  eq(p.generate.exclude, ['src/old/**', '*.inc.f90', 'src/gen/**', '*.tmp'],
    "the command line's globs against the working folder, made relative to the root; a name glob as it is");
  eq(p.generate.cpp.includeDirs, [path.join(paths, 'include'), path.join(paths, 'site/local')],
    "the FORD file's paths against its folder, and the command line's against the working folder");
  const moved = tree({ 'site/fumadocs-fortran.config.mjs': config({ root: '..', sources: { dirs: ['src'] } }) });
  const rooted = await loadConfig({ cwd: path.join(moved, 'site'), cli: { root: '../lib' } });
  eq([rooted.generate.root, rooted.generate.sources], [path.join(moved, 'lib'), [path.join(moved, 'lib/src')]],
    "--root: against the working folder, over the config file's root; the file's paths follow it");

  // ---- fpm.toml
  const stdlib = await loadConfig({ cwd: path.join(fixtures, 'stdlib') });
  eq([stdlib.generate.title, stdlib.generate.project, stdlib.generate.cpp.macros], ['stdlib', { version: '0.8.1',
    license: 'MIT', authors: ['stdlib contributors'], maintainers: ['@fortran-lang/stdlib'],
    copyright: '2019-2024 stdlib contributors' }, { MAXRANK: '7' }],
  "stdlib's fpm.toml: the name, the facts for the overview (its version from the file VERSION) and the macros");
  eq(stdlib.ignored.map((x) => `${x.key}`), ['preprocess.cpp.suffixes'], 'the cpp settings that mean nothing here');
  const fpm = await loadConfig({ cwd: path.join(fixtures, 'fpm') });
  eq([fpm.generate.title, fpm.generate.description, fpm.generate.cpp.macros, fpm.generate.project.badges],
    ['fpm', 'Fortran Package Manager', { FPM_RELEASE_VERSION: '0.14.0' }, undefined],
    "fpm's: {version} in a macro, and no badge for a metapackage of a feature");
  const tf = await loadConfig({ cwd: path.join(fixtures, 'toml-f') });
  eq([tf.generate.sources, tf.generate.project.authors, tf.generate.project.maintainers],
    [[path.join(fixtures, 'toml-f/src')], ['Sebastian Ehlert'], ['@awvwgk']], "toml-f's: [library] and its arrays");
  const own = tree({
    'fpm.toml': 'name = "own"\n[library]\nsource-dir = "lib"\ninclude-dir = ["inc", "inc2"]\n[fortran]\n'
      + 'source-form = "fixed"\n[dependencies]\nopenmp = "*"\nmpi = "*"\nhdf5 = "*"\nfoo.git = "https://example.org/foo"\n'
      + '[preprocess.cpp]\nmacros = ["A", "B=2"]\n[preprocess.fypp]\nx = 1\n',
    'src/.keep': '',
  });
  const o = (await loadConfig({ cwd: own })).generate;
  eq([o.sources, o.cpp.includeDirs, o.form, o.project.badges, o.cpp.macros],
    [[path.join(own, 'lib')], [path.join(own, 'inc'), path.join(own, 'inc2')], 'fixed', ['omp', 'mpi', 'hdf5'],
      { A: true, B: '2' }], 'fpm: source-dir, include-dir, source-form, metapackages as badges, macros');
  const defaultDirs = (await loadConfig({ cwd: tree({ 'fpm.toml': 'name = "x"\n', 'src/.keep': '', 'include/.keep': '' })
  })).generate;
  eq([defaultDirs.sources.map((s) => path.basename(s)), defaultDirs.cpp.includeDirs.map((s) => path.basename(s))],
    [['src'], ['include']], "fpm's default folders, src and include, where they exist");

  // ---- FORD project files: json-fortran's, unchanged
  const jf = await loadConfig({ cwd: path.join(fixtures, 'json-fortran'), ford: 'ford.md' });
  eq(jf.ignored.map((x) => x.key).sort(), ['author', 'output_dir', 'favicon', 'project_download', 'github', 'website',
    'twitter', 'sort', 'coloured_edges', 'extra_filetypes', 'print_creation_date', 'creation_date', 'md_extensions']
    .sort(), "json-fortran's ford.md: exactly the 13 settings that map to nothing are ignored");
  ok(jf.ignored.every((x) => x.reason && x.file === path.join(fixtures, 'json-fortran/ford.md')),
    'each with its reason and file');
  eq([jf.generate.cpp.command, jf.generate.fypp, jf.generate.cpp.macros, jf.generate.cpp.keepAllBranches],
    [undefined, undefined, { __GFORTRAN__: true }, false],
    'its gfortran -E keeps the built-in cpp, with __GFORTRAN__, which gfortran defines');
  eq(jf.warnings, [], 'and gives no warning');
  eq([jf.generate.title, jf.generate.description, jf.generate.repo.url, jf.generate.sources, jf.generate.display,
    jf.generate.source, jf.generate.graphs, jf.generate.marks],
  ['JSON-Fortran', 'JSON-Fortran -- A Modern Fortran JSON API', 'https://github.com/jacobwilliams/json-fortran',
    [path.join(fixtures, 'json-fortran/src')], ['public', 'protected', 'private'], 'embed', true,
    { ...DEFAULT_MARKS, docmark: '!', predocmark: '<', docmarkAlt: '', predocmarkAlt: '>' }],
  'its 14 other settings map: project, summary, project_github, src_dir, display, source, graph and the marks');
  eq(Object.keys(jf.generate.extraMods), ['iso_fortran_env', 'ifcore', 'ieee_arithmetic'], 'extra_mods (name: url)');
  eq([jf.pages, jf.generate.intro.split('\n').slice(0, 3)], [{ out: path.join(fixtures, 'json-fortran/content/docs/guide'),
    baseUrl: '/docs/guide', media: path.join(fixtures, 'json-fortran/media') }, ['--------------------', '',
    '![json-fortran](media/json-fortran-logo-2.png)']],
  'media_dir; and the text after the metadata, without [TOC], is the introduction');

  // ---- a synthetic FORD file with every setting of the mapping
  const all2 = await loadConfig({ cwd: fixtures, ford: 'ford-all.md' });
  const g = all2.generate;
  const f = (x) => path.join(fixtures, x);
  same({
    title: g.title, description: g.description, repo: g.repo, sources: g.sources, exclude: g.exclude,
    extensions: g.extensions, fixedExtensions: g.fixedExtensions, fixedLength: g.fixedLength, cpp: g.cpp, fypp: g.fypp,
    marks: g.marks, aliases: g.aliases, includeRoot: g.includeRoot, display: g.display, source: g.source,
    graphs: g.graphs, pages: g.pages, extraMods: g.extraMods, external: g.external, intro: g.intro,
  }, {
    title: 'Synthetic', description: 'Every setting the FORD import maps.\nA second line of the summary.',
    repo: { url: 'https://github.com/example/synthetic', rev: 'main' }, sources: [f('src'), f('lib')],
    exclude: ['legacy.f90', 'src/old/**.f90', 'src/tests/**'], extensions: ['f90', 'F90', 'fypp', 'f'],
    fixedExtensions: ['f'], fixedLength: 0,
    cpp: { macros: { MAXRANK: '4', USE_MPI: true, WIDTH: '8' }, includeDirs: [f('include')], keepAllBranches: false },
    fypp: { command: ['fypp', '-DMAXRANK=4', '-I', 'include', '-DUSE_MPI', '-DWIDTH=8', `-I${f('include')}`],
      extensions: ['fypp'] },
    marks: { ...DEFAULT_MARKS, docmark: '<', predocmark: '>', docmarkAlt: '', predocmarkAlt: '|' },
    aliases: { home: 'https://example.org', docs: 'https://example.org/docs' }, includeRoot: f('doc'),
    display: ['public', 'private'], source: 'embed', graphs: { depth: 3, maxNodes: 50 },
    pages: { dir: f('doc/pages'), out: f('content/docs/guide'), baseUrl: '/docs/guide', media: f('doc/media') },
    extraMods: { netcdf: 'https://docs.unidata.ucar.edu/netcdf-fortran' },
    external: { other: 'https://example.org/other', local: path.join(here, 'fixtures/other-docs') },
    intro: "The overview's text, with a [TOC] that stays in its sentence.\n\nIts {!README.md!} include.",
  }, 'every setting of the mapping, with a fypp preprocessor, whose -D and -I go to cpp too');
  eq(all2.ignored.map((x) => `${x.key}: ${x.reason === NOT_FORD ? 'not FORD\'s' : 'FORD\'s'}`),
    ['author: FORD\'s', 'sort: FORD\'s', 'proc_internals: FORD\'s', 'not_a_setting: not FORD\'s'],
    'the settings that map to nothing, and one that is not FORD\'s');
  eq(all2.warnings, [], 'fpp_extensions with fypp: no warning');

  // ---- the metadata's syntax and the other preprocessors
  eq([...readFordFile('project: P\nsummary: one\n    two\n\nText').meta], [['project', ['P']], ['summary', ['one',
    'two']]], 'no --- delimiters: metadata up to the first blank line; continuation lines indented by 4');
  eq([...readFordFile('---\nProject: P\n...\nText').meta], [['project', ['P']]], '--- and ..., keys case-insensitive');
  eq(readFordFile('# Title\n\nproject: no').meta.size, 0, 'a file that starts with text has no metadata');
  eq(readFordFile('---\nproject: P\n---\n\nText\n').body, '\nText\n', 'the text after the metadata');
  eq([preprocessorKind('cpp -traditional-cpp -E').kind, preprocessorKind('gfortran -E').kind,
    preprocessorKind('gcc-13 -E -P').kind, preprocessorKind('pcpp -D__GFORTRAN__ --passthru-comments').kind,
    preprocessorKind('/usr/bin/fypp -n').kind, preprocessorKind('python3 tools/fypp.py').kind,
    preprocessorKind('gfortran -cpp').kind, preprocessorKind('fpp -P').kind],
  ['cpp', 'cpp', 'cpp', 'cpp', 'fypp', 'fypp', 'command', 'command'],
  'cpp, gcc -E, gfortran -E and FORD\'s default pcpp keep the built-in cpp; fypp; any other command');
  eq(foldFlags(['cpp', '-DA', '-D', 'B=2', '-UC', '-U', 'D', '-undef', '-Iinc', '-I', 'inc2', '-P']),
    { macros: { A: true, B: '2', C: false, D: false }, includes: ['inc', 'inc2'] }, 'the -D, -U and -I folded');
  const variant = async (text) => loadConfig({ cwd: tree({ 'ford.md': text }), ford: 'ford.md' });
  const plain = await variant('project: P\n');
  eq(plain.generate.cpp.macros, { __GFORTRAN__: true }, "no preprocessor: FORD's default defines __GFORTRAN__");
  const cpp = await variant('preprocessor: cpp -traditional-cpp -E -DUSE_MPI -UOLD -I inc\nmacro: OLD\n         N=3\n');
  eq([cpp.generate.cpp.macros, cpp.generate.cpp.includeDirs.map((x) => path.basename(x)), cpp.generate.cpp.command],
    [{ USE_MPI: true, OLD: true, N: '3' }, ['inc'], undefined], "cpp's flags folded, then macro, as FORD orders them");
  const off = await variant('preprocess: false\npreprocessor: fypp\n');
  eq([off.generate.cpp.keepAllBranches, off.generate.fypp, off.generate.cpp.macros], [true, undefined, {}],
    'preprocess: false keeps every branch and runs no preprocessor');
  const alone = await variant('fpp_extensions: F90\n');
  ok(alone.warnings.length === 1 && alone.warnings[0].includes('fpp_extensions'),
    `fpp_extensions alone: a warning where FORD would keep every branch: ${alone.warnings}`);
  const other = await variant('preprocessor: fpp -P\nmacro: X=1\ninclude: inc\n');
  eq(other.generate.cpp.command, ['fpp', '-P', '-DX=1', `-I${path.join(path.dirname(other.files.ford), 'inc')}`],
    'any other command runs as cpp.command, with -D and -I as FORD gives them');
  const md = await variant('src_dir: ./code\nmd_base_dir: ./notes\nexclude: legacy/*\n');
  const mdRoot = path.dirname(md.files.ford);
  eq([md.generate.sources, md.generate.includeRoot, md.generate.exclude],
    [[path.join(mdRoot, 'code')], path.join(mdRoot, 'notes'), ['legacy/**']], 'src_dir, md_base_dir, a glob of exclude');
  const nested = tree({ 'doc/ford.md': 'project: P\n' });
  const nf = await loadConfig({ cwd: nested, ford: 'doc/ford.md' });
  eq([nf.generate.sources, nf.generate.includeRoot], [[path.join(nested, 'doc/src')], path.join(nested, 'doc')],
    "FORD's defaults where its paths differ: src_dir ./src and md_base_dir, against the project file's folder");

  // ---- [extra.ford]: toml-f's, unchanged
  eq([tf.generate.title, tf.generate.marks.docmark, tf.generate.marks.predocmark, tf.generate.exclude,
    tf.generate.extraMods, tf.files.ford], ['TOML-Fortran', '<', '>', ['test/**'],
    { iso_fortran_env: 'https://gcc.gnu.org/onlinedocs/gfortran/ISO_005fFORTRAN_005fENV.html' }, undefined],
  "toml-f's [extra.ford]: read without a project file named");
  eq(tf.ignored.filter((x) => x.key.startsWith('extra.ford.')).map((x) => x.key.slice(11)).sort(), ['author',
    'creation_date', 'externalize', 'favicon', 'github', 'md_extensions', 'print_creation_date', 'project_download',
    'project_website', 'sort'], 'its settings that map to nothing');

  // ---- the Showcase's config file gives the options gen-showcase.mjs gives generate()
  const showcase = await loadConfig({ cwd: repo, config: 'docs/showcase.config.mjs',
    cli: { output: { dir: path.join(out, 'config', 'showcase-config') } } });
  const a = await generate(showcase.generate);
  const b = await generate({
    root: repo, sources: ['examples/modern/src'], cpp: { macros: { _OPENMP: 1, USE_MPI: 1 } },
    out: path.join(out, 'config', 'showcase-script'), baseUrl: '/docs/showcase/modern', title: 'examples/modern',
    description: 'The reference generated for examples/modern: FORD, Doxygen and LAPACK comments, OpenMP, OpenACC '
      + 'and MPI.', display: ['public', 'protected', 'private'],
    repo: { url: 'https://github.com/Nevensky/fumadocs-fortran', rev: 'main' },
  });
  const read = (dir, files) => files.map((x) => fs.readFileSync(path.join(dir, x), 'utf8'));
  ok(a.written.length > 5 && canon(a.written) === canon(b.written)
    && canon(read(path.join(out, 'config', 'showcase-config'), a.written))
      === canon(read(path.join(out, 'config', 'showcase-script'), b.written)),
  'docs/showcase.config.mjs through loadConfig writes the pages gen-showcase.mjs writes, byte for byte');
  eq([showcase.files.config, showcase.generate.root], [path.join(repo, 'docs/showcase.config.mjs'), repo],
    "the Showcase's config: root '..', against the file's folder");
}

/** The KEYS row of a key. */
function KEY(key) {
  return KEYS.find((k) => k.key === key);
}
