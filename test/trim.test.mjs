// trim-export and the export report (SPEC §1.9), on fake static exports in the run's scratch folder: only the page
// folders under a route lose index.txt and __next.*.txt, the route's own folder included; the export's root,
// api/search.json, the llms files, other routes (one whose name starts the same included), folders without an
// index.html and other files stay; --dry-run deletes nothing; no export, a missing default route and a missing
// --route (exit 0, 0 and 2); the default route from the config's output.baseUrl; routes with and without slashes,
// comma-separated, nested, the root, symbolic links not followed; and scripts/scale/export-report.mjs: the categories
// of SPEC §0.2's table, DOM element counts, the sidebar's bytes, the largest pages and the three budgets.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { main } from '../src/cli/index.js';
import { isPayloadFile, planTrim, routeFolder, routeSegments, routeText } from '../src/site/trim.js';
import {
  CATEGORIES, categoryOf, checkBudgets, exportReport, formatReport, main as report, scanHtml,
} from '../scripts/scale/export-report.mjs';

export default async function ({ ok, eq, here, out }) {
  const repo = path.dirname(here);
  // a folder of files under a repository root of its own (a .git folder), so that the config's discovery stops there
  let trees = 0;
  const tree = (files = {}) => {
    const dir = path.join(out, 'trim', `t${++trees}`);
    fs.mkdirSync(path.join(dir, '.git'), { recursive: true });
    for (const [name, text] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
      fs.writeFileSync(path.join(dir, name), text);
    }
    return dir;
  };
  // the files under a folder, relative to it with `/`, sorted (the .git folder left out)
  const filesUnder = (dir) => {
    const found = [];
    const visit = (d) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name);
        if (e.isDirectory() && e.name !== '.git') visit(p);
        else if (e.isFile()) found.push(path.relative(dir, p).split(path.sep).join('/'));
      }
    };
    if (fs.existsSync(dir)) visit(dir);
    return found.sort();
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
  const n = (x) => x.toLocaleString('en-GB');

  // ---- a fake export: Next's files of a page folder, each file's text its own path (so that sizes differ)
  const PAGE = ['index.html', 'index.txt', '__next._full.txt', '__next._index.txt', '__next._tree.txt', '__next.docs.txt',
    '__next.docs.$oc$slug.__PAGE__.txt'];
  const PAYLOAD = PAGE.filter((f) => f !== 'index.html');
  const exportOf = (prefix, pages, extra = {}) => {
    const files = {};
    for (const p of pages) for (const f of PAGE) files[`${prefix}${p}${f}`] = `${p}${f}\n`;
    for (const [k, v] of Object.entries(extra)) files[`${prefix}${k}`] = v;
    return files;
  };
  const ROOT = { 'index.html': '<!DOCTYPE html><html><body>home</body></html>', 'index.txt': 'root payload',
    '__next._full.txt': 'root full', '__next._index.txt': 'i', '__next._tree.txt': 't', '__next.!KGhvbWUp.txt': 'layout',
    '__next.!KGhvbWUp.__PAGE__.txt': 'page', '404.html': 'not found', '404/index.html': 'not found',
    'llms.txt': 'llms', 'llms-full.txt': 'llms full', 'llms.mdx/docs/api/one/content.md': '# one',
    'api/search.json': '{"x":1}', 'og/docs/api/one/image.png': 'png', '_next/static/chunks/main.js': 'js',
    'sitemap.xml': '<urlset/>', 'docs/api/assets/index.txt': 'no page here', 'docs/api/assets/notes.txt': 'notes',
    'docs/api/one/extra.txt': 'not a payload file', 'docs/api/one/index.txt.bak': 'a backup' };
  const API = ['docs/api/', 'docs/api/one/', 'docs/api/one/two/'];
  const OTHERS = ['docs/', 'docs/guides/intro/', 'docs/apiary/', '_not-found/'];
  const fresh = () => tree(exportOf('export/', [...API, ...OTHERS], ROOT));
  const payloadOf = (pages) => pages.flatMap((p) => PAYLOAD.map((f) => `${p}${f}`)).sort();
  const bytesOf = (files) => files.reduce((s, f) => s + Buffer.byteLength(`${f}\n`), 0);

  // ---- the plan: pure, the page folders under the route and their payload files
  eq([['index.txt', '__next._full.txt', '__next._tree.txt', '__next.docs.$oc$slug.__PAGE__.txt', '__next.!KGhvbWUp.txt']
    .every(isPayloadFile), ['index.html', 'llms.txt', 'llms-full.txt', '__next.txt', 'index.txt.bak', 'notes.txt']
    .some(isPayloadFile)], [true, false], 'isPayloadFile: index.txt and __next.*.txt, no other file');
  eq(['/docs/api', 'docs/api', '/docs/api/', '//docs//api//'].map((r) => routeSegments(r)),
    [['docs', 'api'], ['docs', 'api'], ['docs', 'api'], ['docs', 'api']], 'routeSegments: with and without slashes');
  eq(['', ' ', '..', '/docs/../x', './docs', 'docs\\api', 'a\0b'].map((r) => routeSegments(r)),
    [null, null, null, null, null, null, null], 'routeSegments: no route that could leave the export');
  eq([routeSegments('/'), routeText([]), routeText(['docs', 'api'])], [[], '/', '/docs/api'], 'the root is the route /');
  const t1 = fresh();
  const e1 = path.join(t1, 'export');
  const before = filesUnder(e1);
  const plan = planTrim(e1, ['/docs/api']);
  const expected = payloadOf(API);
  eq(plan.files.map((f) => path.relative(e1, f.path).split(path.sep).join('/')).sort(), expected,
    'the plan: index.txt and __next.*.txt of each page folder under the route, its own folder included');
  eq([plan.pages, plan.bytes, plan.routes[0].dir], [3, bytesOf(expected), path.join(e1, 'docs', 'api')],
    'the plan: its pages, the bytes of its files, the route\'s folder');
  eq(filesUnder(e1), before, 'planTrim deletes nothing');
  eq(routeFolder(e1, ['docs', 'api', 'one', 'extra.txt']), null, 'routeFolder: a file is no route\'s folder');

  // ---- --dry-run deletes nothing; then the run deletes exactly the plan
  const dry = await run(t1, 'trim-export', 'export', '--route', '/docs/api', '--dry-run');
  eq([dry.code, dry.stdout, dry.stderr], [0, `/docs/api: 3 pages; would remove 18 files, ${n(bytesOf(expected))} bytes\n`,
    ''], '--dry-run: what would go');
  eq(filesUnder(e1), before, '--dry-run deletes nothing');
  const trimmed = await run(t1, 'trim-export', 'export', '--route', '/docs/api');
  eq([trimmed.code, trimmed.stdout, trimmed.stderr],
    [0, `/docs/api: 3 pages; removed 18 files, ${n(bytesOf(expected))} bytes\n`, ''], 'trim-export prints the bytes removed');
  eq(filesUnder(e1), before.filter((f) => !expected.includes(f)),
    'only page folders under the route lose index.txt and __next.*.txt: root files, api/search.json, llms*, other '
    + 'routes (docs/apiary too), folders without an index.html and other files stay');
  ok(API.every((p) => fs.existsSync(path.join(e1, p, 'index.html'))), 'every index.html stays');
  const again = await run(t1, 'trim-export', 'export', '--route=docs/api/');
  eq([again.code, again.stdout], [0, '/docs/api: 3 pages; removed 0 files, 0 bytes\n'], 'a second run removes nothing');

  // ---- the missing cases: no export (0), a missing default route (0), a missing --route (2)
  const t2 = tree({ 'out.txt': 'a file' });
  const none = await run(t2, 'trim-export', 'out');
  eq([none.code, none.stdout, none.stderr], [0, 'nothing to trim: no folder out\n', ''], 'no folder <out>: a note, exit 0');
  eq((await run(t2, 'trim-export', 'out.txt')).stdout, 'nothing to trim: no folder out.txt\n', 'a file is no export');
  const t3 = tree(exportOf('out/', ['docs/guides/'], { 'index.html': 'home', 'index.txt': 'root' }));
  const before3 = filesUnder(path.join(t3, 'out'));
  const noDefault = await run(t3, 'trim-export', 'out');
  eq([noDefault.code, noDefault.stdout, noDefault.stderr], [0, 'nothing to trim: no folder out/docs/api for the default '
    + "route /docs/api (output.baseUrl); --route names the reference's routes\n", ''],
  'a default route the export does not have: a note, exit 0');
  const noRoute = await run(t3, 'trim-export', 'out', '--route', '/docs/guides', '--route', '/docs/nope');
  eq([noRoute.code, said(noRoute), noRoute.stdout], [2, '--route /docs/nope: no folder out/docs/nope', ''],
    'a --route given that the export does not have: exit 2');
  eq(filesUnder(path.join(t3, 'out')), before3, '... and nothing is deleted, not even under the routes that exist');
  const based = await run(t3, 'trim-export', 'out', '--route', '/fumadocs-fortran/docs/guides');
  eq([based.code, said(based)], [2, '--route /fumadocs-fortran/docs/guides: no folder out/fumadocs-fortran/docs/guides '
    + '(a route leaves out the base path: /docs/guides)'], 'a route written with the base path: the hint');
  eq([(await run(t3, 'trim-export', 'out', '--route', '/index.html')).code], [2], 'a file is no route');

  // ---- the default route: the config's output.baseUrl, else /docs/api
  const t4 = tree({
    'fumadocs-fortran.config.mjs': "export default { output: { baseUrl: '/docs/reference/' } };\n",
    ...exportOf('site/out/', ['docs/reference/', 'docs/reference/a/', 'docs/api/']),
  });
  const fromConfig = await run(path.join(t4, 'site'), 'trim-export', 'out');
  const ref = payloadOf(['docs/reference/', 'docs/reference/a/']);
  eq([fromConfig.code, fromConfig.stdout], [0, `/docs/reference: 2 pages; removed 12 files, ${n(bytesOf(ref))} bytes\n`],
    "the default route: the config's output.baseUrl (a config file found from a sub-folder)");
  ok(fs.existsSync(path.join(t4, 'site/out/docs/api/index.txt')), '... and no other route');
  const t5 = tree(exportOf('out/', ['docs/api/', 'docs/api/x/', 'docs/other/']));
  const byDefault = await run(t5, 'trim-export', 'out');
  eq([byDefault.code, filesUnder(path.join(t5, 'out')).filter((f) => !f.endsWith('index.html'))],
    [0, payloadOf(['docs/other/'])], 'with no config, the default route is /docs/api');

  // ---- several routes: repeated, comma-separated, nested; the root
  const t6 = fresh();
  const e6 = path.join(t6, 'export');
  const both = await run(t6, 'trim-export', 'export', '--route', '/docs/api,/docs/guides', '--route', '/docs/api/one');
  const guides = payloadOf(['docs/guides/intro/']);
  eq([both.code, both.stdout], [0, `/docs/api: 3 pages; removed 18 files, ${n(bytesOf(expected))} bytes\n`
    + `/docs/guides: 1 page; removed 6 files, ${n(bytesOf(guides))} bytes\n`
    + `in all: 4 pages; removed 24 files, ${n(bytesOf([...expected, ...guides]))} bytes\n`],
  'routes comma-separated and repeated; a route under another is covered by it, each file once');
  eq(planTrim(e6, ['/docs/api', '/docs/api/one', 'docs/api']).routes.map((r) => r.within ?? null),
    [null, '/docs/api', '/docs/api'], 'planTrim: a route equal to or under another is within it');
  const t7 = fresh();
  const e7 = path.join(t7, 'export');
  const all = await run(t7, 'trim-export', 'export', '--route', '/');
  const everyPage = payloadOf([...API, ...OTHERS]);
  eq([all.code, all.stdout], [0, `/: 8 pages; removed 42 files, ${n(bytesOf(everyPage))} bytes\n`],
    'the route /: every page folder but the root (404/ is a page without payload files)');
  for (const f of ['index.txt', '__next._full.txt', '__next._tree.txt', '__next.!KGhvbWUp.txt', 'api/search.json',
    'llms.txt', 'llms-full.txt', 'llms.mdx/docs/api/one/content.md', '_next/static/chunks/main.js']) {
    ok(fs.existsSync(path.join(e7, f)), `never anything at the export's root, nor outside page folders: ${f} stays`);
  }

  // ---- symbolic links are not followed: a route through one is missing, and a linked folder is not walked
  const t8 = tree({ ...exportOf('export/', ['docs/api/']), ...exportOf('outside/', ['page/']) });
  let linked = true;
  try {
    fs.symlinkSync(path.join(t8, 'outside'), path.join(t8, 'export/docs/api/ext'), 'dir');
    fs.symlinkSync(path.join(t8, 'outside'), path.join(t8, 'export/docs/linked'), 'dir');
  } catch {
    linked = false;
  }
  if (linked) {
    eq((await run(t8, 'trim-export', 'export', '--route', '/docs/linked')).code, 2, 'a route through a symbolic link: none');
    eq((await run(t8, 'trim-export', 'export')).stdout.split(';')[0], '/docs/api: 1 page', 'a linked folder is not walked');
    ok(fs.existsSync(path.join(t8, 'outside/page/index.txt')), '... and nothing outside the export is deleted');
  }

  // ---- an export without trailingSlash (pages as name.html): nothing planned, and a warning
  const t10 = tree({ 'out/index.html': 'home', 'out/docs/api.html': 'api', 'out/docs/api.txt': 'api payload',
    'out/docs/api/__next._tree.txt': 'tree', 'out/docs/api/one.html': 'one', 'out/docs/api/one.txt': 'one payload',
    'out/docs/api/two.html': 'two', 'out/docs/api/two/__next._tree.txt': 'tree' });
  const before10 = filesUnder(path.join(t10, 'out'));
  const flat = await run(t10, 'trim-export', 'out');
  eq([flat.code, flat.stdout, said(flat)], [0, '/docs/api: 0 pages; removed 0 files, 0 bytes\n', 'warning: /docs/api has '
    + 'no page folders (with an index.html) but 2 pages written as name.html: trim-export takes an export built with '
    + 'trailingSlash: true'], 'an export without trailingSlash: a warning, and exit 0');
  eq(filesUnder(path.join(t10, 'out')), before10, '... and nothing is deleted');

  // ---- the command line: usage mistakes (exit 2) and the help
  const usage = [
    [[], 'trim-export needs the folder of a static export, such as out'],
    [['a', 'b'], 'trim-export takes one folder, not 2'],
    [['out', '--route'], '--route needs a value'],
    [['out', '--route', ''], '--route takes a path of the site, such as /docs/api, not an empty value'],
    [['out', '--route', '../up'], '--route takes a path of the site, such as /docs/api, not ../up'],
    [['out', '--route', '/docs/api,/a/../b'], '--route takes a path of the site, such as /docs/api, not /docs/api,/a/../b'],
    [['out', '--dry-run=yes'], '--dry-run takes no value'],
    [['out', '--title', 'T'], '--title is an option of generate and check, not of trim-export'],
  ];
  for (const [argv, message] of usage) {
    const r = await run(t3, 'trim-export', ...argv);
    eq([r.code, said(r), r.stdout], [2, message, ''], `trim-export ${argv.join(' ')}: exit 2`);
  }
  const help = await run(t3, 'trim-export', '--help');
  ok(help.code === 0 && help.stdout.startsWith('Usage: fumadocs-fortran trim-export <out> [options]\n')
    && /\n {2}--route PATH {2,}\S/.test(help.stdout) && /\n {2}--dry-run {2,}\S/.test(help.stdout)
    && !/\n {2}--config /.test(help.stdout), 'trim-export --help: its usage, --route and --dry-run');
  ok(help.stdout.split('\n').every((l) => l.length <= 120), 'trim-export --help wraps at 120 columns');

  // ---- export-report.mjs: the categories of SPEC §0.2's table
  const SIDEBAR = '<aside id="nd-sidebar" class="s"><nav><aside>inner – aside</aside><a href="/">home</a></nav></aside>';
  const HTML = '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>x <b> y</title>'
    + '<style>a::before{content:"<p>"}</style><script>if (a<b && c>d) document.write("<div>")</script></head>'
    + '<body><!-- <div>not an element</div> --><div title="a>b" data-x=\'<i>\'>text &lt;i&gt; 1 < 2</div>'
    + `${SIDEBAR}<aside id="nd-sidebar-mobile"></aside><aside data-id="nd-sidebar"></aside>`
    + '<svg><![CDATA[ <rect/> ]]><path d="M0"/><circle r="1"/></svg><br><img src="x.png"/><DIV>upper</DIV>'
    + '<SCRIPT>x = "<b>"</SCRIPT><textarea><p>typed</p></textarea></body></html>';
  // html head meta title style script body div aside nav aside a aside aside svg path circle br img DIV SCRIPT textarea
  eq(scanHtml(Buffer.from(HTML)), { elements: 22, sidebar: Buffer.byteLength(SIDEBAR) },
    'scanHtml: start tags outside comments, CDATA and raw text; the bytes of aside#nd-sidebar, nested asides kept');
  const OPEN = '<p>no sidebar<aside id="nd-sidebar"><p>open';
  eq(scanHtml(Buffer.from(OPEN)), { elements: 3, sidebar: OPEN.length - OPEN.indexOf('<aside') },
    'scanHtml: an aside never closed runs to the end');
  eq(scanHtml(Buffer.from('')), { elements: 0, sidebar: 0 }, 'scanHtml: an empty page');
  const SMALL = '<html><body><aside id="nd-sidebar">s</aside></body></html>';
  const FILES = [
    ['index.html', '<html><body></body></html>', 'html'],
    ['docs/big/index.html', HTML, 'html'],
    ['docs/big/index.txt', 'payload of big', 'payload'],
    ['docs/big/__next._full.txt', 'payload of big again', 'full'],
    ['docs/big/__next.docs.$oc$slug.__PAGE__.txt', 'the page segment', 'page'],
    ['docs/big/__next.docs.txt', 'the layout segment', 'segments'],
    ['docs/big/__next._tree.txt', 'tree', 'segments'],
    ['docs/big/__next._index.txt', 'index', 'segments'],
    ['__next.!KGhvbWUp.__PAGE__.txt', 'home page segment', 'page'],
    ['__next.!KGhvbWUp.txt', 'home layout', 'segments'],
    ['index.txt', 'root payload', 'payload'],
    ['docs/small/index.html', SMALL, 'html'],
    ['llms.txt', 'llms', 'llms'],
    ['llms-full.txt', 'llms full', 'llms'],
    ['llms.mdx/docs/big/content.md', '# big', 'llms'],
    ['api/search.json', '{"index":[]}', 'search'],
    ['api/other.json', '{}', 'other'],
    ['og/docs/big/image.png', 'png bytes', 'og'],
    ['_next/static/chunks/main.js', 'console.log(1)', 'next'],
    ['_next/static/css/site.css', 'a{}', 'next'],
    ['404.html', 'not found', 'other'],
    ['sitemap.xml', '<urlset/>', 'other'],
  ];
  eq(FILES.map(([f]) => categoryOf(f)), FILES.map(([, , c]) => c), 'categoryOf: each file in its category');
  eq(categoryOf('api/search'), 'search', 'api/search without an extension (Fumadocs\' template) is the search index');
  const t9 = tree(Object.fromEntries(FILES.map(([f, text]) => [`export/${f}`, text])));
  const e9 = path.join(t9, 'export');
  const r9 = exportReport(e9);
  const want = CATEGORIES.map((c) => {
    const mine = FILES.filter(([, , cat]) => cat === c.name);
    return { name: c.name, bytes: mine.reduce((s, [, text]) => s + Buffer.byteLength(text), 0), files: mine.length };
  });
  eq(r9.categories.map(({ name, bytes, files }) => ({ name, bytes, files })), want,
    'exportReport: the bytes and files of each category');
  eq(r9.total, { bytes: want.reduce((s, c) => s + c.bytes, 0), files: FILES.length }, 'exportReport: the total');
  eq(r9.pages.map((p) => [p.page, p.bytes, p.elements, p.sidebar]), [
    ['/docs/big/', Buffer.byteLength(HTML), 22, Buffer.byteLength(SIDEBAR)],
    ['/docs/small/', SMALL.length, 3, '<aside id="nd-sidebar">s</aside>'.length],
    ['/', 26, 2, 0],
  ], 'exportReport: every page, the largest first, with its elements and sidebar bytes');

  // ---- the budgets, on every page; the report; the exit codes
  const limits = { maxTotal: r9.total.bytes - 1, maxPage: SMALL.length, maxElements: 3 };
  eq(checkBudgets(r9, limits).map((b) => [b.flag, b.over.map((v) => v.page ?? v.value)]),
    [['--max-total', [r9.total.bytes]], ['--max-page', ['/docs/big/']], ['--max-elements', ['/docs/big/']]],
    'checkBudgets: the total, and each page over --max-page or --max-elements');
  eq(checkBudgets(r9, { maxPage: Buffer.byteLength(HTML) }).map((b) => [b.over.length, b.max]),
    [[0, { value: Buffer.byteLength(HTML), page: '/docs/big/' }]], 'a page at its budget is within it');
  const text = formatReport(r9, checkBudgets(r9, limits), { title: 'export' });
  ok(text.startsWith('# Export report: export\n') && CATEGORIES.every((c) => text.includes(`\n| ${c.label} | `))
    && text.includes(`\n| /docs/big/ | ${n(Buffer.byteLength(HTML))} | 22 | ${n(Buffer.byteLength(SIDEBAR))} |\n`)
    && text.includes(`\n- \`--max-page ${SMALL.length}\`: over on 1 page: /docs/big/ (`)
    && text.includes(`\n- \`--max-total ${r9.total.bytes - 1}\`: over, ${n(r9.total.bytes)} bytes\n`),
  `formatReport: the categories, the largest pages and the budgets, in Markdown: ${text}`);
  const capture = () => {
    const io = { cwd: t9, out: '', err: '' };
    io.stdout = { write: (s) => { io.out += s; } };
    io.stderr = { write: (s) => { io.err += s; } };
    return io;
  };
  const io0 = capture();
  eq([report(['export', '--max-total', String(r9.total.bytes), '--max-page=1000', '--max-elements', '22'], io0), io0.err],
    [0, ''], 'export-report: within its budgets, exit 0');
  ok(io0.out.includes('\n- `--max-elements 22`: within, at most 22 elements (/docs/big/)\n'), 'within: the largest value');
  for (const [argv, flag] of [[['--max-total', '10'], '--max-total'], [['--max-page', String(SMALL.length)], '--max-page'],
    [['--max-elements', '21'], '--max-elements']]) {
    const io = capture();
    eq([report(['export', ...argv], io), io.err], [1, `export-report: over budget: ${flag}\n`], `${flag} exceeded: exit 1`);
  }
  for (const [argv, message] of [[[], 'the folder of a static export is needed, such as docs/out'],
    [['missing'], 'no folder missing'], [['export', '--max-page', '8MB'], '--max-page takes a number of bytes, not 8MB'],
    [['export', '--max-elements'], '--max-elements needs a value'], [['export', '--frob'], 'unknown option --frob'],
    [['export', 'other'], 'one folder, not 2']]) {
    const io = capture();
    eq([report(argv, io), io.err.split('\n')[0]], [2, `export-report: ${message}`], `export-report ${argv.join(' ')}: exit 2`);
  }
  const script = spawnSync(process.execPath, [path.join(repo, 'scripts/scale/export-report.mjs'), e9, '--max-page', '57'],
    { encoding: 'utf8' });
  ok(script.status === 1 && script.stdout.startsWith('# Export report: ') && script.stderr === 'export-report: over '
    + 'budget: --max-page\n', `export-report.mjs runs as a script: ${script.status} ${script.stderr}`);
}
