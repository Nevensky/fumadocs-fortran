// init (SPEC §2.4, §1.4), on copies of examples/modern and of the fixture trees of test/fixtures/init/ (a site of
// Fumadocs' static template on Fumadocs 16 and one on 17, a site with source.config.ts, sources with every kind of cpp
// conditional) in the run's scratch folder: what it detects (the sources and where they come from, their forms, the cpp
// names with their counts, the HPC guards, OpenMP's !$ lines, fpm.toml and its [extra.ford], the site, its packages, MDX
// configuration, content folder and docs route); the config it writes, which loadConfig loads and generate uses;
// --force; the .gitignore lines; prebuild mode's .gitignore and package.json scripts; --from-ford on json-fortran's
// ford.md (its 13 ignored settings and the differences from FORD); the edits it prints, which applied to the site leave
// nothing to print, until the site has the packages of maths and graphs; the settings of Large references over 200,000
// lines; output.languages on a site with fumadocs-feynman; and its usage errors.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { main } from '../src/cli/index.js';
import { loadConfig } from '../src/config/index.js';
import {
  HPC_GUARDS, LARGE_LINES, compareVersions, findSite, readProject, readSite, scanCpp, versionOf,
} from '../src/init/detect.js';
import { configText, ignoreText, makePlan, scriptsText, shellWord } from '../src/init/write.js';
import { docsName, siteEdits } from '../src/init/edits.js';

export default async function ({ ok, eq, here, out }) {
  const repo = path.dirname(here);
  const fixtures = path.join(here, 'fixtures/init');
  const modern = path.join(repo, 'examples/modern/src');
  // a folder under a repository root of its own (a .git folder): copies of folders, then files
  let trees = 0;
  const tree = (copies = {}, files = {}) => {
    const dir = path.join(out, 'init', `t${++trees}`);
    fs.mkdirSync(path.join(dir, '.git'), { recursive: true });
    for (const [to, from] of Object.entries(copies)) fs.cpSync(from, path.join(dir, to), { recursive: true });
    for (const [name, text] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
      fs.writeFileSync(path.join(dir, name), text);
    }
    return dir;
  };
  const read = (dir, file) => {
    try {
      return fs.readFileSync(path.join(dir, file), 'utf8');
    } catch {
      return null;
    }
  };
  // a run of main() with its own streams
  const run = async (cwd, ...argv) => {
    let stdout = '';
    let stderr = '';
    const io = { cwd, stdout: { write: (s) => { stdout += s; } }, stderr: { write: (s) => { stderr += s; } } };
    const code = await main(argv, io);
    return { code, stdout, stderr };
  };
  const said = (r) => r.stderr.replace(/^fumadocs-fortran: /, '').trimEnd();
  const CONFIG = 'fumadocs-fortran.config.mjs';
  const site = path.join(fixtures, 'site');
  const siteConfig = path.join(fixtures, 'site-config');

  // ---- scanCpp: the names of #if, #ifdef, #ifndef, #elif and defined(), once per directive, and the !$ lines
  const par = fs.readFileSync(path.join(fixtures, 'cpp/src/par.F90'), 'utf8');
  const scanned = scanCpp(par, 'free');
  eq(Object.fromEntries([...scanned.names].sort()), {
    DEBUG: 1, HAVE_MPI: 1, LOCAL_FLAG: 1, MAXRANK: 1, MPI: 1, USE_GPU: 1, USE_MPI: 1, _OPENACC: 1, __CUDA: 1,
    __GFORTRAN__: 1,
  }, 'scanCpp: #ifdef, #ifndef, #if with defined() and defined NAME, #elif, a continued #if, `# if`; comments and '
    + 'numbers give no name');
  eq(scanned.ompLines, 2, 'scanCpp: the free-form !$ lines, not the !$omp directives');
  const old = scanCpp(fs.readFileSync(path.join(fixtures, 'cpp/src/old.f'), 'utf8'), 'fixed');
  eq([[...old.names], old.ompLines], [[['__MPI', 1]], 1], 'scanCpp: fixed form, a C$ line in columns 1 and 2, not C$OMP');
  const more = scanCpp('#  ifdef  A\n#if B && B\n#elifdef C\n#elifndef D\n#if defined (E)\n#include "x.h"\n#if 0\n'
    + '#ifdef\n  #ifndef F\n!$\n  !$& x\n!$acc kernels\n!$omp end parallel\n');
  eq([Object.fromEntries([...more.names].sort()), more.ompLines], [{ A: 1, B: 1, C: 1, D: 1, E: 1, F: 1 }, 2],
    'scanCpp: blanks after #, a name once per directive, #elifdef and #elifndef, defined (E), no #include or number; '
      + '!$ alone and !$&, not !$acc');
  eq(scanCpp('C$    X = 1\n*$1   Y = 2\nc$omp parallel\n!$acc loop\nC     $ not\n', 'fixed').ompLines, 2,
    'scanCpp: fixed-form conditional lines with blanks or digits in columns 3 to 5');
  eq(HPC_GUARDS, ['_OPENMP', '_OPENACC', 'USE_MPI', 'MPI', '__MPI', 'HAVE_MPI', '__CUDA', 'USE_CUDA', '_CUDA', 'USE_GPU'],
    "the HPC guards of SPEC §2.4");

  // ---- versions
  eq([versionOf('16.19.4'), versionOf('^16.18.4'), versionOf('npm:@fumadocs/base-ui@16.19.4'), versionOf('latest'),
    versionOf('file:..')], ['16.19.4', '16.18.4', '16.19.4', null, null], 'versionOf: a version, a range, an alias');
  ok(compareVersions('16.18.4', '16.18.4') === 0 && compareVersions('16.10.0', '16.18.4') < 0
    && compareVersions('17.0.0', '16.99.99') > 0, 'compareVersions by the three numbers');

  // ---- examples/modern beside a site of the static template: what init detects, writes and prints
  const t1 = tree({ src: modern, docs: site });
  const r1 = await run(t1, 'init');
  eq([r1.code, r1.stderr], [0, ''], `init on examples/modern: exit 0, no warning: ${r1.stderr}`);
  const text1 = read(t1, CONFIG) ?? '';
  ok(text1.startsWith("/** @type {import('fumadocs-fortran').Config} */\nexport default {\n") && !/^import\b/m.test(text1)
    && text1.endsWith('};\n'), 'the config: export default {…} with a JSDoc @type and no import');
  const c1 = await loadConfig({ cwd: t1 });
  eq([c1.files.config, c1.generate.sources, c1.generate.cpp.macros, c1.generate.out, c1.generate.baseUrl, c1.mode,
    c1.generate.math, c1.generate.graphs],
  [path.join(t1, CONFIG), [path.join(t1, 'src')], { _OPENMP: 1, USE_MPI: 1 }, path.join(t1, 'docs/content/docs/api'),
    '/docs/api', 'commit', 'katex', true],
  'the written config loads: sources src, the HPC guards as 1, output.dir in the site\'s content folder at /docs/api');
  ok(r1.stdout.startsWith('wrote fumadocs-fortran.config.mjs\n')
    && r1.stdout.includes('\n  sources: src, 3 files, 540 lines: 2 in free form, 1 in fixed form\n')
    && r1.stdout.includes('\n  cpp.macros: _OPENMP and USE_MPI, the HPC guards the sources test\n')
    && r1.stdout.includes('\n  output: docs/content/docs/api at /docs/api\n'),
  `init says what it wrote: the sources, their forms, the macros, the output: ${r1.stdout.split('\n\n')[0]}`);
  ok(text1.includes('(_OPENMP: 1, USE_MPI: 5)'), 'the config says how many directives test each guard');
  eq(read(t1, '.gitignore'), "# fumadocs-fortran's cache: the modules.json of external projects\n"
    + '.fumadocs-fortran-cache/\n', 'the cache folder in the top folder\'s .gitignore, made when missing');
  ok(r1.stdout.includes('\nsite: docs, fumadocs-core 16.19.4, fumadocs-mdx 15.6.3; the docs collection in lib/source.ts '
    + '(fumadocs-mdx/macro)\n'), 'the site: docs/, its versions and its macro API');
  const want1 = [
    'docs/lib/source.ts: the docs collection\'s page schema and MDX options, and the loader\'s plugin',
    "  + import { applyMdxPreset } from 'fumadocs-mdx/config';",
    "  + import { fortranPageSchema, withFortran } from 'fumadocs-fortran/mdx';",
    "  + import { fortranPlugin } from 'fumadocs-fortran/source';",
    "  + import remarkMath from 'remark-math';",
    "  + import rehypeKatex from 'rehype-katex';",
    '  @@ defineDocs({ docs: { … } })',
    '  -     schema: pageSchema,',
    '  +     schema: fortranPageSchema(pageSchema),',
    '  +     mdxOptions: applyMdxPreset(withFortran({ math: { remarkMath, rehypeKatex }, graphs: true })),',
    '  @@ loader({ … })',
    '  -   plugins: [lucideIconsPlugin()],',
    '  +   plugins: [lucideIconsPlugin(), fortranPlugin()],',
    '',
    "docs/components/mdx.tsx: the components, after Fumadocs' own",
    "  + import { fortranComponents } from 'fumadocs-fortran/react';",
    "  + import { Mermaid } from 'fumadocs-fortran/mermaid';",
    '  @@ after ...defaultMdxComponents,',
    '  +     ...fortranComponents,',
    '  +     Mermaid,',
    '',
    "docs/app/global.css: the stylesheet, after Fumadocs' own",
    "  @@ after @import 'fumadocs-ui/css/preset.css';",
    "  + @import 'fumadocs-fortran/style.css';",
    '',
    "docs/app/layout.tsx: KaTeX's stylesheet, before the site's own",
    "  @@ before import './global.css';",
    "  + import 'katex/dist/katex.css';",
  ].join('\n');
  ok(r1.stdout.includes(want1), `the edits Get started makes, read against the site's files: ${r1.stdout}`);
  eq(['lib/source.ts', 'components/mdx.tsx', 'app/global.css', 'app/layout.tsx', 'package.json'].filter((f) =>
    read(path.join(t1, 'docs'), f) !== read(site, f)), [], 'init edits none of the site\'s files');
  ok(r1.stdout.endsWith('next, generate the reference with a script of the site, and commit it with the site:\n'
    + '  npm install --prefix docs fumadocs-fortran\n'
    + '  npm pkg set --prefix docs scripts.reference="cd .. && fumadocs-fortran generate"\n'
    + '  npm run --prefix docs reference\n'), 'next: install the package in the site, a reference script, and run it');
  const g1 = await run(t1, 'generate');
  ok(g1.code === 0 && / from 3 sources in /.test(g1.stdout)
    && (read(t1, 'docs/content/docs/api/index.mdx') ?? '').startsWith('---\ntitle: "API reference"\n')
    && /USE_MPI/.test(read(t1, 'docs/content/docs/api/solver_kernels.mdx') ?? ''),
  `generate uses the config unchanged, from the top folder: ${g1.stdout}${g1.stderr}`);

  // the printed edits, applied to the site's files, leave none to print
  const applied = tree({ src: modern, docs: site });
  const appliedSite = readSite(path.join(applied, 'docs'));
  const edits = siteEdits(appliedSite, { math: true, graphs: true });
  for (const e of edits) applyEdit(path.join(applied, 'docs', e.file), e.lines);
  eq(siteEdits(readSite(path.join(applied, 'docs')), { math: true, graphs: true }).filter((e) => !e.done)
    .map((e) => e.file), [], 'the edits applied by a script: the site has them all');
  ok(read(applied, 'docs/lib/source.ts').includes('    schema: fortranPageSchema(pageSchema),\n'
    + '    mdxOptions: applyMdxPreset(withFortran({ math: { remarkMath, rehypeKatex }, graphs: true })),\n'
    + '    postprocess: {'), 'and in their places');
  const r1b = await run(applied, 'init');
  ok(r1b.code === 0 && r1b.stdout.includes('\nthe site has the edits Get started makes\n'), 'init then has none to print');
  eq(siteEdits(readSite(path.join(repo, 'docs')), { math: true, graphs: true }).filter((e) => !e.done).map((e) => e.file),
    [], 'this repository\'s docs site has every edit (createFortranComponents counts)');

  // ---- the template of create-fumadocs-app 16.3.37, on Fumadocs 17: loader(…, { … }) with an empty list of plugins,
  // and a layout with metadata; then the same site with its edits, and with the packages of maths and graphs
  const t17 = tree({ src: modern, docs: path.join(fixtures, 'site-17') });
  const apply17 = (options) => {
    for (const e of siteEdits(readSite(path.join(t17, 'docs')), options)) applyEdit(path.join(t17, 'docs', e.file), e.lines);
  };
  const r17 = await run(t17, 'init');
  ok(r17.code === 0 && r17.stderr === '' && r17.stdout.includes([
    "docs/lib/source.ts: the docs collection's page schema and MDX options, and the loader's plugin",
    "  + import { applyMdxPreset } from 'fumadocs-mdx/config';",
    "  + import { fortranPageSchema, withFortran } from 'fumadocs-fortran/mdx';",
    "  + import { fortranPlugin } from 'fumadocs-fortran/source';",
    '  @@ defineDocs({ docs: { … } })',
    '  -     schema: pageSchema,',
    '  +     schema: fortranPageSchema(pageSchema),',
    '  +     mdxOptions: applyMdxPreset(withFortran()),',
    '  @@ loader(…, { … })',
    '  -   plugins: [],',
    '  +   plugins: [fortranPlugin()],',
    '\n'].join('\n')), `the edits to the template of Fumadocs 17: ${r17.stdout}${r17.stderr}`);
  apply17({ math: false, graphs: false });
  ok((await run(t17, 'init', '--force')).stdout.includes('\nthe site has the edits Get started makes\n'), 'applied: none left');
  const pkg17 = JSON.parse(read(t17, 'docs/package.json'));
  Object.assign(pkg17.dependencies, { katex: '^0.16.47', pele: '1.13.0', 'rehype-katex': '^7.0.1', 'remark-math': '^6.0.0' });
  fs.writeFileSync(path.join(t17, 'docs/package.json'), JSON.stringify(pkg17));
  const second17 = await run(t17, 'init', '--force');
  ok(second17.stdout.includes([
    "docs/lib/source.ts: the docs collection's page schema and MDX options, and the loader's plugin",
    "  + import remarkMath from 'remark-math';",
    "  + import rehypeKatex from 'rehype-katex';",
    '  @@ defineDocs({ docs: { … } })',
    '  -     mdxOptions: applyMdxPreset(withFortran()),',
    '  +     mdxOptions: applyMdxPreset(withFortran({ math: { remarkMath, rehypeKatex }, graphs: true })),',
    '',
    "docs/components/mdx.tsx: the components, after Fumadocs' own",
    "  + import { Mermaid } from 'fumadocs-fortran/mermaid';",
    '  @@ after ...defaultMdxComponents,',
    '  +     Mermaid,',
    '',
    "docs/app/layout.tsx: KaTeX's stylesheet, before the site's own",
    "  @@ before import './global.css';",
    "  + import 'katex/dist/katex.css';",
    '',
    'docs/app/global.css has its edits already',
    ''].join('\n')), `with the packages of maths and graphs, what the site lacks for these: ${second17.stdout}`);
  apply17({ math: true, graphs: true });
  ok(read(t17, 'docs/lib/source.ts').includes('    schema: fortranPageSchema(pageSchema),\n'
    + '    mdxOptions: applyMdxPreset(withFortran({ math: { remarkMath, rehypeKatex }, graphs: true })),\n  },\n')
    && (await run(t17, 'init', '--force')).stdout.includes('\nthe site has the edits Get started makes\n'),
  `applied: none left again: ${read(t17, 'docs/lib/source.ts')}`);

  // ---- --force
  const again = await run(t1, 'init');
  eq([again.code, said(again), again.stdout, read(t1, CONFIG)], [2, `${CONFIG} is there already: --force replaces it`,
    '', text1], 'a config there: exit 2, nothing written');
  fs.writeFileSync(path.join(t1, CONFIG), 'export default {};\n');
  const forced = await run(t1, 'init', '--force');
  ok(forced.code === 0 && read(t1, CONFIG) === text1 && forced.stdout.startsWith(`wrote ${CONFIG}, in place of the one `
    + 'there\n'), '--force replaces it');
  eq(read(t1, '.gitignore').match(/fumadocs-fortran-cache/g)?.length, 1, 'the cache line once, however often init runs');
  ok(forced.stdout.includes('\n.gitignore ignores .fumadocs-fortran-cache/ already\n'), 'and init says so');
  fs.renameSync(path.join(t1, CONFIG), path.join(t1, 'fumadocs-fortran.config.js'));
  const js = await run(t1, 'init');
  eq([js.code, said(js)], [2, 'fumadocs-fortran.config.js is there already: --force replaces it'],
    'a config named .js counts too');
  const jsForced = await run(t1, 'init', '--force');
  ok(jsForced.code === 0 && read(t1, 'fumadocs-fortran.config.js') === null && read(t1, CONFIG) === text1
    && jsForced.stdout.startsWith(`wrote ${CONFIG}; deleted fumadocs-fortran.config.js, which it replaces\n`),
  '--force replaces a .js config with the .mjs');

  // ---- every kind of cpp name, OpenMP's !$ lines, a fypp source; a site with source.config.ts named by --site
  const t2 = tree({ src: path.join(fixtures, 'cpp/src'), web: siteConfig });
  const r2 = await run(t2, 'init', '--site', 'web');
  eq(r2.code, 0, `init --site web: exit 0: ${r2.stderr}`);
  const c2 = await loadConfig({ cwd: t2 });
  eq(Object.keys(c2.generate.cpp.macros), ['_OPENMP', '_OPENACC', 'USE_MPI', 'MPI', '__MPI', 'HAVE_MPI', '__CUDA',
    'USE_GPU'], 'the HPC guards the sources test, _OPENMP for the !$ lines, as macros, in the order of the list');
  ok(Object.values(c2.generate.cpp.macros).every((v) => v === 1), 'each defined as 1');
  const text2 = read(t2, CONFIG) ?? '';
  ok(text2.includes('    //   DEBUG: 1, LOCAL_FLAG: 1, MAXRANK: 1, __GFORTRAN__: 1\n')
    && text2.includes('(_OPENMP: 3 !$ lines, _OPENACC: 1,'), `the other names in a comment, with their counts: ${text2}`);
  ok(text2.includes("  // 1 fypp source (.fypp) is read only with the command that runs fypp on it, such as:\n"
    + "  // fypp: { command: 'fypp' },\n"), 'a fypp source: the setting that reads it, in a comment');
  eq([c2.generate.out, c2.generate.baseUrl, c2.generate.math, c2.generate.graphs],
    [path.join(t2, 'web/content/docs/api'), '/guide/api', 'code', false],
  "the output in the site's content folder, under the loader's baseUrl; maths as code and no graphs without the "
    + 'packages');
  ok(said(r2).includes('warning: web has fumadocs-core 16.10.0, older than 16.18.4'), 'an old fumadocs-core: a warning');
  ok(r2.stdout.includes('\nweb/source.config.ts: the docs collection\'s page schema and MDX options\n'
    + "  + import { fortranPageSchema, withFortran } from 'fumadocs-fortran/mdx';\n"
    + '  @@ defineDocs({ docs: { … } })\n'
    + '  -     schema: frontmatterSchema,\n'
    + '  +     schema: fortranPageSchema(frontmatterSchema),\n'
    + '  @@ defineConfig({ … })\n'
    + '  -   mdxOptions: {\n  -     // MDX options\n  -   },\n'
    + '  +   mdxOptions: withFortran({\n  +     // MDX options\n  +   }),\n\n')
    && r2.stdout.includes('\nweb/src/lib/source.ts: the loader\'s plugin\n'
      + "  + import { fortranPlugin } from 'fumadocs-fortran/source';\n"
      + '  @@ loader({ … })\n'
      + '  +   plugins: [fortranPlugin()],\n')
    && r2.stdout.includes("\nweb/src/mdx-components.tsx: the components, after Fumadocs' own\n"
      + "  + import { fortranComponents } from 'fumadocs-fortran/react';\n"
      + "  @@ getMDXComponents, after Fumadocs' components\n"
      + '  +     ...fortranComponents,\n\n')
    && r2.stdout.includes('\nweb/src/app/global.css has its edits already\n')
    && !r2.stdout.includes('katex/dist/katex.css') && !r2.stdout.includes('Mermaid'),
  `source.config.ts and src/lib/source.ts: two files; src/mdx-components.tsx; no maths or graphs: ${r2.stdout}`);

  // ---- the working folder as the site, and the top folder given with --root
  const t3 = tree({ src: modern, site });
  const r3 = await run(path.join(t3, 'site'), 'init', '--root', '..');
  eq([r3.code, read(t3, CONFIG) !== null, read(path.join(t3, 'site'), CONFIG)], [0, true, null],
    `init --root .. in the site: the config in the top folder: ${r3.stderr}`);
  ok(r3.stdout.includes('\n  output: site/content/docs/api at /docs/api\n')
    && r3.stdout.startsWith(`wrote ${path.join(t3, CONFIG)}\n`)
    && r3.stdout.includes('\n  npm pkg set scripts.reference="cd .. && fumadocs-fortran generate"\n'),
  `the site is the working folder: no --prefix in the next commands: ${r3.stdout}`);

  // ---- no site; --site that is none; usage errors: nothing written
  const t4 = tree({ src: modern });
  const none = await run(t4, 'init');
  eq([none.code, said(none), none.stdout, read(t4, CONFIG)], [2, 'no Fumadocs site found: neither docs nor the working '
    + "folder has a package.json that depends on fumadocs-mdx; --site names the site's folder", '', null],
  'no site: exit 2, nothing written');
  fs.mkdirSync(path.join(t4, 'web'));
  fs.writeFileSync(path.join(t4, 'web/package.json'), '{ "dependencies": { "next": "16.4.6" } }\n');
  const notSite = await run(t4, 'init', '--site', 'web');
  eq([notSite.code, said(notSite)], [2, '--site web: no package.json there that depends on fumadocs-mdx'],
    '--site names a folder that is no site: exit 2');
  for (const [argv, message] of [
    [['init', 'src'], 'init takes no paths, not src: --root names the top folder'],
    [['init', '--mode', 'fast'], '--mode takes commit or prebuild'],
    [['init', '--root', 'nowhere'], '--root nowhere: no such folder'],
    [['init', '--site', 'web', '--force=yes'], '--force takes no value'],
  ]) {
    const r = await run(t4, ...argv);
    eq([r.code, said(r), r.stdout], [2, message, ''], `fumadocs-fortran ${argv.join(' ')}`);
  }
  const t5 = tree({ src: modern, docs: site });
  const noFord = await run(t5, 'init', '--from-ford', 'missing.md');
  eq([noFord.code, said(noFord), read(t5, CONFIG), read(t5, '.gitignore')], [2, 'FORD project file not found: missing.md',
    null, null], '--from-ford with a file that is missing: exit 2, nothing written');
  const t5b = tree({ docs: site });
  const empty = await run(t5b, 'init');
  eq([empty.code, empty.stderr], [0, 'fumadocs-fortran: warning: no Fortran source found in the top folder; if the '
    + "working folder is not the project's top folder, --root names it\n"], 'no Fortran source: the config, and a warning');
  ok(empty.stdout.includes('\n  sources: the top folder, no Fortran source\n')
    && read(t5b, CONFIG).includes("  sources: {\n    // no Fortran source\n    dirs: ['.'],\n  },\n"),
  `the sources: the top folder, as there is no src folder: ${empty.stdout}`);
  const help = await run(t5, 'init', '--help');
  ok(help.code === 0 && ['--root DIR', '--site DIR', '--from-ford FILE', '--mode commit|prebuild', '--force']
    .every((o) => help.stdout.includes(`\n  ${o} `)) && !help.stdout.includes('--strict'),
  `init --help lists its options: ${help.stdout}`);

  // ---- prebuild mode: the output folder git-ignored in the site, prebuild and predev scripts
  const t6 = tree({ src: modern, docs: site });
  const r6 = await run(t6, 'init', '--mode', 'prebuild');
  eq(r6.code, 0, `init --mode prebuild: exit 0: ${r6.stderr}`);
  eq((await loadConfig({ cwd: t6 })).mode, 'prebuild', "the config's output.mode");
  eq(read(t6, 'docs/.gitignore'), 'node_modules/\n.next/\nout/\n\n# the API reference, which the site generates before '
    + 'each build (fumadocs-fortran, prebuild mode)\n/content/docs/api/\n', "the output folder in the site's .gitignore");
  const pkg6 = JSON.parse(read(t6, 'docs/package.json'));
  eq(Object.entries(pkg6.scripts), [['predev', 'cd .. && fumadocs-fortran generate'], ['dev', 'next dev'],
    ['prebuild', 'cd .. && fumadocs-fortran generate'], ['build', 'next build'], ['start', 'serve out']],
  'predev before dev and prebuild before build, each from the top folder');
  ok(read(t6, 'docs/package.json').startsWith('{\n  "name": "site",\n') && read(t6, 'docs/package.json').endsWith('}\n'),
    "package.json keeps its indentation and its final newline");
  ok(r6.stdout.includes('\nadded /content/docs/api/ to docs/.gitignore\nadded the scripts prebuild and predev to '
    + 'docs/package.json, which run:\n  cd .. && fumadocs-fortran generate\n')
    && r6.stdout.endsWith('next, run the site, which generates the reference first (predev):\n'
      + '  npm install --prefix docs fumadocs-fortran\n  npm run --prefix docs dev\n'), `prebuild mode says so: ${r6.stdout}`);
  fs.mkdirSync(path.join(t6, 'docs/content/docs/api'), { recursive: true });
  const r6b = await run(t6, 'init', '--mode', 'prebuild', '--force');
  ok(r6b.code === 0 && read(t6, 'docs/.gitignore').match(/content\/docs\/api/g).length === 1
    && JSON.stringify(JSON.parse(read(t6, 'docs/package.json'))) === JSON.stringify(pkg6)
    && r6b.stdout.includes('\ndocs/.gitignore ignores /content/docs/api/ already\n')
    && r6b.stdout.includes('\ndocs/package.json: prebuild and predev run fumadocs-fortran already\n')
    && r6b.stdout.includes('\ndocs/content/docs/api is there; if git tracks it, stop tracking it:\n'
      + '  git rm -r --cached docs/content/docs/api\n'),
  `run again: no line or script twice, and a folder there: how to untrack it: ${r6b.stdout}`);
  // a prebuild script of the site's own stays; the site's .gitignore made
  const t7 = tree({ src: modern, web: siteConfig });
  const r7 = await run(t7, 'init', '--site', 'web', '--mode', 'prebuild');
  const pkg7 = JSON.parse(read(t7, 'web/package.json'));
  eq([r7.code, pkg7.scripts.prebuild, pkg7.scripts.predev, Object.keys(pkg7.scripts)],
    [0, 'node scripts/check.mjs', 'cd .. && fumadocs-fortran generate', ['predev', 'dev', 'prebuild', 'build']],
    "a prebuild script of the site's own is left as it is; predev is added");
  ok(r7.stdout.includes("\nweb/package.json: its prebuild script is left as it is (node scripts/check.mjs); have it run "
    + 'the generator first:\n  cd .. && fumadocs-fortran generate\n')
    && read(t7, 'web/.gitignore')?.endsWith('/content/docs/api/\n'), `and init says what to add to it: ${r7.stdout}`);

  // ---- the pure parts: .gitignore and package.json texts, the config's text
  ok(ignoreText('/.fumadocs-fortran-cache\n', '.fumadocs-fortran-cache/') === null
    && ignoreText('.fumadocs-fortran-cache/**\n', '.fumadocs-fortran-cache/') === null
    && ignoreText('# .fumadocs-fortran-cache/\n', '.fumadocs-fortran-cache/') !== null,
  'ignoreText: a line that ignores the same path counts, a comment does not');
  eq([ignoreText('', 'x/', 'n'), ignoreText('a', 'x/'), ignoreText('a\n\n', 'x/')], ['# n\nx/\n', 'a\n\nx/\n', 'a\n\nx/\n'],
    'ignoreText: after a blank line, the file ending with a newline');
  const tabs = scriptsText('{\n\t"scripts": {\n\t\t"build": "next build"\n\t}\n}', { prebuild: 'gen' });
  eq([tabs.text, tabs.added], ['{\n\t"scripts": {\n\t\t"prebuild": "gen",\n\t\t"build": "next build"\n\t}\n}', ['prebuild']],
    'scriptsText: tabs kept, no final newline added');
  eq([scriptsText('{', { a: 'b' }).error?.startsWith('it is no JSON'), scriptsText(null, { a: 'b' }).error,
    scriptsText('{"name":"x"}', { predev: 'g' }).text], [true, 'there is no package.json',
    '{\n  "name": "x",\n  "scripts": {\n    "predev": "g"\n  }\n}'], 'scriptsText: no JSON, no file, no scripts yet');
  // the scripts go in as lines of their own: CRLF line ends and one-line arrays kept; one with no script to run
  // before goes after the last; a scripts object on one line is written out again
  const crlf = '{\r\n  "name": "s",\r\n  "files": ["a", "b"],\r\n  "scripts": {\r\n    "dev": "next dev",\r\n'
    + '    "build": "next build"\r\n  },\r\n  "keywords": [ "x" ]\r\n}\r\n';
  eq(scriptsText(crlf, { prebuild: 'cd .. && gen', predev: 'cd .. && gen' }).text, '{\r\n  "name": "s",\r\n  "files": '
    + '["a", "b"],\r\n  "scripts": {\r\n    "predev": "cd .. && gen",\r\n    "dev": "next dev",\r\n    "prebuild": '
    + '"cd .. && gen",\r\n    "build": "next build"\r\n  },\r\n  "keywords": [ "x" ]\r\n}\r\n',
  'scriptsText: each script a line of its own before the one it runs before; CRLF and one-line arrays kept');
  eq([scriptsText('{\n  "files": ["a"],\n  "scripts": {\n    "start": "x"\n  }\n}', { prebuild: 'g', predev: 'g' }).text,
    scriptsText('{ "files": ["a"], "scripts": { "build": "b" } }\n', { prebuild: 'g' }).text],
  ['{\n  "files": ["a"],\n  "scripts": {\n    "start": "x",\n    "prebuild": "g",\n    "predev": "g"\n  }\n}',
    '{\n  "files": [\n    "a"\n  ],\n  "scripts": {\n    "prebuild": "g",\n    "build": "b"\n  }\n}\n'],
  'scriptsText: after the last script when none runs after it; a one-line scripts object: the file written out again');

  // ---- shell words: double quotes where sh expands nothing in them (cmd.exe reads them too), else single quotes
  eq(['docs/a-b', 'my docs', 'a$b', "it's $x", 'a`b`', 'say "x"'].map(shellWord),
    ['docs/a-b', '"my docs"', "'a$b'", "'it'\\''s $x'", "'a`b`'", '\'say "x"\''],
    'shellWord: bare, in double quotes, or in single quotes when $, ` or " is in it');
  const tq = tree({ 'top $HOME/src': modern, 'top $HOME/docs': site });
  const rq = await run(tq, 'init', '--root', 'top $HOME', '--mode', 'prebuild');
  ok(rq.code === 0 && rq.stdout.includes("\n  npm install --prefix 'top $HOME/docs' fumadocs-fortran\n"),
    `a folder with $ in its name: in single quotes, where sh expands nothing: ${rq.stdout}`);

  // ---- prebuild mode with FORD's page_dir: the pages' folder git-ignored too, and named in the hint
  const tp = tree({ docs: site }, {
    'doc.md': 'project: P\npage_dir: pages\n\nIntro.\n',
    'pages/index.md': 'title: Guide\n\nThe guide.\n',
    'src/p.f90': 'module p\nend module p\n',
  });
  const rp = await run(tp, 'init', '--from-ford', 'doc.md', '--mode', 'prebuild');
  ok(rp.code === 0 && read(tp, 'docs/.gitignore').endsWith('\n\n# the API reference, which the site generates before each '
    + 'build (fumadocs-fortran, prebuild mode)\n/content/docs/api/\n\n# FORD\'s pages, which the site generates before '
    + 'each build (fumadocs-fortran, prebuild mode)\n/content/docs/guide/\n')
    && rp.stdout.includes('\nadded /content/docs/api/ to docs/.gitignore\nadded /content/docs/guide/ to docs/.gitignore\n'),
  `page_dir in prebuild mode: both folders git-ignored in the site: ${rp.stdout}`);
  for (const d of ['api', 'guide']) fs.mkdirSync(path.join(tp, 'docs/content/docs', d), { recursive: true });
  const rp2 = await run(tp, 'init', '--from-ford', 'doc.md', '--mode', 'prebuild', '--force');
  ok(rp2.code === 0 && rp2.stdout.includes('\ndocs/.gitignore ignores /content/docs/guide/ already\n')
    && rp2.stdout.includes('\ndocs/content/docs/api and docs/content/docs/guide are there; if git tracks them, stop '
      + 'tracking them:\n  git rm -r --cached docs/content/docs/api\n  git rm -r --cached docs/content/docs/guide\n'),
  `and the hint names both folders: ${rp2.stdout}`);

  // ---- fpm.toml: [library] source-dir, its cpp macros; [extra.ford]
  const t8 = tree({ docs: site }, {
    'fpm.toml': 'name = "lib"\n[library]\nsource-dir = "lib"\n[preprocess]\n[preprocess.cpp]\nmacros = ["USE_MPI"]\n',
    'lib/a.F90': '#ifdef USE_MPI\nmodule a\nend module a\n#endif\n#ifdef _OPENMP\n#endif\n',
    'src/ignored.f90': 'module ignored\nend module ignored\n',
  });
  const r8 = await run(t8, 'init');
  const text8 = read(t8, CONFIG) ?? '';
  const c8 = await loadConfig({ cwd: t8 });
  eq([r8.code, c8.generate.sources, c8.generate.cpp.macros], [0, [path.join(t8, 'lib')], { USE_MPI: true, _OPENMP: 1 }],
    "fpm.toml's source-dir, left to fpm.toml; a guard its [preprocess.cpp] defines is not defined again");
  ok(!text8.includes('dirs:') && text8.includes("  // the sources: lib, from fpm.toml's [library] source-dir: 1 file, "
    + '6 lines: all in free form\n') && text8.includes('    // USE_MPI (1): set by fpm.toml\n')
    && r8.stdout.includes('\n  cpp: USE_MPI set by fpm.toml\n'), `and the config says so: ${text8}`);
  const t9 = tree({ docs: site }, {
    'fpm.toml': 'name = "x"\n[extra.ford]\nsrc_dir = ["code"]\nproject = "X"\nauthor = "Someone"\n',
    'code/x.f90': 'module x\nend module x\n',
  });
  const r9 = await run(t9, 'init');
  const c9 = await loadConfig({ cwd: t9 });
  eq([r9.code, c9.generate.sources, c9.generate.title], [0, [path.join(t9, 'code')], 'X'],
    "fpm.toml's [extra.ford]: its src_dir, left to it");
  ok(r9.stdout.includes("\nfpm.toml's [extra.ford]: 3 FORD settings, 1 of them ignored:\n  author: the site's own pages "
    + 'present the authors\n') && r9.stdout.includes("\n  sources: code (src_dir of fpm.toml's [extra.ford]), 1 file"),
  `its settings and those ignored: ${r9.stdout}`);

  // ---- --from-ford on json-fortran's ford.md: the ignored settings, the differences from FORD
  const json = path.join(here, 'fixtures/config/json-fortran');
  const t10 = tree({ docs: site }, {
    'ford.md': fs.readFileSync(path.join(json, 'ford.md'), 'utf8'),
    'fpm.toml': fs.readFileSync(path.join(json, 'fpm.toml'), 'utf8'),
    'src/json_module.F90': '#ifdef USE_UCS4\nmodule json_module\nend module json_module\n#endif\n',
    'src/json_kinds.f90': 'module json_kinds\n#ifdef REAL32\n  integer, parameter :: rk = 4\n#endif\nend module json_kinds\n',
    'media/logo.svg': '<svg xmlns="http://www.w3.org/2000/svg"/>\n',
  });
  const r10 = await run(t10, 'init', '--from-ford', 'ford.md');
  eq(r10.code, 0, `init --from-ford ford.md: exit 0: ${r10.stderr}`);
  const IGNORED = ['author', 'output_dir', 'favicon', 'project_download', 'github', 'website', 'twitter', 'sort',
    'coloured_edges', 'extra_filetypes', 'print_creation_date', 'creation_date', 'md_extensions'];
  const fordPart = r10.stdout.split('\nford.md: ')[1]?.split('\n\n')[0] ?? '';
  ok(fordPart.startsWith('27 FORD settings, 13 of them ignored:\n'), `json-fortran's 27 settings, 13 ignored: ${fordPart}`);
  eq([...fordPart.matchAll(/^ {2}(\w+): /gm)].map((m) => m[1]), IGNORED, 'the 13 settings ignored, each with its reason');
  // the lines as one, without the wrapping
  const fordFlat = fordPart.replace(/\n {4}/g, ' ');
  ok(fordFlat.includes("\nwhere the reference differs from FORD's:\n  preprocessor gfortran -E: the built-in cpp stands "
    + 'in for it, with __GFORTRAN__ defined\n')
    && fordFlat.endsWith("\n  fpp_extensions (F90, F95, F03, F08, F15, F, FOR, FORD's default): FORD preprocesses only "
      + "the files with these extensions, and reads the others' code as it is, every #if branch kept; fumadocs-fortran "
      + 'preprocesses every file with directives: here 1 file with directives has another extension, such as '
      + 'src/json_kinds.f90'),
  `the differences from FORD: the preprocessor and fpp_extensions, with the file that differs: ${fordPart}`);
  const c10 = await loadConfig({ cwd: t10 });
  eq([c10.files.ford, c10.generate.title, c10.generate.sources, c10.ignored.filter((x) => x.file === c10.files.ford)
    .map((x) => x.key), c10.generate.cpp.macros.__GFORTRAN__, c10.pages?.media, c10.pages?.dir],
  [path.join(t10, 'ford.md'), 'JSON-Fortran', [path.join(t10, 'src')], IGNORED, true, path.join(t10, 'media'), undefined],
  'the config names ford.md and loads with its settings, media_dir among them');
  ok(read(t10, CONFIG).startsWith("/** @type {import('fumadocs-fortran').Config} */\nexport default {\n  ford: 'ford.md',\n"
    + '  // the sources: src, from src_dir of ford.md: 2 files, 9 lines: all in free form\n'),
  'the config: ford first, the sources left to its src_dir');
  // a name FORD's settings define (gfortran -E: __GFORTRAN__) is set by them, not among the names to define
  const tg = tree({ docs: site }, {
    'doc.md': 'project: P\npreprocessor: gfortran -E\n\nIntro.\n',
    'src/g.F90': '#ifdef __GFORTRAN__\nmodule g\nend module g\n#endif\n#ifdef __GFORTRAN__\n#endif\n#if OTHER\n#endif\n',
  });
  const rg = await run(tg, 'init', '--from-ford', 'doc.md');
  const textG = read(tg, CONFIG) ?? '';
  ok(rg.code === 0 && rg.stdout.includes('\n  cpp: __GFORTRAN__ set by doc.md\n  other cpp names, in a comment: OTHER (1)\n')
    && textG.includes('  cpp: {\n    // __GFORTRAN__ (2): set by doc.md\n') && textG.includes('    //   OTHER: 1\n')
    && !/__GFORTRAN__: 2/.test(textG),
  `__GFORTRAN__, which the import defines, is set by doc.md, not a name to define: ${rg.stdout}\n${textG}`);
  // repo.rev: a rev the settings give is kept, and init writes none; else origin's default branch
  // (refs/remotes/origin/HEAD), never the branch checked out, which may be a feature branch a merge deletes; else
  // main, and a comment says rev may need setting: with a feature branch checked out and no origin/HEAD, with no
  // repository, and with no git at all
  const fordRepo = { 'doc.md': 'project: P\nproject_github: https://github.com/o/r\n\nIntro.\n',
    'src/p.f90': 'module p\nend module p\n' };
  const fpmRepo = (rev) => ({ 'fpm.toml': `name = "p"\n\n[extra.fumadocs-fortran]\nrepo = { url = `
    + `"https://github.com/o/r", rev = "${rev}" }\n`, 'src/p.f90': 'module p\nend module p\n' });
  const gitIn = (dir, ...args) => spawnSync('git', ['-C', dir, ...args], { encoding: 'utf8' }).status;
  const withOrigin = (branch, head) => (dir) => gitIn(dir, 'init', '-q', '-b', branch)
    + (head ? gitIn(dir, 'symbolic-ref', 'refs/remotes/origin/HEAD', `refs/remotes/origin/${head}`) : 0);
  const repoOf = async (setUp, files = fordRepo, { noPath = false } = {}) => {
    const dir = tree({ docs: site }, files);
    if (setUp) {
      fs.rmSync(path.join(dir, '.git'), { recursive: true });
      setUp(dir);
    }
    const args = files === fordRepo ? ['init', '--from-ford', 'doc.md'] : ['init'];
    const keep = process.env.PATH;
    if (noPath) process.env.PATH = path.join(out, 'init', 'no-such-folder');
    let r;
    try {
      r = await run(dir, ...args);
    } finally {
      process.env.PATH = keep;
    }
    const repoText = (read(dir, CONFIG) ?? '').split('\n').filter((l) => /^ {2}(\/\/ )?repo:|source links/.test(l));
    return [r.code, repoText, (await loadConfig({ cwd: dir })).generate.repo];
  };
  const mainComment = ["  // source links lead to the files on main (repo.rev); set rev when the repository's default branch is another:",
    "  // repo: { rev: 'master' },"];
  const mainRepo = { url: 'https://github.com/o/r', rev: 'main' };
  const cases = {
    origin: await repoOf(withOrigin('docs-setup', 'master')),
    feature: await repoOf(withOrigin('docs-setup')),
    noRepository: await repoOf(),
    noGit: await repoOf(withOrigin('docs-setup', 'master'), fordRepo, { noPath: true }),
    given: await repoOf(withOrigin('docs-setup', 'master'), fpmRepo('stable')),
    givenMain: await repoOf(withOrigin('docs-setup', 'master'), fpmRepo('main')),
  };
  eq(cases, {
    origin: [0, ["  // source links lead to the files on master, the default branch of git's remote origin",
      "  repo: { rev: 'master' },"], { url: 'https://github.com/o/r', rev: 'master' }],
    feature: [0, mainComment, mainRepo],
    noRepository: [0, mainComment, mainRepo],
    noGit: [0, mainComment, mainRepo],
    given: [0, ['  // source links lead to the files on stable, as fpm.toml [extra.fumadocs-fortran] sets repo.rev'],
      { url: 'https://github.com/o/r', rev: 'stable' }],
    givenMain: [0, ['  // source links lead to the files on main, as fpm.toml [extra.fumadocs-fortran] sets repo.rev'],
      mainRepo],
  }, "with the repository's address, init keeps a repo.rev the settings give, else sets it from origin's default "
    + 'branch, never from the branch checked out; without origin/HEAD, a repository or git, main stays, and a comment '
    + 'says rev may need setting');
  // media_dir and no page_dir: no pages entry, as the media go into the reference's folder, as FORD's do
  ok(!read(t10, CONFIG).includes('pages:')
    && read(t10, CONFIG).includes("\n  // FORD's media_dir (media): copied into the reference's folder, "
      + 'docs/content/docs/api/media\n};\n')
    && r10.stdout.includes("\n  media: media (FORD's media_dir), copied into docs/content/docs/api/media\n")
    && !/\n {2}pages: /.test(r10.stdout),
  `media_dir alone: no pages entry; the config and init's summary say where the media go: ${r10.stdout}`);
  // page_dir and media_dir: the pages go into the site's content folder, the media into the reference's
  const t10b = tree({ docs: site }, {
    'doc.md': 'project: P\npage_dir: pages\nmedia_dir: pages/media\n\nIntro.\n',
    'pages/index.md': 'title: Guide\n\nThe guide.\n',
    'pages/media/logo.svg': '<svg xmlns="http://www.w3.org/2000/svg"/>\n',
    'src/p.f90': 'module p\nend module p\n',
  });
  const r10b = await run(t10b, 'init', '--from-ford', 'doc.md');
  const c10b = await loadConfig({ cwd: t10b });
  eq([r10b.code, c10b.pages?.dir, c10b.pages?.out, c10b.pages?.media], [0, path.join(t10b, 'pages'),
    path.join(t10b, 'docs/content/docs/guide'), path.join(t10b, 'pages/media')],
  `page_dir: its pages go into the site's content folder: ${r10b.stderr}`);
  ok(read(t10b, CONFIG).includes("\n  // FORD's page_dir: the pages and the files they use go into the site's content folder\n"
    + "  pages: {\n    out: 'docs/content/docs/guide',\n    baseUrl: '/docs/guide',\n  },\n"
    + "  // FORD's media_dir (pages/media): copied into the reference's folder, docs/content/docs/api/media\n")
    && r10b.stdout.includes("\n  pages: docs/content/docs/guide at /docs/guide (FORD's page_dir)\n"
      + "  media: pages/media (FORD's media_dir), copied into docs/content/docs/api/media\n"),
  `page_dir and media_dir: a pages entry for the pages, a line for the media: ${r10b.stdout}`);
  // a media_dir that names no folder: nothing to copy, and no line in the config
  const t10c = tree({ docs: site }, {
    'doc.md': 'project: P\nmedia_dir: ./media\n\nIntro.\n',
    'src/p.f90': 'module p\nend module p\n',
  });
  const r10c = await run(t10c, 'init', '--from-ford', 'doc.md');
  ok(r10c.code === 0 && r10c.stdout.includes("\n  media: media (FORD's media_dir), no such folder: nothing to copy\n")
    && !r10c.stdout.includes('copied into') && !(read(t10c, CONFIG) ?? '').includes('media'),
  `media_dir names no folder: init says there is nothing to copy, and the config has no media line: ${r10c.stdout}`);
  // preprocess: false keeps every branch, and defines no guard
  const t11 = tree({ docs: site }, {
    'doc.md': 'project: P\npreprocess: false\n\nIntro.\n',
    'src/p.F90': '#ifdef USE_MPI\nmodule p\nend module p\n#endif\n',
  });
  const r11 = await run(t11, 'init', '--from-ford', 'doc.md');
  const c11 = await loadConfig({ cwd: t11 });
  ok(r11.code === 0 && c11.generate.cpp.keepAllBranches === true && !c11.generate.cpp.macros.USE_MPI
    && r11.stdout.includes('\n  preprocess: false: FORD runs no preprocessor and reads every #if branch;')
    && read(t11, CONFIG).includes('    //   USE_MPI: 1\n'),
  `preprocess: false: every branch kept, the guard only in the comment: ${r11.stdout}`);

  // ---- an output folder of the site's own; Large references over 200,000 lines
  const t12 = tree({ docs: site }, {
    'docs/content/docs/api/index.mdx': '---\ntitle: Our own API\n---\n',
    'src/big.f90': `module big\n${'! a comment line\n'.repeat(LARGE_LINES)}end module big\n`,
  });
  const r12 = await run(t12, 'init');
  const c12 = await loadConfig({ cwd: t12 });
  eq([r12.code, c12.generate.out, c12.generate.baseUrl], [0, path.join(t12, 'docs/content/docs/fortran'), '/docs/fortran'],
    "an api folder of the site's own: the next free name");
  ok(r12.stdout.includes('\nlarge reference: 200,002 lines of sources, over 200,000; Large references')
    && r12.stdout.includes("\n  output.source 'link' and output.graphs 'units', commented out in")
    && read(t12, CONFIG).includes("    // source: 'link',\n    // graphs: 'units',\n"),
  `over 200,000 lines: Large references' settings, printed and commented out in the config: ${r12.stdout}`);

  // ---- the detection on its own: readProject and findSite, makePlan and configText
  const project = await readProject({ cwd: t1, root: t1 });
  eq([project.origin.from, project.sources.map((s) => [s.path, s.form, s.lines, s.cpp]), project.ompLines,
    [...project.names]],
  ['src', [['src/modern_doxygen.f90', 'free', 61, false], ['src/modern_ford.F90', 'free', 315, true],
    ['src/tridiag.f', 'fixed', 164, false]], 0, [['_OPENMP', 1], ['USE_MPI', 5]]],
  'readProject on examples/modern: the files, forms, lines and cpp names');
  const found = findSite({ cwd: t1, root: t1 });
  eq([found.dir, found.site.api, found.site.mdxFile, found.site.loaderFile, found.site.contentDir, found.site.docsRoute,
    found.site.files], [path.join(t1, 'docs'), 'macro', 'lib/source.ts', 'lib/source.ts', 'content/docs', '/docs',
    { components: 'components/mdx.tsx', css: 'app/global.css', layout: 'app/layout.tsx' }],
  "findSite: the top folder's docs, its macro API, content folder, the docs route from lib/shared.ts, its files");
  const plan = makePlan({ project, site: found.site, root: t1 });
  eq(configText(plan), text1, 'configText(makePlan(…)) is what init writes');

  // ---- a docs collection that Sätteri compiles, which runs none of withFortran's plugins: a warning, for this
  // collection alone, also once the site has the edits
  const satteri = (docs, blog) => `const blog = defineCollections({ type: 'doc', dir: 'content/blog', ${blog} });\n`
    + `const docs = defineDocs({ dir: 'content/docs', docs: { ${docs} } });\n`;
  const edited = 'schema: fortranPageSchema(pageSchema), mdxOptions: applyMdxPreset(withFortran()), ';
  const compiled = [['', "compiler: 'satteri'"], ["compiler: 'mdx'", ''], ["compiler: 'satteri'", ''],
    [`${edited}compiler: 'satteri' as const`, '']];
  const warned = [];
  for (const [docs, blog] of compiled) {
    const ts = tree({ src: modern }, { 'docs/package.json': '{ "dependencies": { "fumadocs-mdx": "16.1.7" } }',
      'docs/lib/source.ts': `import {} from 'fumadocs-mdx/macro';\n${satteri(docs, blog)}`
        + "export const source = loader(docs.toFumadocsSource(), { baseUrl: '/docs' });\n" });
    // and in a module of its own, which lib/source.ts imports it from
    const own = tree({ src: modern }, { 'docs/package.json': '{ "dependencies": { "fumadocs-mdx": "16.1.7" } }',
      'docs/lib/collections.ts': `import {} from 'fumadocs-mdx/macro';\n${satteri(docs, blog)}export { docs, blog };\n`,
      'docs/lib/source.ts': "import { docs } from './collections';\n"
        + "export const source = loader(docs.toFumadocsSource(), { baseUrl: '/docs' });\n" });
    const lines = [];
    for (const dir of [ts, own]) {
      lines.push(...(await run(dir, 'init')).stderr.split('\n').filter((l) => l.includes('Sätteri')));
    }
    warned.push(lines);
  }
  const satteriIn = (file) => `fumadocs-fortran: warning: Sätteri compiles the docs collection in ${file}, and runs no `
    + "remark or rehype plugin, so withFortran does nothing there: leave out compiler: 'satteri'";
  eq(warned, [[], [], ...Array(2).fill(['docs/lib/source.ts', 'docs/lib/collections.ts'].map(satteriIn))],
    'a docs collection that Sätteri compiles: a warning');

  // ---- a site that computes its folder and its route: the template's, and a warning for each
  const tu = tree({ src: modern, docs: site }, {
    'docs/source.config.ts': "export const docs = defineDocs({ dir: 'content/' + version });\n",
    'docs/lib/source.ts': 'export const source = loader({ baseUrl: `/${version}` });\n' });
  const ru = await run(tu, 'init');
  eq([ru.code, ...ru.stderr.trimEnd().split('\n')], [0,
    "fumadocs-fortran: warning: init cannot tell the docs' folder from docs/source.config.ts: check output.dir",
    "fumadocs-fortran: warning: init cannot tell the docs' route from docs/lib/source.ts: check output.baseUrl"],
  'a folder and a route that init cannot tell: a warning for each');
  ok(ru.stdout.includes('\n  output: docs/content/docs/api at /docs/api\n'), `with the template's: ${ru.stdout}`);
  const tn = tree({ src: modern }, { 'docs/package.json': '{ "dependencies": { "fumadocs-mdx": "16.0.0" } }' });
  eq((await run(tn, 'init')).stderr.trimEnd().split('\n'), ['docs depends on no fumadocs-core',
    "docs has no source.config.ts and no lib/source.ts: the edits name the template's files"]
    .map((s) => `fumadocs-fortran: warning: ${s}`), 'a site with neither file: no warning for its folder and route');
  // a loader that reads a collection of a package: the lines for where the site has that, and a warning for its folder
  const t18 = tree({ src: modern, docs: site }, { 'docs/lib/source.ts': "import { docs } from '@acme/content';\n"
    + "export const source = loader(docs.toFumadocsSource(), {\n  baseUrl: '/docs',\n});\n" });
  const r18 = await run(t18, 'init');
  eq([r18.code, r18.stderr], [0, "fumadocs-fortran: warning: init cannot tell the docs' folder from docs/lib/source.ts: "
    + 'check output.dir\n'], 'a collection that init does not find: a warning for its folder');
  ok(r18.stdout.includes(`

the docs collection, in a file that init does not find: its page schema and MDX options (the lines of Fumadocs' template)
  + import { applyMdxPreset } from 'fumadocs-mdx/config';
  + import { fortranPageSchema, withFortran } from 'fumadocs-fortran/mdx';
  + import remarkMath from 'remark-math';
  + import rehypeKatex from 'rehype-katex';
  @@ defineDocs({ docs: { … } })
  +     schema: fortranPageSchema(pageSchema),
  +     mdxOptions: applyMdxPreset(withFortran({ math: { remarkMath, rehypeKatex }, graphs: true })),

docs/lib/source.ts: the loader's plugin
  + import { fortranPlugin } from 'fumadocs-fortran/source';
`), `and no name of a file that the site does not have: ${r18.stdout}`);

  // ---- a site with fumadocs-feynman, whose plugin draws the feynman blocks: the config keeps their language
  const tf = tree({ src: modern, docs: site });
  const pkgF = JSON.parse(read(tf, 'docs/package.json'));
  pkgF.dependencies['fumadocs-feynman'] = '0.1.0';
  fs.writeFileSync(path.join(tf, 'docs/package.json'), JSON.stringify(pkgF));
  const sourceF = path.join(tf, 'docs/lib/source.ts');
  // without its plugin in the docs collection, whatever another collection has, init says what the site needs
  for (const more of ['', '\nconst posts = defineCollections({ mdxOptions: { remarkPlugins: [remarkFeynman] } });\n']) {
    const text = read(tf, 'docs/lib/source.ts');
    fs.writeFileSync(sourceF, text + more);
    const { stdout } = await run(tf, 'init');
    ok(stdout.includes("\n  diagrams: fumadocs-feynman, so the config keeps the doc comments' feynman blocks; give "
      + 'withFortran its remarkFeynman\n    in remarkPlugins, and add its Feynman to the components, or a page with one '
      + 'stops the build\n'),
    `a docs collection without its plugin: ${stdout}`);
    fs.writeFileSync(sourceF, text);
    fs.rmSync(path.join(tf, CONFIG));
  }
  fs.writeFileSync(sourceF, read(tf, 'docs/lib/source.ts').replace("import { defineDocs }",
    "import { remarkFeynman } from 'fumadocs-feynman/remark';\nimport { applyMdxPreset } from 'fumadocs-mdx/config';\n$&")
    .replace('    schema: pageSchema,\n', '    mdxOptions: applyMdxPreset({\n'
      + '      remarkPlugins: (defaults) => [remarkFeynman, ...defaults],\n    }),\n$&'));
  const rf = await run(tf, 'init');
  eq([rf.code, rf.stderr, (await loadConfig({ cwd: tf })).generate.languages], [0, '', ['feynman']],
    "fumadocs-feynman among the site's packages: output.languages keeps the feynman blocks");
  ok(read(tf, CONFIG).includes("\n    // the site has fumadocs-feynman, which draws the doc comments' ```feynman blocks\n"
    + "    languages: ['feynman'],\n") && !text1.includes('languages'), 'with its reason, and only on such a site');
  ok(rf.stdout.includes('\n  output: docs/content/docs/api at /docs/api, feynman blocks kept\n')
    && rf.stdout.includes("\n  diagrams: fumadocs-feynman, so the config keeps the doc comments' feynman blocks\n")
    && !/feynman/.test(r1.stdout), `and init says so: ${rf.stdout}`);
  // the options that its own init gave the docs collection's applyMdxPreset go to withFortran, in place of their lines
  ok(rf.stdout.includes([
    "  + import { fortranPageSchema, withFortran } from 'fumadocs-fortran/mdx';",
    "  + import { fortranPlugin } from 'fumadocs-fortran/source';",
    "  + import remarkMath from 'remark-math';",
    "  + import rehypeKatex from 'rehype-katex';",
    '  @@ defineDocs({ docs: { … } })',
    '  -     mdxOptions: applyMdxPreset({',
    '  -       remarkPlugins: (defaults) => [remarkFeynman, ...defaults],',
    '  -     }),',
    '  +     mdxOptions: applyMdxPreset(withFortran({',
    '  +       math: { remarkMath, rehypeKatex },',
    '  +       graphs: true,',
    '  +       remarkPlugins: (defaults) => [remarkFeynman, ...defaults],',
    '  +     })),',
    '  -     schema: pageSchema,',
    '  +     schema: fortranPageSchema(pageSchema),',
    '  @@ loader({ … })',
    ''].join('\n')), `the options the collection has go to withFortran, with its own: ${rf.stdout}`);
  for (const e of siteEdits(readSite(path.join(tf, 'docs')), { math: true, graphs: true })) {
    applyEdit(path.join(tf, 'docs', e.file), e.lines);
  }
  ok(read(tf, 'docs/lib/source.ts').includes(`
  docs: {
    mdxOptions: applyMdxPreset(withFortran({
      math: { remarkMath, rehypeKatex },
      graphs: true,
      remarkPlugins: (defaults) => [remarkFeynman, ...defaults],
    })),
    schema: fortranPageSchema(pageSchema),
`), `applied, the collection has one mdxOptions: ${read(tf, 'docs/lib/source.ts')}`);
  eq(siteEdits(readSite(path.join(tf, 'docs')), { math: true, graphs: true }).filter((e) => !e.done)
    .map((e) => e.file), [], 'and the site has every edit');

  // ---- edits read against other forms of the site's files: a schema of its own, plugins over several lines
  const t13 = tree({}, {
    'a/package.json': '{ "devDependencies": { "fumadocs-mdx": "15.6.3" } }\n',
    'a/source.config.ts': 'export const docs = defineDocs({\n  docs: {\n    schema: pageSchema.extend({ x: z.string() }),\n'
      + '  },\n  meta: { schema: metaSchema },\n});\n',
    'a/lib/source.ts': 'export const source = loader({\n  source: docs.toFumadocsSource(),\n  plugins: [\n    a(),\n'
      + '  ],\n});\n',
    'b/package.json': '{ "dependencies": { "fumadocs-mdx": "15.6.3" } }\n',
    'b/source.config.ts': 'export const docs = defineDocs({\n  docs: {\n    schema: pageSchema.extend({\n'
      + '      x: z.string(),\n    }),\n  },\n});\n',
  });
  const siteA = readSite(path.join(t13, 'a'));
  const editsA = siteEdits(siteA, { math: false, graphs: false });
  eq([siteA.contentDir, siteA.docsRoute, siteA.api, siteA.packages['fumadocs-core']], ['content/docs', '/docs', 'config',
    undefined], 'a site that names no content folder or route: the defaults');
  ok(editsA[0].lines.some((l) => l.op === '-' && l.text === '    schema: pageSchema.extend({ x: z.string() }),')
    && editsA[0].lines.some((l) => l.text === '    schema: fortranPageSchema(pageSchema.extend({ x: z.string() })),'),
  'a schema of its own, on one line: wrapped in fortranPageSchema');
  eq(editsA[1].lines.map((l) => `${l.op} ${l.text}`), ["+ import { fortranPlugin } from 'fumadocs-fortran/source';",
    '@ loader({ … })', "note add fortranPlugin() to the loader's plugins"], 'plugins over several lines: a note, not a '
    + 'second plugins key');
  ok(editsA[2].missing && editsA[2].file === 'components/mdx.tsx' && editsA[2].lines.some((l) => l.text.includes(
    '...fortranComponents,')), "a file the site lacks: the template's name and lines");
  ok(siteEdits(readSite(path.join(t13, 'b')), { math: false, graphs: false })[0].lines.some((l) => l.op === 'note'
    && l.text === "wrap the docs collection's schema in fortranPageSchema(…)"), 'a schema over several lines: a note');

  const bare = { math: false, graphs: false };
  const showing = { math: true, graphs: true };
  /** A site of a few files, as readSite reads it. */
  const siteOf = (files) => readSite(tree({}, { 'package.json': '{ "devDependencies": { "fumadocs-mdx": "15.6.3" } }\n', ...files }));
  /** The edits of the docs collection of a source.config.ts, as `op text`: the imports, the place, and those there. */
  function editsOf(text, options = bare) {
    const lines = siteEdits(siteOf({ 'source.config.ts': text }), options)[0].lines.map((l) => `${l.op} ${l.text.trim()}`);
    const at = lines.findIndex((l) => l.startsWith('@ '));
    return { imports: lines.slice(0, at), place: lines[at], own: lines.slice(at + 1) };
  }
  const collectionEdits = (text, options) => editsOf(text, options).own;
  const blog = "export const blog = defineCollections({\n  type: 'doc',\n  schema: blogSchema,\n});\n";
  eq(['  docs: {\n    schema: pageSchema,\n  },\n', '  docs: {\n    async: true,\n  },\n', '',
    '  docs: { schema: pageSchema },\n'].map((docs) =>
    collectionEdits(`${blog}export const docs = defineDocs({\n  dir: 'content/docs',\n${docs}});\n`).slice(0, -1)), [
    ['- schema: pageSchema,', '+ schema: fortranPageSchema(pageSchema),'], ['+ schema: fortranPageSchema(pageSchema),'],
    ['+ schema: fortranPageSchema(pageSchema),'], ["note wrap the docs collection's schema in fortranPageSchema(…)"],
  ], "the docs collection's schema, on a line of its own, missing or in one line with others: not the blog's before it");
  const wrap = "note wrap the docs collection's schema in fortranPageSchema(…)";
  const cannot = (whose, key, how, other) => `note init cannot tell ${whose} ${key} from this file: ${how}; if it sets none, ${other}`;
  const wrapAny = cannot("the docs collection's", 'schema', 'wrap it in fortranPageSchema(…)', 'add schema: fortranPageSchema(pageSchema)');
  const as = 'give withFortran the options it sets, as in';
  const giveAny = (other = 'add mdxOptions: applyMdxPreset(withFortran())') => cannot("the docs collection's", 'mdxOptions',
    `${as} applyMdxPreset(withFortran({ …those options }))`, other);
  eq(['schema: pageSchema, async: true,', 'schema: schema, // its own', 'schema: strict ? a : b', 'schema,',
    'schema: pageSchema\n      .extend({ x: z.string() })\n      .strict(),', 'schema: strict\n      ? a\n      : b,'].map((own) =>
    collectionEdits(`export const docs = defineDocs({\n  docs: {\n    ${own}\n  },\n});\n`).slice(0, -1)), [
    ['- schema: pageSchema, async: true,', '+ schema: fortranPageSchema(pageSchema), async: true,'],
    ['- schema: schema, // its own', '+ schema: fortranPageSchema(schema), // its own'],
    ['- schema: strict ? a : b', '+ schema: fortranPageSchema(strict ? a : b),'], [wrap], [wrap], [wrap],
  ], 'the value alone is wrapped, whatever follows it on its line; one that goes on below, or a shorthand, gets a note');
  // a mdxOptions to add goes before a schema on whose line another option goes on, or ends the object without a comma
  eq(['async: true,', 'async: true', 'postprocess: {\n      x: true,\n    },'].map((more) =>
    collectionEdits(`defineDocs({\n  docs: {\n    schema: pageSchema, ${more}\n  },\n});\n`).map((l) => l.split(',')[0])),
  [[0, 1, 2], [2, 0, 1], [2, 0, 1]].map((order) => order.map((i) =>
    ['- schema: pageSchema', '+ schema: fortranPageSchema(pageSchema)', '+ mdxOptions: applyMdxPreset(withFortran())'][i])),
  'the line of a mdxOptions to add, beside a schema with others on its line');
  eq(collectionEdits('defineDocs({\n  docs: {\n    mdxOptions: applyMdxPreset(),\n  },\n});\n'),
    ['+ schema: fortranPageSchema(pageSchema),', '- mdxOptions: applyMdxPreset(),',
      '+ mdxOptions: applyMdxPreset(withFortran()),'], 'a collection with MDX options and no schema');
  eq(siteEdits(siteOf({ 'source.config.ts': 'defineDocs({\n\tdocs: {\n\t\tasync: true,\n\t},\n});\n' }), bare)[0].lines.slice(-2)
    .map((l) => l.text), ['\t\tschema: fortranPageSchema(pageSchema),', '\t\tmdxOptions: applyMdxPreset(withFortran()),'],
  'the added lines stand as deep as the option there');
  // the commas of type arguments, of comments and of strings end no value; a comparison opens no type arguments
  for (const value of ["z.custom<Omit<PageData, 'full'>>()", 'page as z.ZodType<Record<string, unknown>>', 'schemaOf`docs`',
    '<T, U>(ctx: T): U => page', "page.extend({ x: z.string().default('(,') })", 'a < b ? c : d', "page satisfies 'x' | 'y'"]) {
    eq(collectionEdits(`export const docs = defineDocs({\n  docs: {\n    schema: ${value}, async: true, // a, b\n  },\n});\n`)
      .slice(0, 2), [`- schema: ${value}, async: true, // a, b`, `+ schema: fortranPageSchema(${value}), async: true, // a, b`],
    `the schema ${value}`);
  }
  // a template string in another is read; brackets that do not pair for init, as in a regular expression after a comment,
  // are a note for what the collection can set
  eq(["(t) => `${t ? `{ ${t}` : ''}`", '/* a brace */ /[{]/'].map((of) => collectionEdits(
    `export const docs = defineDocs({\n  docs: {\n    mdxOptions: { of: ${of} },\n  },\n  meta: {\n    schema: metaSchema,\n  },\n});\n`)
    .filter((l) => l.includes('schema'))), [['+ schema: fortranPageSchema(pageSchema),'], [wrapAny]], "never the meta files' schema");
  // what the added lines name is imported, and a name in a comment is no name of the file
  eq(["import { defineDocs } from 'fumadocs-mdx/config';\nexport const docs = defineDocs({\n  dir: 'content/docs',\n});\n",
    "import { defineDocs } from 'fumadocs-mdx/config';\nimport { pageSchema } from 'fumadocs-core/source/schema';\n"
      + 'export const docs = defineDocs({\n  docs: {\n    // schema: fortranPageSchema(pageSchema),\n    schema: pageSchema,\n'
      + '    /* mdxOptions: applyMdxPreset(withFortran()), */\n  },\n});\n'].map((text) => {
    const { imports, own } = editsOf(text);
    return [...imports, ...own];
  }), [
    ["+ import { applyMdxPreset } from 'fumadocs-mdx/config';", "+ import { pageSchema } from 'fumadocs-core/source/schema';",
      "+ import { fortranPageSchema, withFortran } from 'fumadocs-fortran/mdx';",
      '+ schema: fortranPageSchema(pageSchema),', '+ mdxOptions: applyMdxPreset(withFortran()),'],
    ["+ import { applyMdxPreset } from 'fumadocs-mdx/config';",
      "+ import { fortranPageSchema, withFortran } from 'fumadocs-fortran/mdx';",
      '- schema: pageSchema,', '+ schema: fortranPageSchema(pageSchema),', '+ mdxOptions: applyMdxPreset(withFortran()),'],
  ], 'the imports of the lines it adds, pageSchema among them, and the edits that the site has only in comments');
  // nor is one that is only a key, a member, a type or what another name stands for; one that is declared is
  const allOf = ['applyMdxPreset', 'pageSchema', 'fortranPageSchema', 'remarkMath', 'rehypeKatex'];
  for (const [before, names] of [['// pageSchema, remarkMath, rehypeKatex', allOf],
    ['const blog = { math: { remarkMath: a, rehypeKatex: b }, of: c.pageSchema };', allOf],
    ["import type { remarkMath, pageSchema } from './types';\nimport { type rehypeKatex, a } from './types';", allOf],
    ["import { remarkMath as math } from './a';\nimport { rehypeKatex as katex, pageSchema as page } from './b';", allOf],
    ["import remarkMath, { type A } from 'remark-math';\nconst rehypeKatex: Plugin = a;\nimport { b as pageSchema } from './b';",
      ['applyMdxPreset', 'fortranPageSchema']]]) {
    eq(editsOf(`${before}\nexport const docs = defineDocs({});\n`, { math: true, graphs: false }).imports
      .map((l) => /import \{? ?(\w+)/.exec(l)[1]), names, `the names that a file has: ${before}`);
  }

  /** The edits of a docs collection's mdxOptions, given its lines and those after the collection, as `op text`. */
  const optionEdits = (own, options = showing, after = '') =>
    collectionEdits('export const docs = defineDocs({\n  docs: {\n    schema: pageSchema,\n'
      + `${own.map((l) => `    ${l}\n`).join('')}  },\n});\n${after}`, options).slice(2);
  const both = 'math: { remarkMath, rehypeKatex }, graphs: true';
  eq(['applyMdxPreset()', 'applyMdxPreset({})', 'applyMdxPreset({ remarkPlugins: [a] })',
    'applyMdxPreset({rehypePlugins:[b]})'].map((v) => optionEdits([`mdxOptions: ${v},`])), [
    ['- mdxOptions: applyMdxPreset(),', `+ mdxOptions: applyMdxPreset(withFortran({ ${both} })),`],
    ['- mdxOptions: applyMdxPreset({}),', `+ mdxOptions: applyMdxPreset(withFortran({ ${both} })),`],
    ['- mdxOptions: applyMdxPreset({ remarkPlugins: [a] }),',
      `+ mdxOptions: applyMdxPreset(withFortran({ ${both}, remarkPlugins: [a] })),`],
    ['- mdxOptions: applyMdxPreset({rehypePlugins:[b]}),',
      `+ mdxOptions: applyMdxPreset(withFortran({ ${both}, rehypePlugins:[b]})),`],
  ], 'an applyMdxPreset on one line: replaced, with the options it has after those of maths and graphs');
  eq(['applyMdxPreset()', 'applyMdxPreset({ remarkPlugins: [a] })'].map((v) =>
    optionEdits([`mdxOptions: ${v},`], bare)[1]), ['+ mdxOptions: applyMdxPreset(withFortran()),',
    '+ mdxOptions: applyMdxPreset(withFortran({ remarkPlugins: [a] })),'], 'without maths and graphs: its options alone');
  const brackets = ["mdxOptions: applyMdxPreset({ // the site's )",
    "  remarkPlugins: [[a, { open: '({', close: /[)}'\"]/g }]], /* } */",
    '  rehypePlugins: (v) => [...v, [b, `) ${v.length}}`]],', '}), // }'];
  eq(optionEdits(brackets, bare), [...brackets.map((l) => `- ${l.trim()}`),
    ...brackets.map((l) => `+ ${l.trim().replace('applyMdxPreset(', '$&withFortran(').replace('})', '$&)')}`)],
  'brackets in comments, strings, templates and regular expressions close nothing');
  eq(['mdxOptions: applyMdxPreset(shared),', 'mdxOptions: shared,', 'mdxOptions: { remarkPlugins: [a] },',
    'mdxOptions: applyMdxPreset({ remarkPlugins: [a] } as Options),', 'async mdxOptions() { return applyMdxPreset()(); },',
    'mdxOptions'].map((line) => optionEdits([line], bare)), Array(6).fill(['note the docs collection sets mdxOptions '
      + 'already: give withFortran the options it sets, as in applyMdxPreset(withFortran({ …those options })), which adds '
      + 'its own to them']), 'options in any other form: a note alone, as a second mdxOptions would replace them');
  const preset = '  mdxOptions: applyMdxPreset({ remarkPlugins: [a] }),\n';
  eq(optionEdits([], bare, `export const blog = defineCollections({\n${preset}});\n`), ['+ mdxOptions: applyMdxPreset(withFortran()),'],
    "another collection's options are not the docs'");
  // what stands around the options, and what they have already
  eq(['applyMdxPreset({ remarkPlugins: [a, { math: 1 }], }), // ours, {', 'applyMdxPreset({ graphs: false }),',
    'applyMdxPreset({ ...theirs })', 'applyMdxPreset(), async: true,'].map((own) => optionEdits([`mdxOptions: ${own}`])[1]), [
    `+ mdxOptions: applyMdxPreset(withFortran({ ${both}, remarkPlugins: [a, { math: 1 }], })), // ours, {`,
    '+ mdxOptions: applyMdxPreset(withFortran({ math: { remarkMath, rehypeKatex }, graphs: false })),',
    `+ mdxOptions: applyMdxPreset(withFortran({ ${both}, ...theirs }))`,
    `+ mdxOptions: applyMdxPreset(withFortran({ ${both} })), async: true,`,
  ], 'a comma or a comment at the end, a spread, another option on the line; an option that is there is not added again');
  const noted = (who) => `note ${who} sets mdxOptions already`;
  eq(optionEdits(['async: true, mdxOptions: applyMdxPreset(),'], bare).map((l) => l.split(': give')[0]),
    [noted('the docs collection')], 'options after another on their line: a note alone');
  eq(collectionEdits('defineDocs({\n  docs: {\n    mdxOptions: applyMdxPreset({\n      remarkPlugins: [[a, {\n        schema: b,\n'
    + '      }]],\n    }),\n    schema: pageSchema,\n  },\n});\n').slice(-2),
  ['- schema: pageSchema,', '+ schema: fortranPageSchema(pageSchema),'], "the schema of a plugin's options is not the collection's");

  // defineConfig's options, which are those of a collection without its own, and get Fumadocs' preset there
  const config = (value) => `export default defineConfig({\n  mdxOptions: ${value},\n});\n`;
  const shared = config('{\n    remarkPlugins: [a],\n  }');
  const given = ['@ defineConfig({ … })', '- mdxOptions: {', '- remarkPlugins: [a],', '- },', '+ mdxOptions: withFortran({',
    '+ math: { remarkMath, rehypeKatex },', '+ graphs: true,', '+ remarkPlugins: [a],', '+ }),'];
  eq([optionEdits([], undefined, shared), optionEdits([], bare, config('{ remarkPlugins: [a] }')).slice(1),
    optionEdits(['mdxOptions: applyMdxPreset(),'], bare, shared)], [given,
    ['- mdxOptions: { remarkPlugins: [a] },', '+ mdxOptions: withFortran({ remarkPlugins: [a] }),'],
    ['- mdxOptions: applyMdxPreset(),', '+ mdxOptions: applyMdxPreset(withFortran()),']],
  "defineConfig's options, over lines or on one: withFortran there; not where the docs collection has its own");
  eq(['applyMdxPreset({ remarkPlugins: [a] })', 'async () => ({ remarkPlugins: [a] })', 'theirs'].map(config).concat(
    'const theirs = { mdxOptions: {} };\nexport default defineConfig(theirs);\n').map((after) => optionEdits([], bare, after)),
  Array(4).fill(['@ defineConfig({ … })', `${noted('defineConfig')}: give withFortran the options it sets, as in withFortran({ `
    + '…those options }), which adds its own to them']), "defineConfig's in any other form: a note alone");

  // where the file does not tell an option, a note for both cases: a line that adds it could take the place of one that
  // the file does not show, or lose its own place to that
  const add = ['+ schema: fortranPageSchema(pageSchema),', '+ mdxOptions: applyMdxPreset(withFortran()),'];
  const inDocs = (docs, before = '') => `${before}export const docs = defineDocs({\n  docs: ${docs},\n});\n`;
  for (const [text, ...lines] of [
    [inDocs('{\n    ...shared,\n    schema: pageSchema,\n  }'), '- schema: pageSchema,', `+ schema: fortranPageSchema(pageSchema),`, giveAny()],
    [inDocs('{\n    mdxOptions: applyMdxPreset(),\n    ...shared,\n  }'), wrapAny, giveAny()],
    [inDocs("{\n    'schema': pageSchema,\n    ['mdxOptions']: applyMdxPreset(),\n  }"), wrapAny, giveAny()],
    ...['shared', 'shared()', 'all.docs', 'merge({ async: true }, shared)', '{ ...(dev && { schema }) }']
      .map((docs) => [inDocs(docs), wrapAny, giveAny()]),
    ...['shared', '{ ...shared }', "{ dir: 'content/docs', docs: { async: true }, ...shared }"]
      .map((own) => [`export const docs = defineDocs(${own});\n`, wrapAny, giveAny()]),
    ...['{ ...shared }', '{ mdxOptions }'].map((given) => [`${inDocs('shared')}export default defineConfig(${given});\n`, wrapAny,
      giveAny("give it defineConfig's")]), ['', ...add],
    ...['defineConfig({ ...shared })', 'dev ? defineConfig({}) : defineConfig(shared)'].map((own) =>
      [`${inDocs('{ async: true }')}export default ${own};\n`, add[0], '@ defineConfig({ … })',
        cannot("defineConfig's", 'mdxOptions', `${as} withFortran({ …those options })`, 'add mdxOptions: withFortran()')]),
    // but one that its constants and functions show is read there, and one that they do not set is added
    [inDocs('{\n    ...own,\n    ...more(),\n  }', "const own = { async: true };\nconst more = () => ({ files: ['*'] });\n"), ...add],
    [inDocs('own', 'const own = {\n  mdxOptions: applyMdxPreset({ remarkPlugins: [a] }),\n  schema: mySchema,\n};\n'),
      '- mdxOptions: applyMdxPreset({ remarkPlugins: [a] }),', '+ mdxOptions: applyMdxPreset(withFortran({ remarkPlugins: [a] })),',
      '- schema: mySchema,', '+ schema: fortranPageSchema(mySchema),'],
    [`const own = {\n  mdxOptions: { remarkPlugins: [a] },\n};\n${inDocs('{ async: true }')}export default defineConfig(own);\n`,
      add[0], '@ defineConfig({ … })', '- mdxOptions: { remarkPlugins: [a] },', '+ mdxOptions: withFortran({ remarkPlugins: [a] }),'],
    // the type arguments of a call are no part of it
    [`${inDocs('{\n    mdxOptions: applyMdxPreset<Options>({ remarkPlugins: [a] }),\n  }').replace('defineDocs', '$&<Config>')}`,
      add[0], '- mdxOptions: applyMdxPreset<Options>({ remarkPlugins: [a] }),',
      '+ mdxOptions: applyMdxPreset<Options>(withFortran({ remarkPlugins: [a] })),'],
    [`${inDocs('{ async: true }')}${config('{ remarkPlugins: [a] }').replace('defineConfig', '$&<Config>')}`, add[0],
      '@ defineConfig({ … })', '- mdxOptions: { remarkPlugins: [a] },', '+ mdxOptions: withFortran({ remarkPlugins: [a] }),'],
  ]) eq(collectionEdits(text), lines, `the docs collection's options: ${text}`);
  eq([inDocs('{ ...shared }'), inDocs('{\n    ...shared,\n    schema: a,\n    mdxOptions: b,\n  }')].map((text) => editsOf(text).imports
    .map((l) => /import \{ ?(.*?) ?\}/.exec(l)[1])), [['applyMdxPreset', 'pageSchema', 'fortranPageSchema, withFortran'],
    ['applyMdxPreset', 'fortranPageSchema, withFortran']], 'the imports of what a note can have added too');
  eq(siteEdits(siteOf({ 'source.config.ts': inDocs('{\n    ...own,\n  }', 'const own = {\n  async: true,\n};\n') }), bare)[0].lines
    .slice(-2).map((l) => /^ */.exec(l.text)[0].length), [4, 4], 'a line to add stands as deep as the spread there');
  // the site has an edit where the docs have it, or in a file without collections; not where a blog's collection has it,
  // also where the file does not tell the docs' options, and not in an import
  const typed = 'schema: fortranPageSchema<A>(pageSchema),\n    mdxOptions: applyMdxPreset(withFortran<Options>(mine)),';
  const set = 'schema: fortranPageSchema(pageSchema),\n  mdxOptions: withFortran()';
  eq([inDocs(`{\n    ${typed}\n  }`), inDocs('{ schema, mdxOptions: applyMdxPreset(own()) }', 'const schema = fortranPageSchema(a);\n'
    + 'function own() {\n  return withFortran();\n}\n'), inDocs(`all(a, { ${typed} })`), `create({ docs: { ${set} } });\n`,
  ['guide', 'api'].map((name) => `const ${name} = defineDocs({ dir: 'content/${name}', docs: { ${set} } });\n`).join(''),
  `const docs = defineDocs({ docs: { ${set}, ...shared } });\nconst blog = defineDocs({ dir: 'content/blog' });\n`,
  `${inDocs('{ schema: fortranPageSchema(a) }')}export default defineConfig(merge({ mdxOptions: withFortran() }));\n`]
    .map(collectionEdits), Array(7).fill([]), 'the edits are there');
  const lone = "import { fortranPageSchema, withFortran } from 'fumadocs-fortran/mdx';\n";
  const others = `export const blog = defineCollections({\n  type: 'doc',\n  ${set},\n});\n`;
  eq([`${inDocs('{}')}${others}`, `${lone}${inDocs('{}')}`, `${lone}${inDocs('shared')}`, `${inDocs('shared')}${others}`,
    `${inDocs('{ ...shared }')}export const blog = defineDocs({ dir: 'content/blog', docs: { ${set} } });\n`,
    `const guide = defineDocs({ dir: 'content/guide', docs: { ${set} } });\nconst api = defineDocs({ dir: 'content/api' });\n`,
    `const docs = defineCollections(own);\n${others.replace("type: 'doc'", "type: 'meta'")}`,
    `export const docs = defineDocs({ docs: {}, meta: { ${set} } });\n`]
    .map(collectionEdits), [add, add, ...Array(5).fill([wrapAny, giveAny()]), add],
  'and not where another collection has them, or only an import');

  // withFortran is there, from before the site had the packages of maths and graphs: what it lacks for these
  const lacked = (value, { before = '', after = '', options = showing } = {}) => {
    const { imports, own } = editsOf(`${before}export const docs = defineDocs({\n  docs: {\n`
      + `    schema: fortranPageSchema(a),\n    mdxOptions: ${value},\n  },\n});\n${after}`, options);
    return [...imports, ...own];
  };
  const maths = ["+ import remarkMath from 'remark-math';", "+ import rehypeKatex from 'rehype-katex';"];
  const inCall = (from, to) => [`- mdxOptions: ${from},`, `+ mdxOptions: ${to},`];
  const blogsCall = (given) => `export const blog = defineCollections({ type: 'doc', mdxOptions: withFortran(${given}) });\n`;
  const every = `withFortran({ ${both} })`;
  for (const [from, to, more] of [
    ['withFortran()', every],
    ['withFortran({})', every],
    ["withFortran({ api: 'a' })", `withFortran({ ${both}, api: 'a' })`],
    ['withFortran({ graphs: false }, )', 'withFortran({ math: { remarkMath, rehypeKatex }, graphs: false }, )'],
    ['theirs(withFortran<A>( { api } ), b)', `theirs(withFortran<A>( { ${both}, api } ), b)`],
    ['withFortran({ ...own })', `withFortran({ ${both}, ...own })`, { before: "const own = { api: 'a' };\n" }],
    // a blog's, before or after the docs', is not theirs
    ['withFortran()', every, { before: blogsCall('{ math, graphs }') }],
    ['withFortran()', every, { after: blogsCall('{ math, graphs }') }],
    // by way of an import of the whole module
    ['fortran.withFortran()', `fortran.${every}`, { before: "import * as fortran from 'fumadocs-fortran/mdx';\n" }],
  ]) eq(lacked(from, more), [...maths, ...inCall(from, to)], `what ${from} lacks: ${JSON.stringify(more ?? {})}`);
  eq(lacked("applyMdxPreset(\n      withFortran({\n        api: 'a',\n      }),\n    )").slice(2), [
    '- mdxOptions: applyMdxPreset(', '- withFortran({', "- api: 'a',", '- }),', '- ),',
    '+ mdxOptions: applyMdxPreset(', '+ withFortran({', '+ math: { remarkMath, rehypeKatex },', '+ graphs: true,',
    "+ api: 'a',", '+ }),', '+ ),'], 'a call over several lines');
  // only what the site's packages allow and its own plugins do not do, and no import that these lines do not name
  const lists = 'remarkPlugins: [remarkMath], rehypePlugins: (v) => [rehypeKatex, ...v]';
  eq([lacked('withFortran()', { options: bare }), lacked('withFortran()', { options: { math: false, graphs: true } }),
    lacked('withFortran({ math: theirs })'), lacked(`withFortran({ ${lists} })`)], [[],
    inCall('withFortran()', 'withFortran({ graphs: true })'),
    inCall('withFortran({ math: theirs })', 'withFortran({ graphs: true, math: theirs })'),
    inCall(`withFortran({ ${lists} })`, `withFortran({ graphs: true, ${lists} })`)], 'graphs alone, or neither');
  eq(lacked('withFortran({ remarkPlugins: [remarkMath] })'), [maths[1], ...inCall('withFortran({ remarkPlugins: [remarkMath] })',
    `withFortran({ ${both}, remarkPlugins: [remarkMath] })`)], 'maths with one of its two plugins alone');
  // nothing for a call that has both, of its own or by way of a constant, or whose site draws them with its own plugins
  for (const [value, more] of [
    ['withFortran({ graphs: false, math: { remarkMath: a, rehypeKatex: b } })'],
    ['withFortran({ graphs, math, ...shared })'],
    ['withFortran(own)', { before: 'const own = { math: a, graphs: true };\n' }],
    ['applyMdxPreset({ ...fortran, preset: a })', { after: 'const fortran = withFortran({ math, graphs });\n' }],
    ['dev ? withFortran({ math, graphs }) : withFortran({ graphs: a, math: b })'],
    [`withFortran({ ${lists.replace('Math', 'Math, remarkMdxMermaid')} })`],
    ['withFortran({ math, graphs })', { after: blogsCall('') }],
    ['withFortran({ math, graphs }), ...shared', { after: blogsCall('') }],
    ['fortran.withFortran({ math, graphs })', { before: "import * as fortran from 'fumadocs-fortran/mdx';\n" }],
  ]) eq(lacked(value, more), [], `nothing is lacking in ${value}`);
  // a note where the call has no object of its own among the docs' options, on lines that no other edit changes, or is
  // one of several
  for (const [value, more] of [
    ['applyMdxPreset(fortran)', { before: 'const fortran = withFortran();\n' }],
    ['applyMdxPreset(fortran())', { after: 'function fortran() {\n  return withFortran();\n}\n' }],
    ['withFortran(own)', { before: "const own = { api: 'a' };\n" }],
    ['withFortran({ api } as Options)'],
    ['dev ? withFortran() : withFortran({ math, graphs })'],
    ['withFortran(), schema: fortranPageSchema(a)'],
  ]) {
    eq(lacked(value, more), [...maths, `note give withFortran { ${both} } beside the options it has`], `a note for ${value}`);
  }
  // the maths of one of its calls, also by way of a constant, are not the other's, as those of a list beside them are
  const mathsOf = 'const math = { remarkMath, rehypeKatex };\n';
  eq([lacked('dev ? withFortran({ math: { remarkMath, rehypeKatex }, graphs }) : withFortran({ graphs })'),
    lacked('dev ? withFortran({ math, graphs }) : withFortran({ graphs })', { before: mathsOf }),
    lacked('dev ? withFortran({ graphs }) : withFortran(own)', { before: `const own = { ${both} };\n` }),
    lacked(`merge(withFortran({ graphs }), { ${lists} }, withFortran({ math, graphs }))`, { before: mathsOf })],
  [...Array(3).fill(['note give withFortran { math: { remarkMath, rehypeKatex } } beside the options it has']), []],
  'the maths of one call of two');
  // and another where the file does not tell its options, or which call is the docs', as these can have both
  const unless = (own) => [`note init cannot tell withFortran's options from this file: give it { ${own} } unless it has them`];
  for (const [value, own = both] of [
    ['withFortran(shared)'], ['withFortran({ ...shared, api })'], ['withFortran(dev ? a : b)'], ['use(withFortran)'],
    ['withFortran({ graphs: true, ...shared })', 'math: { remarkMath, rehypeKatex }'],
    ['dev ? withFortran() : withFortran(shared)'],
    [`withFortran(dev ? {} : { ${both} })`], [`withFortran({ ...(dev ? {} : { ${both} }) })`],
  ]) eq(lacked(value), unless(own), `init cannot tell the options of ${value}`);
  eq(['', '{ math, graphs }'].map((given) => {
    const { imports, own } = editsOf(`create({ docs: { ${set.replace(/withFortran\(/, `$&${given}`)} } });\n`, showing);
    return [...imports, ...own];
  }), [unless(both), []], 'a collection that init only guesses');
  // the package's exports are there by another name too, or as members of all that a module exports
  for (const [imported, schema, call] of [
    ["import * as fdf from 'fumadocs-fortran/mdx';", 'fdf.fortranPageSchema', 'fdf.withFortran'],
    ["import { fortranPageSchema as keep, withFortran as fortran } from 'fumadocs-fortran/mdx';", 'keep', 'fortran'],
  ]) {
    eq(['{ math, graphs }', ''].map((given) => {
      const { imports, own } = editsOf(`${imported}\nexport const docs = defineDocs({\n  docs: {\n    schema: ${schema}(a),\n`
        + `    mdxOptions: ${call}(${given}),\n  },\n});\n`, showing);
      return [...imports, ...own];
    }), [[], [...maths, ...inCall(`${call}()`, `${call}({ ${both} })`)]], `what the file calls the exports: ${imported}`);
  }
  eq([['* as fdf', 'fdf.fortranPlugin()'], ['{ fortranPlugin as letters }', 'letters()'], ['* as fdf', 'fdf.other()']]
    .map(([name, plugin]) => siteEdits(siteOf({ 'lib/source.ts': `import ${name} from 'fumadocs-fortran/source';\n`
      + `export const source = loader({ plugins: [${plugin}] });\n` }), bare)[1].done), [true, true, false], 'and fortranPlugin so');

  // a file without defineDocs: the docs are the defineCollections of type 'doc' for content/docs, or the only one
  const each = (name, dir, own) => `export const ${name} = defineCollections({\n  type: '${name === 'meta' ? 'meta' : 'doc'}',\n`
    + `  dir: '${dir}',\n  schema: ${name}Schema,\n${own}});\n`;
  const [theirs, meta] = [each('blog', 'content/blog', preset), each('meta', 'content/docs', '')];
  const wrapped = (name) => [`- schema: ${name}Schema,`, `+ schema: fortranPageSchema(${name}Schema),`];
  eq([[theirs, each('docs', 'content/docs', '  mdxOptions: applyMdxPreset(),\n'), meta], [meta, theirs],
    [theirs, each('news', 'content/news', '')]].map((files) => {
    const { place, own } = editsOf(files.join(''));
    return [place, ...own];
  }), [
    ["@ defineCollections({ dir: 'content/docs', … })", ...wrapped('docs'), '- mdxOptions: applyMdxPreset(),',
      '+ mdxOptions: applyMdxPreset(withFortran()),'],
    ["@ defineCollections({ dir: 'content/blog', … })", ...wrapped('blog'),
      '- mdxOptions: applyMdxPreset({ remarkPlugins: [a] }),', '+ mdxOptions: applyMdxPreset(withFortran({ remarkPlugins: [a] })),'],
    ["@ defineCollections({ type: 'doc', … })", wrapAny, giveAny()],
  ], 'without defineDocs: the collection of the docs folder, or the only one; where neither tells, notes');
  eq(editsOf("const own = { docs: { schema } };\nexport const docs = defineDocs({ dir: 'content/docs', ...own });\n")
    .own[0], "note wrap the docs collection's schema in fortranPageSchema(…)", 'a schema that a spread may set');

  // two of each, the blog's first: the docs are the defineDocs for content/docs and the loader named source
  const docsOf = (name, dir) => `export const ${name} = defineDocs({\n  dir: '${dir}',\n  docs: {\n`
    + `    schema: ${name}Schema,\n  },\n});\n`;
  const loaderOf = (name, url, own) => `export const ${name} = loader({\n  baseUrl: '${url}',\n${own}});\n`;
  const plugins = '  plugins: [icons()],\n';
  const loaders = [loaderOf('blog', '/blog', plugins), loaderOf('source', '/manual', '')].join('');
  const two = siteOf({ 'source.config.ts': docsOf('blog', 'content/blog') + docsOf('docs', './content/docs/'),
    'lib/source.ts': loaders });
  eq([two.contentDir, two.docsRoute, ...siteEdits(two, bare).slice(0, 2).flatMap((e) =>
    e.lines.filter((l) => !l.text.startsWith('import')).map((l) => `${l.op} ${l.text.trim()}`))], ['content/docs', '/manual',
    "@ defineDocs({ dir: './content/docs/', docs: { … } })", ...wrapped('docs'), '+ mdxOptions: applyMdxPreset(withFortran()),',
    '@ source = loader({ … })', '+ plugins: [fortranPlugin()],'],
  "the docs' folder, route, schema and loader, not the blog's before them");
  eq(['plugins: [icons()], source', 'source, plugins'].map((own) => siteEdits(siteOf({ 'lib/source.ts':
    `export const source = loader({ baseUrl: '/docs', ${own} });\n` }), bare)[1].lines.at(-1).text),
  Array(2).fill("add fortranPlugin() to the loader's plugins"), 'plugins on the line of other options: a note, not a second plugins');
  const apart = siteOf({ 'lib/source.ts': `const options = {\n  baseUrl: '/manual',\n${plugins}};\n`
    + 'export const source = loader({ ...options, source: docs.toFumadocsSource() });\n' });
  eq([apart.docsRoute, ...siteEdits(apart, bare)[1].lines.slice(-2).map((l) => `${l.op} ${l.text.trim()}`)],
    ['/manual', '- plugins: [icons()],', '+ plugins: [icons(), fortranPlugin()],'], "a loader's options in a constant: read there");
  // whatever form the docs' loader has, the blog's beside it is another
  const itself = ['+ plugins: [fortranPlugin()],'];
  const note = ["note add fortranPlugin() to the loader's plugins"];
  const after = ['- plugins: [icons()],', '+ plugins: [icons(), fortranPlugin()],'];
  const blogOf = loaderOf('blog', '/blog', plugins);
  for (const [text, place, lines] of [
    [`${blogOf}export const source = loader(docs.toFumadocsSource(), {\n  baseUrl: '/manual',\n});\n`,
      'source = loader(…, { … })', itself],
    [`export const source = loader(all<A, B>({ docs }), {\n  baseUrl: '/manual',\n${plugins}});\n`, 'loader(…, { … })', after],
    [loaderOf('source', '/manual', '  pageTree: { file: (node) => ({ ...node }) },\n') + blogOf, 'source = loader({ … })', itself],
    [`${blogOf}const options = { baseUrl: '/manual' };\nexport const source = loader({ ...options, source: a });\n`,
      'source = loader({ … })', itself],
    [`const options = {\n  baseUrl: '/manual',\n${plugins}};\nexport const source = loader(options);\n${blogOf}`,
      'source = loader({ … })', after],
    [loaderOf('source', '/manual', `  url: (s) => \`\${s ? \`{ \${s}\` : ''}\`,\n${plugins}`) + blogOf,
      'source = loader({ … })', after],
    [loaderOf('source', '/manual', `  /*\n${plugins}  */\n`), 'loader({ … })', itself],
    [loaderOf('source', '/manual', '  plugins: [icons()] as LoaderPlugin[],\n'), 'loader({ … })', note],
    [`${blogOf}export const source = dynamicLoader(docs.dynamicSource(), {\n  baseUrl: '/manual',\n${plugins}});\n`,
      'source = dynamicLoader(…, { … })', after],
    [`export const source = loader<Config>({\n  baseUrl: '/manual',\n${plugins}});\n`, 'loader({ … })', after],
    // another name for the loader, and other objects that have options of the same names
    [`const menu = { baseUrl: '/old', plugins: [a()] };\n${loaderOf('docsSource', '/manual', '')}`, 'loader({ … })', itself],
    ["export const source = loader(docs.toFumadocsSource(), {\n  i18n: { baseUrl: '/old', plugins: [a()] },\n"
      + "  baseUrl: '/manual',\n});\n", 'loader(…, { … })', itself],
    ["const options = { baseUrl: '/manual' };\nconst menu = { baseUrl: '/old' };\n"
      + 'export const source = loader({ ...options, source: a });\n', 'loader({ … })', itself],
    [`export const source = loader(\n  {\n  baseUrl: '/manual',\n  plugins: [ icons(), ],\n  },\n);\n`, 'loader({ … })',
      ['- plugins: [ icons(), ],', '+ plugins: [icons(), fortranPlugin()],']],
    [`const menu = { plugins: [a()] };\nconst site = { baseUrl: '/old' };\nconst options = {\n  baseUrl: '/manual',\n`
      + `  source: b,\n${plugins}};\nexport const source = loader(options);\n`, 'loader({ … })', after],
    ["export const source = loader(({\n  i18n: { baseUrl: '/old', plugins: [a()] },\n  baseUrl: '/manual',\n}));\n",
      'loader({ … })', itself],
    // of several constants the one that the call names, in the block that it is in or around that
    ...[[`const forDocs: Options = {\n  baseUrl: '/manual',\n${plugins}};\n`, after],
      ["const base = { baseUrl: '/manual' };\nconst forDocs = { ...base, source: b };\n", itself]].map(([own, lines]) => [
      "const forBlog = {\n  baseUrl: '/blog',\n  source: b,\n  plugins: [b()],\n};\nexport const blog = loader(forBlog);\n"
        + `${own}export const source = loader(forDocs);\n`, 'source = loader({ … })', lines]),
    ["const menu = { baseUrl: '/old' };\nfunction old() {\n  const a = { baseUrl: '/old' };\n  return { plugins: [a] };\n}\n"
      + "const own = () => ({\n  baseUrl: '/manual',\n  source: b,\n});\nconst last = () => ({ baseUrl: '/old', plugins: [a()] });\n"
      + 'export const source = loader(own());\n', 'loader({ … })', itself],
    [`const menu = () => ({ baseUrl: '/old', plugins: [a()] });\nconst own = () => ({\n  baseUrl: '/manual',\n  source: b,\n${plugins}`
      + '});\nexport const source = loader(own());\n', 'loader({ … })', after],
    ["function getBlog() {\n  const options = { baseUrl: '/blog', plugins: [b()] };\n  return loader(options);\n}\n"
      + `const options = {\n  baseUrl: '/manual',\n${plugins}};\nexport const source = loader(options);\n`,
    'source = loader({ … })', after],
    ["const options = { baseUrl: '/blog', plugins: [b()] };\nexport const blog = loader(options);\n"
      + `const getDocs = () => {\n  const options = {\n  baseUrl: '/manual',\n${plugins}};\n  return loader(options);\n};\n`
      + 'export const source = getDocs();\n', 'source = loader({ … })', after],
    // what a function of the file returns, whatever its form and the functions in it, and not a constant that has more of a
    // loader's options
    ...[(own) => `function own() {\n  return ${own}\n}`,
      (own) => `async function own(a: A): Promise<Options> {\n  const all = ${own}\n  return all\n}`,
      (own) => `const own = (): Options<A, B> => (${own});`, (own) => `const own = async (a) => (${own}) as Options`,
      (own) => `function own() {\n  const b = a.map((x) => {\n    if (x) return x;\n    return b;\n  })\n  return ${own}\n}`,
      (own) => `const own = function () {\n  if (!a) {\n    b();\n  }\n  const all = ${own};\n  return all;\n  return {};\n};`,
      (own) => `const all: Options = ${own};\nconst own: (a: A) => Options = a => all;`]
      .map((form) => ["const forBlog = { baseUrl: '/blog', source: b, plugins: [b()] };\nexport const blog = loader(forBlog);\n"
        + form(`{\n  baseUrl: '/manual',\n  url(s) {\n    return { baseUrl: '/old' };\n  },\n${plugins}}`)
        + '\nexport const source = loader(await own());\n', 'source = loader({ … })', after]),
    // the last that sets an option, in the object itself or in one that it spreads
    ...["{ ...base, ...own }", "{\n  baseUrl: '/old',\n  plugins: [a()],\n  ...own,\n}", '{ ...more, ...{ ...base, ...own } }']
      .map((all) => ["const base = {\n  baseUrl: '/old',\n  plugins: [a()],\n};\nconst own = {\n  baseUrl: '/manual',\n"
        + `${plugins}};\nexport const source = loader(${all});\n`, 'loader({ … })', after]),
    [`const base = {\n  baseUrl: '/old',\n${plugins}};\nconst own = { ...base, baseUrl: '/manual' };\n`
      + 'export const source = loader(own);\n', 'loader({ … })', after],
    // a note where the file does not tell the plugins: one that it spreads after them can set them too
    ...['...more', '...(dev && { plugins: [a()] })', "...(dev ? base : {})", '...all.docs', '...merge(base)', "'plugins': [a()]",
      '...itself', '...same(base)'].map((other) => ["const itself = { ...itself };\nconst all = { docs: base };\n"
      + `const same = (all) => all;\nexport const source = loader(b, {\n  baseUrl: '/manual',\n${plugins}  ${other},\n});\n`,
      'loader(…, { … })', note]),
    // an object that the file only reads, and a pattern whose key has its name
    [`const own = {\n  baseUrl: '/manual',\n${plugins}};\nconst { own: a } = b;\nconst c = own.baseUrl === a || own.plugins >= b;\n`
      + 'export const source = loader(own);\n', 'loader({ … })', after],
    ["const getDocs = () => {\n  const route = '/manual';\n  return loader({ baseUrl: route });\n};\n"
      + "const old = () => {\n  const route = '/old';\n};\nconst route = '/old';\nexport const source = getDocs();\n",
    'loader({ … })', itself],
    [`const create = (options) => loader({\n  baseUrl: '/manual',\n  ...options,\n});\nconst options = {\n${plugins}};\n`
      + "export const source = create({ plugins: [a()] });\n", 'loader({ … })', note],
    [`const own = {\n  icon: (name) => <b>{name}, isn't it</b>,\n  baseUrl: '/manual',\n${plugins}};\n`
      + 'export const source = loader(own);\n', 'loader({ … })', after],
    // a type after the options, also with a comma in it
    ...['satisfies Options<A, B>', "as Options['docs']"].map((type) => ['export const source = loader({\n'
      + `  i18n: { baseUrl: '/old', plugins: [a()] },\n  baseUrl: '/manual',\n} ${type});\n`, 'loader({ … })', itself]),
    // a tag with a > in it, whose text can hold a URL or an apostrophe, is no type argument, comment or string
    ...['fallback={() => <File />} />', 'size={name.length > 8 ? 12 : 16} />', 'at="https://a.dev">https://a.dev/{name}</Icon>',
      ">It's {name === 'x' ? 'new' : 'old'}</Icon>"]
      .flatMap((tag) => [`  icon: (name) => <Icon name={name} ${tag},\n${plugins}`,
        `${plugins}  icon(name) {\n    return <Icon ${tag};\n  },\n`])
      .map((own) => [loaderOf('source', '/manual', own), 'loader({ … })', after]),
    // template strings in others, with a URL or an apostrophe in them, and one further down
    [loaderOf('source', '/manual', `  url: (s) => \`\${host ? \`https://\${host}\` : ''}/\${s.join('/')}\`,\n${plugins}`),
      'loader({ … })', after],
    ["const url = `${\n  host ? `https://${host}` : 'http://localhost'\n}/docs`;\n"
      + "const old = (p) => `${p.old ? ` (don't use)` : ''}`;\n"
      + `${loaderOf('source', '/manual', plugins)}const image = (p) => \`/og/\${p}\`;\n`, 'loader({ … })', after],
    // plugins in an object that init cannot read, and a type of the loader itself
    ...['  plugins,\n} satisfies Options', '  plugins() { return [icons()]; },\n} as Options',
      "  ['plugins']: [],\n  plugins,\n}"].map((own) =>
      [`export const source = loader(docs.toFumadocsSource(), {\n  baseUrl: '/manual',\n${own});\n`, 'loader(…, { … })', note]),
    [`${blogOf}${loaderOf('source: LoaderOutput<Config>', '/manual', plugins)}`, 'source = loader({ … })', after],
  ]) {
    const found = siteOf({ 'lib/source.ts': text });
    eq([found.docsRoute, ...siteEdits(found, bare)[1].lines.slice(1).map((l) => `${l.op} ${l.text.trim()}`)],
      ['/manual', `@ ${place}`, ...lines], `the docs' loader: ${text}`);
  }
  // and where it does not tell the loader's options, or which of its loaders is the docs'
  const [mine, first] = ["{ baseUrl: '/manual', plugins: [a()] }", "{ baseUrl: '/old', plugins: [b()] }"];
  for (const [text, route, place] of [["export const source = loader(own());\n", '/docs', 'loader({ … })'],
    [`${blogOf}${loaderOf('docs', '/manual', plugins)}`, '/blog', 'loader({ … })'],
    // a function that can return something else first
    ...['if (a) {\n    return OLD;\n  }', 'if (a) return OLD;', 'if (a)\n    return OLD', 'if (a) b();\n  else return OLD;',
      'if (a) b()\n  else\n    return OLD', 'if (all({ a })) return OLD;', 'try {\n    return OLD;\n  } catch {}',
      'switch (a) {\n    case 1: return OLD;\n  }', 'for (const b of a) return OLD;', 'while (a) {\n    return OLD;\n  }',
      'for await (const b of a) {\n    return OLD;\n  }', 'do return OLD; while (a);', 'if (a) return;']
      .map((before) => [`function own() {\n  ${before.replace('OLD', first)}\n  return ${mine};\n}\n`
        + 'export const source = loader(own());\n', '/docs', 'loader({ … })']),
    [`const own = () => {\n  b();\n};\nconst next = () => (${mine});\nexport const source = loader(own());\n`, '/docs', 'loader({ … })'],
    // one of two loaders
    [`function own() {\n  if (a) return loader(${mine});\n  return loader(${first});\n}\nexport const source = own();\n`, '/manual',
      'source = loader({ … })'],
    [`export const source = a ? loader(${mine}) : loader(${first});\n`, '/manual', 'source = loader({ … })'],
    // a name with another declaration where it is used, and an object that the file changes after all
    ...['let own = b;', 'var own = b;', 'const { own } = b;', 'let { a: own = c } = b;', 'var [a, own] = b;',
      'for (const own of a) b();'].map((inner) => [`const own = ${mine};\nfunction create() {\n  ${inner}\n  return loader(own);\n`
      + '}\nexport const source = create();\n', '/docs', 'loader({ … })']),
    [`const own = ${mine};\nconst create = { of(own) {\n  return loader(own);\n} };\nexport const source = create.of(b);\n`, '/docs',
      'loader({ … })'], [`const own = () => (${mine});\nexport const source = loader(own);\n`, '/docs', 'loader({ … })'],
    ...["own.baseUrl = '/old';", "own['baseUrl'] ??= b;", 'own.a.b = c;', `Object.assign(own, ${first});`]
      .map((change) => [`const own = ${mine};\n${change}\nexport const source = loader(own);\n`, '/docs', 'loader({ … })']),
  ]) {
    const found = siteOf({ 'lib/source.ts': text });
    eq([found.docsRoute, found.told.docsRoute, ...siteEdits(found, bare)[1].lines.slice(1).map((l) => `${l.op} ${l.text.trim()}`)],
      [route, false, `@ ${place}`, ...note], `a loader that init cannot tell: ${text}`);
  }
  const hidden = siteOf({ 'lib/source.ts': "// import { fortranPlugin }\nexport const source = loader({\n"
    + "  // baseUrl: '/old', plugins: [fortranPlugin()],\n  baseUrl: '/manual',\n});\n" });
  eq([hidden.docsRoute, siteEdits(hidden, bare)[1].lines.map((l) => l.op)], ['/manual', ['+', '@', '+']],
    'a route and the plugin in a comment are none');
  // a route from a constant: of the loader's file, or of the module that it imports it from, or one that this names
  const routeOf = (before, files, own = 'baseUrl') => {
    const { docsRoute, told } = siteOf({
      'lib/source.ts': `${before}\nexport const source = loader({ ${own} });\n`,
      ...Object.fromEntries(Object.entries(files).map(([name, text]) => [`lib/${name}.ts`, `${text}\n`])),
    });
    return told.docsRoute ? docsRoute : `not told: ${docsRoute}`;
  };
  const [rss, shown] = ["const baseUrl = 'https://example.com';", "export const baseUrl = '/manual';"];
  eq([
    ["const baseUrl = '/manual';", {}], ['const baseUrl = `/manual`;', {}], ['', {}, 'baseUrl: `/manual`'],
    ["import { baseUrl } from './shared';", { rss, shared: shown, blog: "export const baseUrl = '/blog';" }],
    ["import { name, baseUrl } from '@/lib/shared.js';", { rss, shared: "export * from './routes';", routes: shown }],
    ["import { baseUrl } from '@/lib';", { index: "export * from './shared';", rss, shared: shown }],
    ["import { baseUrl } from '.';", { index: "export { baseUrl } from './shared';", rss, shared: shown }],
    ["import { route as own } from './shared';", { shared: "export const route = '/manual', own = '/old';" }, 'baseUrl: own'],
    ["import site, { type A, baseUrl } from './shared';", { shared: shown }],
    ["import { baseUrl } from '~/lib/shared.ts';", { shared: shown }],
    ["import { baseUrl } from './shared';", { shared: "import { a as b } from './a';\nexport { b as baseUrl };",
      a: "export { c as a } from './c';", c: "const c = '/manual';\nexport { c };" }],
    ["import { baseUrl } from './shared';", { shared: "import { baseUrl } from './old';\nexport * from './a';\nexport * from './c';",
      old: "export const baseUrl = '/old';", a: "export * from './shared';\nconst baseUrl = '/old';", c: shown }],
    ["import { baseUrl } from './shared';", { 'shared/index': shown }],
    ["export { a as baseUrl } from './old';\nimport { baseUrl } from './shared';", { old: "export const a = '/old';", shared: shown }],
    ["import { baseUrl } from './shared';", { shared: "const route = '/manual';\nexport { route as baseUrl };" }],
    ["import { baseUrl } from './shared';", { shared: "// export const baseUrl = '/old';\nexport * from './a';", a: shown }],
    ["import { baseUrl } from './shared';", { shared: "export { a as baseUrl } from './a';\nexport const route = '/manual';",
      a: "export { route as a } from './shared';" }],
    ["import { baseUrl } from '../config/shared';", { '../config/shared': shown }],
    ["import { baseUrl } from '@/config/shared';", { '../src/config/shared': shown }],
    ["// import { baseUrl } from './old';\nimport { baseUrls } from './old';\nimport { baseUrl } from './shared';",
      { old: "export const baseUrl = '/old';", shared: "// const baseUrl = '/old';\nexport const baseUrl: string = '/manual';" }],
    ...['as string', '!', "?? '/docs'", "|| '/docs'"].map((more) => ["const route = '/manual';", {}, `baseUrl: route ${more}`]),
    ["const route = '/manual';", {}, "\n  ['plugins']: [],\n  baseUrl: route // ours\n"],
    ["const route = '/manual' as const\nfunction old(baseUrl) {\n  const route = '/old'\n  return route + baseUrl\n}\n", {},
      'baseUrl: route'],
    ["const route: Route = '/manual' // ours", {}, 'baseUrl: route'], ['', {}, "...more, baseUrl: '/manual' as Route"],
    // a type of any plain form after it, and what else the statement of the constant sets
    ...["'/manual' | '/v2'", "Options<A, B>['baseUrl']", '`/${string}`', 'unknown as typeof base satisfies { a: string }']
      .map((type) => ['', {}, `baseUrl: '/manual' as ${type}`]), ['', {}, "baseUrl: ('/manual')"],
    ["const route = '/manual' as const, v = '/v2';", {}, 'baseUrl: route ?? v ?? v?.v'],
    ["const root = '/manual';\nconst route = root;", {}, 'baseUrl: route'],
    // a parameter's name in the function alone
    ["const route = '/manual';", {}, 'icon: (route) => icons[route], baseUrl: route'],
  ].map((args) => routeOf(...args)), Array(36).fill('/manual'), 'the route of a constant');
  eq(['ts', 'tsx', 'mts', 'js', 'jsx', 'mjs'].map((ext) => siteOf({ [`lib/shared.${ext}`]: shown,
    'lib/source.ts': "import { baseUrl } from './shared.js';\nexport const source = loader({ baseUrl });\n" }).docsRoute),
  Array(6).fill('/manual'), 'the files that a module can be');
  eq(siteOf({ 'lib/shared.ts': shown, 'lib/source.ts': "import { baseUrl } from './shared';\n"
    + 'const create = (baseUrl) => loader({ baseUrl });\nexport const source = create(a);\n' }).told.docsRoute, false,
  'a parameter with the name of an import');
  // a value that init cannot tell, whatever the files beside it have by that name
  eq([
    ['const baseUrl = `${base}/manual`;', {}], ['', {}, 'baseUrl: `${base}/manual`'],
    ["const baseUrl = base ?? '/manual';", { rss, shared: shown }], ["import { baseUrl } from '@/config';", { rss, blog: shown }],
    ['const create = (baseUrl) => loader({ baseUrl });', { rss, blog: shown }],
    // what the module does not tell that it is imported from, whatever another beside it has
    ...["export const baseUrl = '/manual' + version;", "export let baseUrl = '/manual';\nexport * from './blog';",
      "export { baseUrl } from '@acme/site';\nexport const a = '/manual';", "import { baseUrl } from './blog';\nexport { a } from './a';",
      "// export * from './blog';\nexport * as all from './blog';", 'export { a as baseUrl };\nfunction a() {}', '', "export * from './shared';",
      "export * from './own';\nexport * from './blog';"]
      .map((shared) => ["import { baseUrl } from './shared';", { shared, own: 'export const baseUrl = base();', blog: shown }]),
    ["import { baseUrl } from 'shared';", { shared: shown }], ["import { a as baseUrl } from './shared';", { shared: shown }],
    ["import * as baseUrl from './shared';", { shared: shown }], ["import baseUrl from './shared';", { shared: shown }],
    // the first part of a value, in the option, in a constant and in an imported one
    ...["'/manual' + '/v2'", "'/manual'.concat(v)", "'/manual' === v ? a : b", "'/manual' as string + v",
      "'/manual' as string === v ? a : b", "'/manual' satisfies string && '/v2'", "'/\\u006danual'"].flatMap((sum) => [
      ['', {}, `baseUrl: ${sum}`], [`const baseUrl = ${sum};`, {}],
      ["import { baseUrl } from './shared';", { shared: `export const baseUrl = ${sum}` }]]),
    ["const baseUrl = '/manual'\n  + '/v2'\n", {}], ...['route + v', "route! + '/v2'", 'join(route, v)', 'route as string + v',
      'route as string === v ? a : b', 'route ?? v ? a : b', 'route || v ? a : b', 'route as string && v']
      .map((sum) => ["const route = '/manual';", {}, `baseUrl: ${sum}`]),
    ["const route = '/old';\nconst create = (...route) => loader({ baseUrl: route });", {}, '...create()'],
    ["const a = b;\nconst b = a;", {}, 'baseUrl: a'], ["const own = { baseUrl: '/manual' };", {}, '...(own as Own ?? more)'],
    // options of another file, beside those of another loader and others that no loader has
    ["import { own } from './own';\nconst forBlog = { baseUrl: '/blog', source: b, plugins: [] };\n"
      + 'export const blog = loader(forBlog);', {}, '...own()'], ["const menu = { baseUrl: '/old', source: 'a', plugins: [] };", {}, '...own()'],
  ].map((args) => routeOf(...args)), Array(53).fill('not told: /docs'), "a route that init cannot tell: the template's");
  eq(routeOf('', {}, "baseUrl: '/manual', ...more"), 'not told: /manual', 'a route that a spread after it can set too');
  // the plugin where the docs' loader has it, or names it where the file does not tell its options, or a file without a
  // loader; not where only the import or a blog's has it
  const pluginIn = 'const more = () => [a(), fortranPlugin()];\n';
  eq(["import { fortranPlugin } from 'fumadocs-fortran/source';\nexport const source = loader({});\n",
    `${loaderOf('blog', '/blog', '  plugins: [fortranPlugin()],\n')}${loaderOf('source', '/docs', '')}`,
    `${pluginIn}export const source = loader({ plugins: [...more()] });\n`, `${pluginIn}export const source = loader(own(more));\n`,
    `${pluginIn}export const source = create();\n`, `${pluginIn}export const source = loader(own);\n`,
    `${loaderOf('blog', '/blog', '  plugins: [fortranPlugin()],\n')}export const source = loader({ plugins: [], ...own });\n`]
    .map((text) => siteEdits(siteOf({ 'lib/source.ts': text }), bare)[1].lines.map((l) => l.op)),
  [['@', '+'], ['@', '+'], [], [], [], ['@', 'note'], ['@', 'note']], "the loader's plugin, there or not");
  // the docs' folder: defineDocs has content/docs where it names none, and a comment names none
  eq([[docsOf('blog', 'content/blog'), 'export const docs = defineDocs({});\n'],
    ["defineDocs({\n  // dir: 'content/old',\n  dir: 'content/new' });"],
    [each('blog', 'content/blog', ''), each('docs', 'content/docs', '')], [each('docs', 'content/manual', ''), meta],
    [theirs, each('news', 'content/news', '')], ['defineDocs({ dir: folder });'],
    ['/*\n', docsOf('old', 'content/docs'), '*/\n', docsOf('docs', 'content/new')],
    ["defineDocs({ docs: { schema: page.extend({ dir: z.enum(['ltr', 'rtl']) }) }, dir: 'content/new' });"],
    [each('blog', 'content/blog', ''), "defineCollections({ dir: 'content/docs', schema: page({ type: a }), type: 'doc' });"],
  ].map((files) => siteOf({ 'source.config.ts': files.join('') }).contentDir),
  ['content/docs', 'content/new', 'content/docs', 'content/manual', 'content/docs', 'content/docs', 'content/new', 'content/new',
    'content/docs'],
  "the docs collection's folder, as the edits have it");
  // a folder from a constant; and of several collections without a loader, the one named docs or for content/docs, but
  // with a warning where these are two, or neither is there
  for (const [text, dir, place] of [
    ["const dir = './content/new/';\nexport const docs = defineDocs({ dir });\n", 'content/new', 'defineDocs({ docs: { … } })'],
    ["const NEW = 'content/new';\nexport const docs = defineDocs({ dir: NEW });\n", 'content/new', 'defineDocs({ docs: { … } })'],
    ...['dir: `${root}/new`', "dir: 'content/' + 'new'", "dir: 'content/new', ...own", '...own'].map((own) =>
      [`export const docs = defineDocs({ ${own} });\n`, 'not told', 'defineDocs({ docs: { … } })']),
    ['export const docs = defineDocs();\n', 'content/docs', 'defineDocs({ docs: { … } })'],
    ["const own = { dir: 'content/new' };\nexport const docs = defineDocs({ dir: 'content/old', ...own });\n", 'content/new',
      'defineDocs({ docs: { … } })'],
    ["export const docs = defineDocs<Config>({ dir: 'content/new' });\n", 'content/new', 'defineDocs({ docs: { … } })'],
    ...["root + '/new'", "root !== '' ? root : 'new'"].map((dir) => [
      `const root = 'content';\nexport const docs = defineDocs({ dir: ${dir} });\n`, 'not told', 'defineDocs({ docs: { … } })']),
    ["export const docs = defineDocs({ dir: './' });\n", '', 'defineDocs({ docs: { … } })'],
    [`${docsOf('blog', 'content/blog')}export const docs = defineDocs({\n  dir: join(\n    root,\n    'new',\n  ),\n});\n`,
      'not told', 'docs = defineDocs({ docs: { … } })'],
    [`${docsOf('docs', 'content/api')}${docsOf('guide', 'content/docs')}`, 'not told',
      "defineDocs({ dir: 'content/docs', docs: { … } })"],
    [`${docsOf('guide', 'content/docs')}${docsOf('api', 'content/api')}${docsOf('docs', 'content/docs/')}`, 'content/docs',
      "defineDocs({ dir: 'content/docs/', docs: { … } })"],
    [`const of = (dir) => defineDocs({ dir, docs: { schema } });\n${docsOf('docs', 'content/new')}`, 'content/new',
      "defineDocs({ dir: 'content/new', docs: { … } })"],
    ["const BLOG = 'content/blog';\ndefineDocs({ dir: BLOG });\nconst NEW = 'content/new';\n"
      + 'export const docs: Docs = defineDocs({ dir: NEW });\n', 'content/new', 'defineDocs({ dir: NEW, docs: { … } })'],
    ["const { docs: blog, meta } = defineDocs({ dir: 'content/blog' });\nexport const { docs, meta: more } = defineDocs({\n"
      + "  dir: 'content/new',\n});\n", 'content/new', "defineDocs({ dir: 'content/new', docs: { … } })"],
    [`${docsOf('blog', 'content/blog')}export const docs = defineDocs({});\n`, 'content/docs',
      'docs = defineDocs({ docs: { … } })'],
    [`${docsOf('blog', 'content/blog')}${docsOf('news', 'content/news')}`, 'not told', 'defineDocs({ docs: { … } })'],
    [`${each('blog', 'content/blog', '')}${each('docs', 'content/new', '')}`, 'content/new',
      "defineCollections({ dir: 'content/new', … })"],
  ]) {
    const found = siteOf({ 'source.config.ts': text });
    eq([found.told.contentDir ? found.contentDir : 'not told', siteEdits(found, bare)[0].lines.find((l) => l.op === '@').text],
      [dir, place], `the docs collection: ${text}`);
  }
  // with a loader the docs are the collection that it reads, whatever the names and the folders of the others say
  const reading = (value, before = "import { api, blog, docs, meta } from '@/.source';") =>
    `${before}\nexport const source = loader({ baseUrl: '/docs', source: ${value} });\n`;
  const [api, guide] = [docsOf('api', 'content/api'), docsOf('guide', 'content/docs')];
  const [ofApi, ofDocs] = ['api', 'docs'].map((name) => `defineDocs({ dir: 'content/${name}', docs: { … } })`);
  for (const [text, loader, dir, place] of [
    ...['api.toFumadocsSource()', 'createMDXSource(api, meta)', 'await dynamic(() => api)', 'multiple({ api: api.toFumadocsSource(), b: c })']
      .map((value) => [guide + api, reading(value), 'content/api', ofApi]),
    ...["{ baseUrl: '/docs' }", '{ ...own }', 'own'].map((own) =>
      [guide + api, `import { api } from '@/.source';\nexport const source = loader(api.toFumadocsSource(), ${own});\n`,
        'content/api', ofApi]),
    [guide + api, reading('own.toFumadocsSource()', "import { guide, api as own } from '@/.source';"), 'content/api', ofApi],
    [guide + api, reading('of(own)', "import { api, guide } from '@/.source';\nconst own = { a: api.toFumadocsSource() };"), 'content/api', ofApi],
    [guide + api, `import { api, guide } from '@/.source';\nexport const blog = loader({ baseUrl: '/', source: guide });\n${
      reading('api', '')}`, 'content/api', ofApi],
    [`const own = { dir: 'content/api' };\nexport const { docs: api, meta } = defineDocs(own);\n${guide}`, reading('create(api, meta)'),
      'content/api', ofApi],
    ['export const { docs: api, meta } = defineDocs({});\n' + docsOf('docs', 'content/blog'), reading('create(api, meta)'), 'content/docs',
      'api = defineDocs({ docs: { … } })'],
    [`export const { meta, docs: api } = defineDocs({ dir: 'content/api' });\n${guide}`, reading('create(api)'), 'content/api', ofApi],
    [guide + api, reading('api', "import { api } from '@/.source';\nexport { guide as api } from '@/.source';"), 'content/api', ofApi],
    [each('docs', 'content/docs', '') + each('api', 'content/api', '') + meta, reading('create(api, meta)'), 'content/api',
      "defineCollections({ dir: 'content/api', … })"],
    // of several that it reads, and of all where it reads none, the one named docs for content/docs; one with only the
    // name or the folder is a guess, but not one alone. One alone with neither can be a blog's
    [docsOf('docs', 'content/docs') + api, reading('multiple({ api, docs })'), 'content/docs', ofDocs],
    [guide + api, reading('multiple({ api, guide })', "import { api, guide } from '@/.source';"), 'not told', ofDocs],
    [docsOf('docs', 'content/api') + guide, reading('multiple({ docs, guide })', "import { docs, guide } from '@/.source';"),
      'not told', ofDocs],
    ...['create()', 'own.toFumadocsSource()'].flatMap((value) => [[guide + api, reading(value), 'not told', ofDocs],
      [docsOf('docs', 'content/docs') + api, reading(value), 'content/docs', ofDocs],
      ...[['docs', 'content/api'], ['guide', 'content/docs'], ['api', 'content/api', 'not told']].map(([name, dir, told = dir]) =>
        [docsOf(name, dir), reading(value), told, 'defineDocs({ docs: { … } })'])]),
    // a loader whose source its file does not tell reads nothing
    [guide + api, 'export const source = loader(own);\n', 'content/docs', ofDocs],
    // nor does one of two, or one whose source a spread can set, but a guess is not told there
    ...['{ source: NAME }', 'NAME, {}'].map((form) =>
      [guide + api, `import { api, guide } from '@/.source';\nexport const source = a ? ${['api', 'guide']
        .map((name) => `loader(${form.replace('NAME', name)})`).join(' : ')};\n`, 'not told', ofDocs]),
    [guide + api, reading('api, ...own'), 'not told', ofDocs],
    // one that reads a collection of its own file too
    [api, `import { defineDocs } from 'fumadocs-mdx/macro';\nimport { api } from '@/.source';\n${guide}${reading('b ? guide : api', '')}`,
      'not told', 'defineDocs({ docs: { … } })'],
  ]) {
    const found = siteOf({ 'source.config.ts': text, 'lib/source.ts': loader });
    eq([found.told.contentDir ? found.contentDir : 'not told', siteEdits(found, bare)[0].lines.find((l) => l.op === '@').text],
      [dir, place], `the docs collection that the loader reads: ${loader}, of ${text}`);
  }
  // its edits are there when it has them, not when another has
  const ready = docsOf('api', 'content/api').replace('schema: apiSchema', set.replace('withFortran()', 'applyMdxPreset(withFortran())'));
  eq(['api', 'guide'].map((name) => siteEdits(siteOf({ 'source.config.ts': guide + ready, 'lib/source.ts': reading(name,
    `import { ${name} } from '@/.source';`) }), bare)[0].done), [true, false], 'the edits of the collection that the loader reads');

  // a long file with many objects beside the loader's, and a template string that does not close
  const t0 = Date.now();
  eq([`\`${'${a}'.repeat(28)}`, 'export function of(page: Page) { return { url: page.url, title: page.data.title }; }\n'.repeat(2000)]
    .map((more) => siteOf({ 'lib/source.ts': "const own = () => ({ baseUrl: '/manual', source: b });\n"
      + `export const source = loader(own());\n${more}` }).docsRoute), Array(2).fill('/manual'), 'the route in a long file');
  ok(Date.now() - t0 < 2000, 'is read in linear time');

  // the macro API in lib/source.ts, beside a source.config.ts that sets the options of all collections, or defines one
  const macro = `import { defineDocs } from 'fumadocs-mdx/macro';\n${docsOf('docs', 'content/handbook')}`;
  const beside = siteOf({ 'lib/source.ts': macro, 'source.config.ts': `import { defineConfig } from 'fumadocs-mdx/config';\n${shared}` });
  eq([beside.api, beside.contentDir, ...siteEdits(beside, showing).slice(0, 2).map((e) => [e.file, e.about,
    ...e.lines.map((l) => `${l.op} ${l.text.trim()}`)])], ['macro', 'content/handbook', [
    'lib/source.ts', "the docs collection's page schema, and the loader's plugin",
    "+ import { fortranPageSchema } from 'fumadocs-fortran/mdx';", "+ import { fortranPlugin } from 'fumadocs-fortran/source';",
    '@ defineDocs({ docs: { … } })', ...wrapped('docs'), '@ loader({ … })', '+ plugins: [fortranPlugin()],',
  ], ['source.config.ts', 'the MDX options of all collections', "+ import { withFortran } from 'fumadocs-fortran/mdx';",
    "+ import remarkMath from 'remark-math';", "+ import rehypeKatex from 'rehype-katex';", ...given]],
  "the collection's schema in its own file, and its MDX options in source.config.ts, which has them");
  const early = siteOf({ 'lib/source.ts': macro, 'source.config.ts': config('withFortran()') });
  eq(siteEdits(early, showing).slice(0, 2).map((e) => e.lines.map((l) => `${l.op} ${l.text.trim()}`).filter((l) => !l.includes('{ fortran'))),
    [['@ defineDocs({ docs: { … } })', ...wrapped('docs'), '@ loader({ … })', '+ plugins: [fortranPlugin()],'],
      [...maths, '@ defineConfig({ … })', ...inCall('withFortran()', every)]],
    'and what a withFortran there lacks, in source.config.ts alone');
  applyEdit(path.join(beside.dir, 'source.config.ts'), siteEdits(beside, showing)[1].lines);
  ok(read(beside.dir, 'source.config.ts').endsWith(`defineConfig({\n  mdxOptions: withFortran({\n    math: { remarkMath, rehypeKatex },
    graphs: true,\n    remarkPlugins: [a],\n  }),\n});\n`) && siteEdits(beside, showing)[1].done,
  'applied, source.config.ts has its edits');
  // a blog's options there are not the docs', and those of the docs collection come before defineConfig's
  eq([[macro, each('blog', 'content/blog', preset)],
    [macro.replace('    schema', '    mdxOptions: applyMdxPreset(),\n    schema'), shared]]
    .map(([source, text]) => siteEdits(siteOf({ 'lib/source.ts': source, 'source.config.ts': text }), bare).slice(0, 2)
      .map((e) => [e.file, e.lines.findLast((l) => l.text.includes('mdxOptions'))?.text.trim()])), Array(2).fill([
    ['lib/source.ts', 'mdxOptions: applyMdxPreset(withFortran()),'], ['components/mdx.tsx', undefined]]),
  "the docs collection's, in lib/source.ts, where source.config.ts has a blog's alone, or defineConfig's beside its own");
  // whether they name a plugin: in their own lines, or in the file where these are a constant's; not in a comment
  const using = (own, before = '') => macro.replace('    schema', `${own}$&`).replace('export', `${before}$&`);
  const blogs = "const blog = defineCollections({ type: 'doc', mdxOptions: applyMdxPreset({ remarkPlugins: [a] }) });\n";
  eq([[using('    mdxOptions: applyMdxPreset({ remarkPlugins: [a] }),\n')],
    [using('    mdxOptions: mine,\n', 'const mine = { remarkPlugins: [a] };\n')],
    [using('    mdxOptions: applyMdxPreset({ remarkPlugins }),\n', 'const remarkPlugins = [a];\n')], [macro, shared],
    [using('    mdxOptions: applyMdxPreset(),\n', blogs), shared], [using('', blogs)], [using('    mdxOptions: { /* a */ },\n')]]
    .map(([source, text]) => docsName(siteOf({ 'lib/source.ts': source, ...(text ? { 'source.config.ts': text } : {}) }), 'a')),
  [true, true, true, true, false, false, false], "docsName: the docs collection's own options, or defineConfig's, not a blog's");
  // by way of the constants and functions that they name, and no others
  const naming = (value, before) => docsName(siteOf({ 'lib/source.ts': using(`    mdxOptions: applyMdxPreset(${value}),\n`,
    `${before}\n${blogs}`) }), 'a');
  const plugged = 'const list = [a];\nconst own = { remarkPlugins: list };\n';
  eq([['own', plugged], ['{ ...own }', plugged], ['{ preset: dev ? own : {} }', plugged], ['of()', `${plugged}function of() {\n  return own;\n}`],
    ['all.docs', `${plugged}const all = { blog: {}, docs: own };`], ['all', `${plugged}const all = { docs: own };`],
    ['all.docs', `${plugged}const all = { docs: {}, ...(dev && { docs: own }) };`], ['base.concat(own)', `${plugged}const base = [];`]]
    .map((args) => naming(...args)), Array(8).fill(true), 'docsName: named by another');
  eq([['own', 'const own = { remarkPlugins: [] };'], ['all.docs', `${plugged}const all = { blog: own, docs: {} };`],
    ['{ own: [] }', plugged], ['b.own', plugged], ['b.b.own', plugged], ['(own) => own', plugged], ['own', "import { own } from './own';"],
    ['own', `const own = { a: true, more: [own, next] };\nconst next = [own];`], ['own', '// const own = [a];'],
    ['own', 'for (const own of [a]) b();']]
    .map((args) => naming(...args)), Array(10).fill(false), 'docsName: not named by those');
  eq([['', 'mdxOptions: applyMdxPreset({ remarkPlugins: [a] }), ...more'], ['', '...more']].map(([before, own]) => docsName(siteOf({
    'source.config.ts': `${before}export const docs = defineDocs({ docs: { ${own} } });\n${blogs}` }), 'a')), [false, false],
  'docsName: a spread that can set them');
  const many = Array.from({ length: 40 }, (_, k) => `const x${k} = [x${k + 1}, x${k + 1}];\n`).join('');
  const from = Date.now();
  eq(naming('x0', many), false, 'constants that name others twice');
  ok(Date.now() - from < 2000, 'are read once each');
  eq([docsOf('docs', 'content/docs'), `// ${docsOf('docs', 'content/docs').replace(/\n(?=.)/g, '\n// ')}`,
    each('blog', 'content/blog', '')].map((text) => siteOf({ 'lib/source.ts': macro, 'source.config.ts': text }))
    .map((r) => [r.api, r.mdxFile, r.contentDir]),
  [['config', 'source.config.ts', 'content/docs'], ...Array(2).fill(['macro', 'lib/source.ts', 'content/handbook'])],
  'a source.config.ts is the file where it defines the docs, not where it does in a comment, nor where it has the blog alone');
  // where both files have collections: those that the loader reads, content/docs before other folders, defineDocs before
  // defineCollections, and of two alike those beside the loader
  const inMacro = (...own) => ["import { defineCollections, defineDocs } from 'fumadocs-mdx/macro';\n", ...own].join('');
  for (const [source, text, file, dir] of [
    [inMacro(docsOf('docs', 'content/docs')), docsOf('blog', 'content/blog'), 'lib/source.ts', 'content/docs'],
    [inMacro(docsOf('docs', 'content/docs')), docsOf('docs', 'content/docs'), 'lib/source.ts', 'content/docs'],
    [inMacro(docsOf('docs', 'content/handbook')), docsOf('blog', 'content/blog'), 'lib/source.ts', 'content/handbook'],
    [inMacro(docsOf('blog', 'content/blog')), each('docs', 'content/docs', ''), 'source.config.ts', 'content/docs'],
    [inMacro(each('blog', 'content/blog', '')), docsOf('docs', 'content/handbook'), 'source.config.ts', 'content/handbook'],
    [inMacro(each('docs', 'content/docs', '')), each('blog', 'content/blog', ''), 'lib/source.ts', 'content/docs'],
    [inMacro(each('docs', 'content/handbook', '')), shared, 'lib/source.ts', 'content/handbook'],
    [inMacro(), shared, 'lib/source.ts', 'content/docs'],
    [inMacro(), docsOf('docs', 'content/handbook'), 'source.config.ts', 'content/handbook'],
    [inMacro(each('blog', 'content/blog', '')), docsOf('docs', 'content/handbook').replace('defineDocs', '$&<Config>'),
      'source.config.ts', 'content/handbook'],
    [inMacro(), each('docs', 'content/handbook', ''), 'source.config.ts', 'content/handbook'],
    [inMacro(docsOf('blog', 'content/docs'), reading('docs', "import { docs } from '@/.source';")), docsOf('docs', 'content/handbook'),
      'source.config.ts', 'content/handbook'],
    [inMacro(docsOf('docs', 'content/docs'), reading('own', "import { docs as own } from '@/.source';")),
      docsOf('docs', 'content/handbook'), 'source.config.ts', 'content/handbook'],
    [inMacro(docsOf('own', 'content/handbook'), reading('own', '')), docsOf('docs', 'content/docs'), 'lib/source.ts', 'content/handbook'],
    [inMacro(docsOf('docs', 'content/docs'), reading('multiple({ api, guide })', "import { api, guide } from '@/.source';")),
      docsOf('api', 'content/api') + docsOf('guide', 'content/guide'), 'source.config.ts', 'content/docs'],
    [inMacro(docsOf('guide', 'content/docs'), docsOf('own', 'content/handbook'), reading('own', '')), shared, 'lib/source.ts',
      'content/handbook'],
    // a defineCollections that the loader reads before the defineDocs of another
    [inMacro(docsOf('blog', 'content/blog'), each('docs', 'content/handbook', ''), reading('docs', '')), shared, 'lib/source.ts',
      'content/handbook'],
    // and the defineDocs where the loader reads both
    [inMacro(docsOf('docs', 'content/handbook'), each('blog', 'content/blog', ''), reading('multiple({ docs, blog })', '')), shared,
      'lib/source.ts', 'content/handbook'],
    [inMacro(), docsOf('blog', 'content/docs') + each('own', 'content/handbook', '') + reading('own'), 'source.config.ts', 'content/docs'],
  ]) {
    const found = siteOf({ 'lib/source.ts': source, 'source.config.ts': text });
    eq([found.mdxFile, found.contentDir], [file, dir], `the file that has the docs: ${source}, and in source.config.ts ${text}`);
  }
  // the docs in a module that the loader's file imports them from, whatever collections that and source.config.ts have
  const own = "import { docs } from './collections';";
  const collections = inMacro(docsOf('blog', 'content/blog'), docsOf('docs', 'content/handbook'));
  const inModule = (text) => reading('docs.toFumadocsSource()', text);
  const typeDoc = (name, dir) => `const ${name} = defineCollections({ type: 'doc', dir: '${dir}' });\n`;
  for (const [files, file, dir] of [
    [{ 'lib/collections.ts': collections, 'lib/source.ts': inModule(own) }, 'lib/collections.ts', 'content/handbook'],
    [{ 'lib/collections.ts': inMacro(docsOf('guide', 'content/handbook')), 'lib/source.ts':
      inModule("import { guide as docs } from '@/lib/collections';") }, 'lib/collections.ts', 'content/handbook'],
    [{ 'src/lib/source.ts': inModule("import { docs } from '../content';"), 'src/content/index.ts': collections },
      'src/content/index.ts', 'content/handbook'],
    [{ 'lib/collections.ts': collections, 'lib/source.ts': inMacro(docsOf('blog', 'content/docs'), inModule(own)) },
      'lib/collections.ts', 'content/handbook'],
    [{ 'lib/collections.ts': collections, 'lib/source.ts': inModule(own), 'source.config.ts': shared }, 'lib/collections.ts',
      'content/handbook'],
    [{ 'lib/collections.ts': collections, 'lib/source.ts': inModule(own), 'source.config.ts': docsOf('docs', 'content/docs') },
      'lib/collections.ts', 'content/handbook'],
    // two of one module, and one where a spread can give the loader another source
    [{ 'lib/collections.ts': collections, 'lib/source.ts': reading('multiple({ blog, docs })', "import { blog, docs } from './collections';") },
      'lib/collections.ts', 'not told'],
    [{ 'lib/collections.ts': inMacro(docsOf('docs', 'content/handbook')), 'lib/source.ts': reading('docs, ...more', own) },
      'lib/collections.ts', 'content/handbook'],
    // but what init cannot tell: a module that it does not find, or without the macro API; the loader's of two sources;
    // one of two modules; and the other of two with that name
    ...[{}, { 'lib/collections.ts': "export * from './docs';\n", 'lib/docs.ts': collections },
      { 'lib/collections.ts': "// import { defineDocs } from 'fumadocs-mdx/macro';\nexport const docs = cms();\n" }]
      .map((files) => [{ 'lib/source.ts': inModule(own), ...files }, null, 'not told']),
    [{ 'lib/collections.ts': collections, 'lib/source.ts': `${inMacro(docsOf('blog', 'content/blog'))}${own}\n${
      reading('multiple({ blog, docs })', '')}` }, 'lib/source.ts', 'not told'],
    [{ 'lib/a.ts': inMacro(docsOf('a', 'content/a')), 'lib/b.ts': inMacro(docsOf('b', 'content/b')), 'lib/source.ts':
      reading('multiple({ a, b })', "import { a } from './a';\nimport { b } from './b';") }, null, 'not told'],
    [{ 'lib/blog.ts': collections, 'lib/source.ts': inModule("import { docs } from './cms';\nimport { docs as blog } from './blog';") },
      null, 'not told'],
    // a module that has a blog's collection alone, and the docs from another module; one that exports several by other
    // names, or what it makes of them
    ...["export { docs } from './docs';\n", "export * from './docs';\n", "import { docs } from './docs';\nexport { docs };\n",
      "import { cms } from './cms';\nexport const docs = cms();\n"].map((docs) => [{ 'lib/source.ts': inModule(own),
      'lib/collections/index.ts': docs + inMacro(docsOf('blog', 'content/blog')), 'lib/collections/docs.ts': collections }, null,
    'not told']),
    ...[['docs', 'export { docs as blog, guide as docs };\n'], ['blog', 'export const docs = guide.toFumadocsSource();\n'],
      ['blog', 'export function docs() {\n  return guide;\n}\n'], ['blog', 'export { blog, guide as docs };\n'],
      ['docs', 'export default guide;\n', "import { default as docs } from './collections';"]].map(([blog, end, text = own]) => [{
      'lib/collections.ts': inMacro(docsOf(blog, 'content/blog'), docsOf('guide', 'content/handbook')).replaceAll('export ', '') + end,
      'lib/source.ts': inModule(text) }, 'lib/collections.ts', 'content/handbook']),
    // React Router's template has its @/ in app/
    [{ 'app/lib/collections.ts': collections, 'app/lib/source.ts': inModule("import { docs } from '@/lib/collections';") },
      'app/lib/collections.ts', 'content/handbook'],
    // a source.config.ts that only sets options for all collections has none of the docs'
    ...['', "import docs from './collections';", "import { docs } from 'our-docs';"].map((text) => [{ 'source.config.ts': shared,
      'lib/source.ts': text ? inModule(text) : 'export const source = make();\n' }, null, 'not told']),
    // of the loader's own file, a collection that it does not read, as a blog's beside docs from elsewhere, or beside a
    // member with its name; one alone where it does not tell what it reads
    [{ 'lib/source.ts': inMacro(docsOf('blog', 'content/blog'), reading('cms', "import { cms } from './cms';")) }, 'lib/source.ts',
      'not told'],
    [{ 'lib/source.ts': inMacro(docsOf('docs', 'content/blog'), reading('a.docs', "import * as a from './a';")) }, 'lib/source.ts',
      'not told'],
    [{ 'lib/source.ts': inMacro(docsOf('docs', 'content/blog'), docsOf('manual', 'content/docs'),
      reading('more', "import { docs as more } from './more';")) }, 'lib/source.ts', 'not told'],
    [{ 'lib/source.ts': inMacro(docsOf('docs', 'content/docs'), reading('cms', "import { cms } from './cms';")) }, 'lib/source.ts',
      'content/docs'],
    // where a function of the site's own makes the loader: a defineDocs, or a collection with the docs' name or folder
    ...[[docsOf('own', 'content/handbook'), 'content/handbook'], [typeDoc('docs', 'content/own'), 'content/own'],
      [typeDoc('own', 'content/docs'), 'content/docs'], [typeDoc('blog', 'content/blog'), 'not told']]
      .map(([one, dir]) => [{ 'lib/source.ts': inMacro(one, 'export const source = make(all);\n') }, 'lib/source.ts', dir]),
    // where another loader or a spread can give another source, one that the loader names, and no other
    ...[['own', 'content/handbook'], ['cms', 'not told']].flatMap(([name, dir]) => [', ...more', ' })\n  ?? loader({ source: b']
      .flatMap((end) => [docsOf, typeDoc].map((of) => [{ 'lib/source.ts': inMacro(of('own', 'content/handbook'),
        reading(name + end, '')) }, 'lib/source.ts', dir]))),
    [{ 'lib/source.ts': inMacro(reading("defineDocs({ dir: 'content/handbook' }).toFumadocsSource()", '')) }, 'lib/source.ts',
      'content/handbook'],
  ]) {
    const found = siteOf(files);
    eq([found.api, found.mdxFile, found.told.contentDir ? found.contentDir : 'not told'], [file && 'macro', file, dir],
      `the file that has the docs: ${JSON.stringify(files)}`);
  }
  // a loader that reads a collection of source.config.ts and one of a module: a guess
  const mixed = siteOf({ 'source.config.ts': docsOf('docs', 'content/docs'), 'lib/collections.ts': inMacro(docsOf('guide', 'content/guide')),
    'lib/source.ts': reading('multiple({ docs, guide })', "import { docs } from '@/.source';\nimport { guide } from './collections';") });
  eq([mixed.mdxFile, mixed.contentDir, mixed.told.contentDir], ['source.config.ts', 'content/docs', false],
    'the docs of a loader that reads both a source.config.ts and a module');
  eq(siteEdits(siteOf({ 'source.config.ts': shared, 'lib/source.ts': inModule("import docs from './collections';") }), bare)
    .slice(0, 3).map((e) => [e.file, e.about]), [[null, 'the docs collection, in a file that init does not find: its page schema'],
    ['lib/source.ts', "the loader's plugin"], ['source.config.ts', 'the MDX options of all collections']],
  'the edits of a site whose docs init does not find, beside a source.config.ts with options');
  const elsewhere = siteOf({ 'lib/collections.ts': collections.replace('    schema: docs',
    '    mdxOptions: applyMdxPreset({ of: [a] }),\n$&'),
  'lib/source.ts': `${own}\n${loaderOf('source', '/docs', `  source: docs.toFumadocsSource(),\n${plugins}`)}` });
  eq([docsName(elsewhere, 'a'), ...siteEdits(elsewhere, bare).slice(0, 2).map((e) => [e.file, e.about,
    ...e.lines.map((l) => `${l.op} ${l.text.trim()}`)])], [true, ['lib/collections.ts', "the docs collection's page schema and MDX options",
    "+ import { fortranPageSchema, withFortran } from 'fumadocs-fortran/mdx';", "@ defineDocs({ dir: 'content/handbook', docs: { … } })",
    '- mdxOptions: applyMdxPreset({ of: [a] }),', '+ mdxOptions: applyMdxPreset(withFortran({ of: [a] })),', ...wrapped('docs')],
  ['lib/source.ts', "the loader's plugin", "+ import { fortranPlugin } from 'fumadocs-fortran/source';", '@ loader({ … })', ...after]],
  'the edits of a collection in a module, in its file');
  for (const e of siteEdits(elsewhere, bare).slice(0, 2)) applyEdit(path.join(elsewhere.dir, e.file), e.lines);
  eq(siteEdits(elsewhere, bare).slice(0, 2).map((e) => e.done), [true, true], 'and the site has them once they are applied');
  // a site with neither file: those of Fumadocs' template, which has both in lib/source.ts with Fumadocs MDX 16
  eq(['15.6.3', '16.1.7', '^16.1.7', 'latest'].map((version) => siteEdits(siteOf({ 'package.json':
    JSON.stringify({ dependencies: { 'fumadocs-mdx': version } }) }), bare).slice(0, 2).map((e) => [e.file, e.missing])),
  [[['source.config.ts', true], ['lib/source.ts', true]], ...Array(3).fill([['lib/source.ts', true], ['components/mdx.tsx', true]])],
  'the files that the edits name in a site with neither');
  // the files of the templates for other frameworks: React Router's, TanStack Start's and Waku's
  for (const [own, ...files] of [
    ["before import './app.css';", 'app/lib/source.ts', 'app/components/mdx.tsx', 'app/app.css', 'app/root.tsx'],
    [null, 'src/lib/source.ts', 'src/components/mdx.tsx', 'src/styles/app.css', 'src/routes/__root.tsx'],
    ["before import '@/styles/globals.css';", 'src/lib/source.ts', 'src/components/mdx.tsx', 'src/styles/globals.css',
      'src/pages/_root.tsx']]) {
    const [source, components, sheet, root] = files;
    const found = siteOf({ [source]: macro, [components]: '...defaultMdxComponents,\n', [sheet]: "@import 'tailwindcss';\n",
      [root]: own ? `${own.slice(7)}\n` : "import appCss from '@/styles/app.css?url';\n" });
    const edits = siteEdits(found, showing);
    eq([found.api, found.contentDir, ...edits.map((e) => e.file)], ['macro', 'content/handbook', ...files],
      `the files of a site with ${sheet}`);
    eq(edits.at(-1).lines.map((l) => l.text), [own, "import 'katex/dist/katex.css';"].filter(Boolean),
      `KaTeX's stylesheet in ${root}`);
  }
  // TanStack Start's prerendering writes a page again for each link to one of its entries, and can leave it empty
  const filter = "filter: ({ path }) => !path.includes('#')";
  const unsure = `note init cannot tell tanstackStart's prerender from this file: give it ${filter} unless it has one`;
  const startOf = (options, dependencies = { '@tanstack/react-start': '1.170.0' }) => siteEdits(siteOf({ 'package.json':
    JSON.stringify({ dependencies: { 'fumadocs-mdx': '16.1.7', ...dependencies } }), 'vite.config.ts':
    `export default defineConfig({\n  plugins: [\n    fumadocsMdx(),\n    tanstackStart(${options}),\n  ],\n});\n` }), bare)
    .filter((e) => e.file === 'vite.config.ts').map((e) => [e.done, ...e.lines.map((l) => `${l.op} ${l.text}`)]);
  for (const [options, ...lines] of [
    ['{\n      prerender: {\n        enabled: true,\n      },\n    }', '@ tanstackStart({ prerender: { … } })', `+         ${filter},`],
    ['{\n      spa: {\n        enabled: true,\n        prerender: { crawlLinks: true },\n      },\n    }', '@ tanstackStart({ … })',
      `+       prerender: { ${filter} },`],
    ["{ prerender: { enabled: true, filter: ({ path }) => path !== '/og' } }",
      "note have prerender's filter leave out a path with a #: !path.includes('#')"],
    ...['options', '{ ...options }', '{ prerender }', '{ prerender: own }', '{ prerender: { ...own } }', '{ ...own, spa: { enabled: true } }']
      .map((own) => [own, unsure]),
    // a site that has one
    [`{ prerender: { enabled: true, ${filter} } }`],
    ['{ prerender: { enabled: true, filter: (page) => !/#/.test(page.path) } }'],
  ]) eq(startOf(options), [[!lines.length, ...lines]], `the prerendering of tanstackStart(${options})`);
  eq([startOf(''), startOf('{ router: {} }'), startOf('{ prerender: {} }', {})], [[], [], []],
    'a TanStack Start site that prerenders nothing, and one of another framework');
  for (const file of ['app', 'src/app'].flatMap((dir) => ['lang', 'locale'].map((name) => `${dir}/[${name}]/layout.tsx`))) {
    const edit = siteEdits(siteOf({ [file]: "import '../global.css';\n" }), showing).at(-1);
    eq([edit.file, edit.missing, edit.lines[0].text], [file, false, "before import '../global.css';"],
      `and in the root layout of a site with languages, ${file}`);
  }
  eq(siteEdits(siteOf({ 'lib/source.ts': inMacro(guide, docsOf('own', 'content/handbook'), reading('own', '')) }), bare)[0].lines
    .find((l) => l.op === '@').text, "defineDocs({ dir: 'content/handbook', docs: { … } })", 'the edits of one that its own loader reads');
  // what a comment in the other files names is not there
  const other = siteOf({ 'components/mdx.tsx': '// fortranComponents, Mermaid\n',
    'app/global.css': "/*\n@import 'fumadocs-fortran/style.css';\n*/\n", 'app/layout.tsx': "// import 'katex/dist/katex.css';\n" });
  eq(siteEdits(other, showing).slice(2).map((e) => [e.file, e.done, e.missing]),
    ['components/mdx.tsx', 'app/global.css', 'app/layout.tsx'].map((file) => [file, false, false]),
    'names in the comments of the components, the stylesheet and the layout');
  const quoted = siteOf({ 'app/global.css': "@import 'a.css'; /* the site's\n@import 'b.css';\n*/\n" });
  eq(siteEdits(quoted, bare)[3].lines[0].text, "after @import 'a.css';", 'an apostrophe in a comment of the stylesheet');
  // the glob of an @source opens no comment that hides the lines up to the next one
  const css = ['tailwindcss', 'fumadocs-ui/css/preset.css', 'fumadocs-fortran/style.css'].map((name) => `@import '${name}';\n`);
  for (const glob of ["@source '../dist/*.js';\n", '@source "../content/**";\n']) {
    eq([[css[0], css[1], glob, css[2]], [css[0], glob, css[1]]].map((lines) => siteEdits(siteOf({
      'app/global.css': `${lines.join('')}\n/* our colours */\n:root {}\n` }), bare)[3].lines.map((l) => l.text)),
    [[], [`after ${css[1].trim()}`, css[2].trim()]], `the import that the stylesheet has, and the place of one it lacks: ${glob}`);
  }

  /** Applies a file's edits as init prints them: imports after the last import, `-` replaced by the `+` after it, `+`
   * after the line of an `@ after`, before that of an `@ before`, else after the last line changed or added. */
  function applyEdit(file, lines) {
    const text = fs.readFileSync(file, 'utf8').split('\n');
    let at = -1;
    let before = false;
    let i = 0;
    for (; i < lines.length && lines[i].op === '+'; i++) {
      const last = text.reduce((n, l, k) => (/^(?:import|@import)\b/.test(l) ? k : n), -1);
      text.splice(last + 1, 0, lines[i].text);
    }
    for (; i < lines.length; i++) {
      const l = lines[i];
      if (l.op === '@') {
        const m = /^(after|before) (.*)$/.exec(l.text);
        at = m ? text.findIndex((t) => t.trim() === m[2]) : at;
        before = m?.[1] === 'before';
        if (!m && l.text.startsWith('getMDXComponents')) at = text.findIndex((t) => /^\s*\.\.\.default/.test(t));
      } else if (l.op === '-') {
        // a run of them is a run of the file's lines
        at = lines[i - 1].op === '-' ? at + 1 : text.indexOf(l.text);
        if (text[at] !== l.text) throw new Error(`${file} has no such line there: ${l.text}`);
        text.splice(at, 1);
        at -= 1;
        before = false;
      } else if (l.op === '+') {
        text.splice(before ? at : at + 1, 0, l.text);
        at += 1;
      }
    }
    fs.writeFileSync(file, text.join('\n'));
  }
}
