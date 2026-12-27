// check (src/cli/check.js, SPEC §2.5): the generated files against what the sources give, in a copy of
// test/fixtures/check/project: a clean folder; one edited, one missing and one stale file, exit 1; the first 20 named;
// --strict and strict: true; no comparison in prebuild mode; FORD's pages and media (test/fixtures/pages), whose copied
// files are compared as bytes; and --render, which compiles and renders each page with @mdx-js/mdx, React and
// remark-gfm from the site's folder, so that a page with broken MDX is exit 1 and a package missing is exit 2 (skipped
// with one line where those packages cannot be found from the fixture's site folder, as the package does not depend on
// them). Also drift(), holdsMaths(), bodyOf(), failureText() and siteFolder().
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { main } from '../src/cli/index.js';
import { MANIFEST } from '../src/emit/generate.js';
import { drift } from '../src/check/drift.js';
import { RenderSetupError, bodyOf, failureText, holdsMaths, loadRenderer, siteFolder } from '../src/check/render.js';

export default async function ({ ok, eq, here, out }) {
  const fixture = path.join(here, 'fixtures', 'check', 'project');
  const API = 'site/content/docs/api';
  let n = 0;
  // a copy of the fixture, with `files` added or replaced, under a repository root of its own (a .git folder), so that
  // the config file is found there and no further up
  const project = (files = {}) => {
    const dir = path.join(out, 'check', `p${++n}`);
    fs.cpSync(fixture, dir, { recursive: true });
    fs.mkdirSync(path.join(dir, '.git'), { recursive: true });
    for (const [name, text] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
      fs.writeFileSync(path.join(dir, name), text);
    }
    return dir;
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
  const api = (dir, name = '') => path.join(dir, API, name);
  const config = (obj) => `/** @type {import('fumadocs-fortran').Config} */\nexport default ${JSON.stringify(obj)};\n`;
  const SETTINGS = { sources: { dirs: ['src'] }, output: { dir: API, baseUrl: '/docs/api' } };
  // every file under a folder, with its text: what a run may have changed
  const snapshot = (dir) => fs.readdirSync(dir, { recursive: true }).sort().map((f) => {
    const p = path.join(dir, f);
    return [f, fs.statSync(p).isFile() ? fs.readFileSync(p, 'utf8') : null];
  });
  const head = (k) => `fumadocs-fortran: ${k} ${k === 1 ? 'file differs' : 'files differ'} from what generate would `
    + 'write with these options; run it, and commit what it writes:\n';

  // ---- a clean folder: what generate wrote is what check builds
  const clean = project();
  const gen = await run(clean, 'generate');
  ok(gen.code === 0 && gen.stderr === '', `the fixture generates without a diagnostic: ${gen.stderr}`);
  const listed = JSON.parse(fs.readFileSync(api(clean, MANIFEST), 'utf8')).files;
  eq(listed, ['index.mdx', 'kinds.mdx', 'meta.json', 'solver.mdx'], "the fixture's files, as its manifest lists them");
  const before = snapshot(clean);
  const c = await run(clean, 'check');
  eq([c.code, c.stderr], [0, ''], 'a clean folder: exit 0, nothing on standard error');
  ok(/^5 files checked \(0 changed, 0 missing, 0 stale\) from 2 sources in \d+ ms\n$/.test(c.stdout),
    `a clean folder: the files counted with the manifest, and no drift: ${c.stdout}`);
  eq(snapshot(clean), before, 'check writes nothing');
  const flat = await run(clean, 'check', 'src', '-o', API, '--base-url', '/docs/api');
  eq([flat.code, flat.stdout.split(' from ')[0]], [0, '5 files checked (0 changed, 0 missing, 0 stale)'],
    'the options on the command line, as generate takes them: the paths, -o and --base-url');
  const other = await run(clean, 'check', '--title', 'Another title');
  eq([other.code, other.stderr], [1, `${head(2)}  changed ${API}/index.mdx\n  changed ${API}/meta.json\n`],
    'an option generate was not given: the files it changes, the overview and the sidebar, are drift');

  // ---- one edited, one missing and one stale file; and a file the old manifest lists that is gone already
  const d = project();
  await run(d, 'generate');
  fs.appendFileSync(api(d, 'solver.mdx'), '\nEdited by hand.\n');
  fs.rmSync(api(d, 'kinds.mdx'));
  const old = JSON.parse(fs.readFileSync(api(d, MANIFEST), 'utf8'));
  fs.writeFileSync(api(d, MANIFEST), `${JSON.stringify({ ...old, files: [...old.files, 'gone.mdx', 'old.mdx'] }, null, 2)}\n`);
  fs.writeFileSync(api(d, 'old.mdx'), '---\ntitle: "old"\n---\n\n{/* Generated by fumadocs-fortran. Do not edit. */}\n');
  const kept = snapshot(d);
  const r = await run(d, 'check');
  eq(r.code, 1, 'drift: exit 1');
  ok(/^5 files checked \(2 changed, 1 missing, 1 stale\) from 2 sources in \d+ ms\n$/.test(r.stdout),
    `drift counted on standard output: ${r.stdout}`);
  eq(r.stderr, `${head(4)}  changed ${API}/solver.mdx\n  changed ${API}/${MANIFEST}\n  missing ${API}/kinds.mdx\n`
    + `  stale   ${API}/old.mdx\n`, 'each file named: the page edited and the manifest changed, the page missing, the '
    + 'page the old manifest lists and the new one does not (not one that is gone already)');
  eq(snapshot(d), kept, 'check changes none of them');
  eq(drift(new Map([[`${API}/solver.mdx`, 'x']]), { root: d }), { changed: [`${API}/solver.mdx`], missing: [], stale: [] },
    'drift(): no manifest among the files, no stale file');

  // a real stale page: its source deleted, so that the overview, the sidebar and the manifest change with it
  const gone = project();
  await run(gone, 'generate');
  fs.rmSync(path.join(gone, 'src', 'kinds.f90'));
  const rs = await run(gone, 'check');
  ok(rs.code === 1 && /\(\d+ changed, 0 missing, 1 stale\) from 1 source /.test(rs.stdout)
    && rs.stderr.includes(`\n  stale   ${API}/kinds.mdx\n`) && rs.stderr.includes(`\n  changed ${API}/index.mdx\n`),
  `a module whose source is gone: its page stale, the overview changed: ${rs.stdout}${rs.stderr}`);

  // the first 20 named, the rest counted
  const many = project();
  await run(many, 'generate');
  const names = Array.from({ length: 22 }, (_, i) => `extra${String(i).padStart(2, '0')}.mdx`);
  const m0 = JSON.parse(fs.readFileSync(api(many, MANIFEST), 'utf8'));
  fs.writeFileSync(api(many, MANIFEST), JSON.stringify({ ...m0, files: [...m0.files, ...names] }));
  for (const x of names) fs.writeFileSync(api(many, x), 'stale\n');
  const rm = await run(many, 'check');
  const lines = rm.stderr.split('\n');
  eq([rm.code, lines[0], lines.length], [1, head(23).trimEnd(), 23], 'the first 20 named, a line for the rest');
  eq([lines[1], lines[2], lines[20], lines[21]], [`  changed ${API}/${MANIFEST}`, `  stale   ${API}/extra00.mdx`,
    `  stale   ${API}/extra18.mdx`, '  … and 3 more'], 'the changed first, then the missing and the stale');

  // ---- drift(): line endings, something that is no file, a missing folder on the way
  {
    const dir = path.join(out, 'check', 'drift');
    fs.mkdirSync(path.join(dir, 'folder.mdx'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'crlf.mdx'), 'a\r\nb\r\n');
    fs.writeFileSync(path.join(dir, 'file'), 'x');
    const files = new Map([['crlf.mdx', 'a\nb\n'], ['folder.mdx', 'x'], ['file/inside.mdx', 'x'], ['no/where.mdx', 'x']]);
    eq(drift(files, { root: dir }), { changed: ['folder.mdx'], missing: ['file/inside.mdx', 'no/where.mdx'], stale: [] },
      'drift(): \\r\\n line endings are no drift (git\'s autocrlf); a folder where a page goes is changed; a page '
      + 'whose folder is a file, or is not there, is missing');
  }

  // ---- FORD's pages and media (src/emit/guides.js): the files copied as they are, compared as bytes
  {
    const dir = path.join(out, 'check', 'pages');
    fs.rmSync(dir, { recursive: true, force: true });
    fs.cpSync(path.join(here, 'fixtures', 'pages'), dir, { recursive: true });
    fs.mkdirSync(path.join(dir, '.git'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'fumadocs-fortran.config.mjs'),
      config({ ...SETTINGS, pages: { dir: 'doc', media: 'doc/media' } }));
    const LOGO = 'content/docs/guide/logo.png';
    const BANNER = `${API}/media/banner.png`;
    eq((await run(dir, 'generate')).code, 0, 'FORD\'s pages and media: generated');
    const pc = await run(dir, 'check');
    ok(pc.code === 0 && /^\d+ files checked \(0 changed, 0 missing, 0 stale\) /.test(pc.stdout),
      `FORD's pages and media: no drift after generate, the copied files compared as bytes: ${pc.stdout}${pc.stderr}`);
    const logo = fs.readFileSync(path.join(dir, LOGO));
    logo[logo.length - 1] ^= 1;
    fs.writeFileSync(path.join(dir, LOGO), logo);
    fs.rmSync(path.join(dir, BANNER));
    const pd = await run(dir, 'check');
    ok(pd.code === 1 && /^\d+ files checked \(1 changed, 1 missing, 0 stale\) /.test(pd.stdout)
      && pd.stderr.startsWith(`${head(2)}  changed ${LOGO}\n  missing ${BANNER}\n`),
    `a copied file with a byte changed, and a media file removed: ${pd.stdout}${pd.stderr}`);
    eq(drift(new Map([[LOGO, new Uint8Array(logo)], [BANNER, new Uint8Array([1])], ['doc', new Uint8Array([1])]]),
      { root: dir }), { changed: ['doc'], missing: [BANNER], stale: [] },
    'drift(): bytes equal to the file\'s are no drift; a folder where a copied file goes is changed');
  }

  // ---- diagnostics as generate prints them; --strict and strict: true make a warning exit 1
  const WARNS = { ...SETTINGS, sources: { dirs: ['src', 'missing'] } };
  const w = project({ 'fumadocs-fortran.config.mjs': config(WARNS) });
  const wg = await run(w, 'generate');
  eq([wg.code, wg.stderr], [0, 'missing: warning: no such file or folder [no-sources]\n'],
    'a path to read that is not there: a warning');
  const wc = await run(w, 'check');
  eq([wc.code, wc.stderr], [0, wg.stderr], 'a warning: printed as generate prints it, exit 0');
  ok(/ from 2 sources in \d+ ms; 1 diagnostic\n$/.test(wc.stdout), `the diagnostics counted: ${wc.stdout}`);
  eq([(await run(w, 'check', '--strict')).code], [1], '--strict: a warning is exit 1');
  fs.writeFileSync(path.join(w, 'fumadocs-fortran.config.mjs'), config({ ...WARNS, strict: true }));
  eq((await run(w, 'check')).code, 1, 'strict: true in the config file, the same');

  // ---- prebuild mode: nothing compared, nothing written
  const pre = project({ 'fumadocs-fortran.config.mjs': config({ ...SETTINGS, output: { ...SETTINGS.output, mode: 'prebuild' } }) });
  const rp = await run(pre, 'check');
  ok(rp.code === 0 && rp.stderr === ''
    && /^5 files built \(prebuild mode: not compared with the disk\) from 2 sources in \d+ ms\n$/.test(rp.stdout)
    && !fs.existsSync(api(pre)), `prebuild mode: the files built, not compared, none written: ${rp.stdout}`);

  // ---- the parts of --render that need no package
  eq(bodyOf('---\ntitle: "x"\nfortran:\n  kind: "module"\n---\n\nBody {x}\n'), '\n\n\n\n\n\nBody {x}\n',
    'bodyOf(): the front matter as blank lines, so that a line in the body is its line in the file');
  eq(bodyOf('No front matter.\n---\n'), 'No front matter.\n---\n', 'bodyOf(): a page without front matter');
  const maths = {
    'inline maths': ['It solves $A x = b$.', true],
    'display maths': ['$$\nx^2\n$$', true],
    'an escaped dollar': ['It costs \\$5, or \\$6.', false],
    'an escaped backslash, then maths': ['a \\\\$x$', true],
    'fenced code': ['```f90\n!$omp parallel\nx = 1 ! $x$\n```\n\n~~~~\n$y$\n~~~~', false],
    'fenced code, then maths, with \\r\\n line endings': ['```f90\r\n!$omp parallel\r\n```\r\n\r\nIt is $x$.\r\n', true],
    "code on a list marker's line": ['- ```f90\n  !$omp parallel\n  ```\n1. ~~~\n   $y$\n   ~~~', false],
    "code on a list marker's line, then maths": ['- ```f90\n  x = 1\n  ```\n\nIt is $x$.', true],
    'inline code': ['Write `$x$` or ``a ` $b$``.', false],
    'inline code, then maths': ['Write ``a`b`` for $x$.', true],
    'two code spans, each with a dollar': ['The marks `$` and `b$` are code.', false],
    'a JSX attribute': ['<FortranArg name="c" decl="character :: c = \'$\'" />\n<FortranRef title="$x">y</FortranRef>', false],
    'the front matter': ['---\ntitle: "$x$"\n---\n\nNo maths.', false],
  };
  for (const [what, [text, want]] of Object.entries(maths)) eq(holdsMaths(text), want, `holdsMaths(): ${what}`);
  ok(holdsMaths(fs.readFileSync(api(clean, 'solver.mdx'), 'utf8')) && !holdsMaths(fs.readFileSync(api(clean, 'kinds.mdx'), 'utf8')),
    "holdsMaths(): solver's page has maths, kinds' none (the \\( A \\) in its source block is code)");
  const place = Object.assign(new Error('Could not parse expression with acorn'),
    { name: '12:5', reason: 'Could not parse expression with acorn', line: 12, column: 5, cause: new Error('Unexpected token\nmore') });
  eq([failureText(place), failureText(new ReferenceError('x is not defined')),
    failureText(new Error('Expected component `Foo` to be defined: you likely forgot to import, pass, or provide it.\nmore')),
    failureText('text')],
  [':12:5: Could not parse expression with acorn (Unexpected token)', ': ReferenceError: x is not defined',
    ': Expected component `Foo` to be defined: you likely forgot to import, pass, or provide it.', ': text'],
  "failureText(): the place, the kind unless a plain Error's, the first line, and the cause's in brackets");
  eq([siteFolder(api(clean)), siteFolder(path.join(clean, 'site', 'not', 'yet'))], [path.join(clean, 'site'),
    path.join(clean, 'site')], 'siteFolder(): the nearest folder with a package.json above the output folder, which '
    + 'need not exist');

  // ---- --render: where @mdx-js/mdx, React and remark-gfm can be found from the fixture's site folder
  const need = createRequire(path.join(clean, 'site', 'package.json'));
  const can = (spec) => {
    try {
      need.resolve(spec);
      return true;
    } catch {
      return false;
    }
  };
  if (!['@mdx-js/mdx', 'remark-gfm', 'react', 'react-dom/server'].every(can)) {
    console.log("check --render checks skipped: @mdx-js/mdx, remark-gfm or React cannot be found from the fixture's site "
      + 'folder');
    return;
  }
  const rr = await run(clean, 'check', '--render');
  eq([rr.code, rr.stderr], [0, ''], `--render on a clean folder: exit 0, nothing on standard error: ${rr.stderr}`);
  ok(/^5 files checked \(0 changed, 0 missing, 0 stale\) from 2 sources in \d+ ms\n3 pages rendered in \d+ ms\n$/
    .test(rr.stdout), `--render: every page rendered: ${rr.stdout}`);

  // what a page renders to: the components, the stand-ins, the graphs as Mermaid, the maths where remark-math is
  const renderer = await loadRenderer(path.join(clean, 'site'));
  const html = async (name) => renderer.render({ path: api(clean, name), mdx: fs.readFileSync(api(clean, name), 'utf8') });
  const index = await html('index.mdx');
  const solver = await html('solver.mdx');
  ok(index.includes('<div data-cards=""><a data-card="" href="/docs/api/kinds"><h3>kinds</h3>')
    && index.includes('<pre data-mermaid="">flowchart LR'), `the overview: its Cards, and its graph a Mermaid: ${index}`);
  ok(solver.includes('<div role="note" data-callout="info"><p>Note</p><p>Every diagonal entry must be nonzero.</p></div>')
    && solver.includes('class="fdf-args') && solver.includes('class="fdf-badge '),
  `solver's page: the Callout, the argument table and the badges: ${solver.slice(0, 400)}`);
  ok(!renderer.math || solver.includes('<code class="language-math math-inline">A x = b</code>'),
    'the maths read by remark-math, where the site has it');
  if (!renderer.math) console.log('the remark-math check skipped: remark-math cannot be found from the fixture\'s site folder');

  // a page with broken MDX, and one with a component the site does not have: each page's path, the line and column
  // where MDX has them, and the first line of the error, exit 1
  const b = project();
  await run(b, 'generate');
  // the line appended below: after the front matter, so the line of the error is its line in the file
  const lineOf = fs.readFileSync(api(b, 'solver.mdx'), 'utf8').split('\n').length + 1;
  fs.appendFileSync(api(b, 'solver.mdx'), '\nBroken {a b} here.\n');
  fs.appendFileSync(api(b, 'kinds.mdx'), '\n<Unknown />\n');
  const rb = await run(b, 'check', '--render');
  const failure = rb.stderr.slice(rb.stderr.indexOf('fumadocs-fortran: 2 pages fail to render:\n'));
  eq(rb.code, 1, 'a page that fails to render: exit 1');
  ok(/\n1 page rendered, 2 failed, in \d+ ms\n$/.test(rb.stdout), `the pages counted: ${rb.stdout}`);
  eq(failure.split('\n').map((l) => l.replace(/:(\d+):\d+: /, ':$1:C: ')), ['fumadocs-fortran: 2 pages fail to render:',
    `  ${API}/kinds.mdx: Expected component \`Unknown\` to be defined: you likely forgot to import, pass, or provide it.`,
    `  ${API}/solver.mdx:${lineOf}:C: Could not parse expression with acorn (Unexpected content after expression)`, ''],
  "each page named, in the pages' order, with the line of the error in the file and the first line of its message");
  ok(rb.stderr.startsWith(`${head(2)}  changed ${API}/kinds.mdx\n  changed ${API}/solver.mdx\n`),
    'the pages edited are drift too');

  // prebuild mode renders the pages built in memory
  const rpre = await run(pre, 'check', '--render');
  ok(rpre.code === 0 && /\n3 pages rendered in \d+ ms\n$/.test(rpre.stdout) && !fs.existsSync(api(pre)),
    `prebuild mode: the pages built in memory rendered, none written: ${rpre.stdout}${rpre.stderr}`);

  // a site folder from which the packages cannot be found: exit 2 naming them, before anything is built
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fdf-check-'));
  try {
    fs.writeFileSync(path.join(tmp, 'package.json'), '{ "private": true }\n');
    const there = createRequire(path.join(tmp, 'package.json'));
    const found = ['react', 'react-dom/server', '@mdx-js/mdx', 'remark-gfm'].filter((s) => {
      try {
        there.resolve(s);
        return true;
      } catch {
        return false;
      }
    });
    if (found.length) console.log(`the missing-package check skipped: ${found.join(', ')} found from ${tmp}`);
    else {
      const rx = await run(clean, 'check', '--render', '-o', path.join(tmp, 'api'));
      eq([rx.code, said(rx), rx.stdout], [2, `--render needs react, react-dom, @mdx-js/mdx and remark-gfm, which cannot be `
        + `found from ${path.join(tmp, 'package.json')}, the nearest package.json above the output folder: install them `
        + "in its folder, the site's", ''], 'packages that cannot be found from the site\'s folder: exit 2, naming them');
      let thrown = null;
      try {
        await loadRenderer(tmp);
      } catch (e) {
        thrown = e;
      }
      eq([thrown instanceof RenderSetupError, thrown?.missing], [true, ['react', 'react-dom', '@mdx-js/mdx', 'remark-gfm']],
        'loadRenderer(): a RenderSetupError with the packages missing');

      // the site as pnpm installs it: its node_modules has links to the packages that it names, whose folders in .pnpm
      // have their own dependencies beside them
      const modules = path.join(tmp, 'node_modules');
      const put = (place, files, site = tmp) => {
        const folder = path.join(site, 'node_modules', place);
        fs.mkdirSync(folder, { recursive: true });
        for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(folder, name), text);
      };
      const link = (place, folder) => {
        fs.mkdirSync(path.dirname(path.join(modules, place)), { recursive: true });
        fs.symlinkSync(folder, path.join(modules, place), 'junction');
      };
      const installed = (name) => path.dirname(need.resolve(name));
      const stub = (text) => ({ 'package.json': '{ "type": "module", "exports": "./index.js" }', 'index.js': text });
      for (const name of ['react', 'react-dom']) link(name, installed(name));
      for (const [name, dependency] of [['fumadocs-mdx', '@mdx-js/mdx'], ['fumadocs-core', 'remark-gfm']]) {
        const beside = `.pnpm/${name}/node_modules`;
        put(`${beside}/${name}`, { 'package.json': '{ "exports": { "./package.json": "./package.json" } }' });
        link(name, path.join(modules, beside, name));
        link(`${beside}/${dependency}`, installed(dependency));
        put(`${beside}/remark-math`, stub('export default () => {};\n'));
      }
      const page = { path: path.join(tmp, 'table.mdx'), mdx: '| a |\n| --- |\n| b |\n' };
      const strict = await loadRenderer(tmp);
      const table = await strict.render(page);
      ok(table.includes('<td>b</td>'),
        `a site that has @mdx-js/mdx and remark-gfm only through fumadocs-mdx and fumadocs-core renders: ${table}`);
      eq(strict.math, false, 'remark-math, a plugin that the site itself imports, from the site alone');
      // a site inside that one, as Node.js 18 looks once for the package.json of a package that a site lacks
      const own = path.join(tmp, 'own');
      put('@mdx-js/mdx', stub("export const createProcessor = () => ({ process: () => '' });\n"
        + "export const run = () => ({ default: () => 'its own' });\n"), own);
      eq(await (await loadRenderer(own)).render(page), 'its own', "the site's own @mdx-js/mdx before Fumadocs'");
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}
