// The nightly whole-repository run and the weekly checks (SPEC §3.2 to §3.5), with no corpus and no network:
// - scripts/nightly/compare.mjs: a lost file or unit fails, a gained entity and other changes are reported, allow.json's
//   accepted differences pass (and only to the value they name); allow.json's entries checked; stdlib-fypp's module set
//   against stdlib's; the labelled doc blocks summed over the corpora (at least 38);
// - scripts/nightly/run.mjs: its counts are dump --summary's, the headings of generated pages, the schema check
//   through a validator, its command line, and its corpora against scripts/fetch-corpus.sh's pins and nightly.yml's
//   matrix;
// - scripts/links/check-external.mjs: the URLs a page holds (link destinations, attributes, bare URLs; not code, not
//   reserved hosts; once each, without fragments), the registry's URLs, the verdicts, HEAD then GET, the retries, the
//   limits of 8 requests at a time and 2 a host, and the summary by host, through a stand-in for fetch.
import fs from 'node:fs';
import path from 'node:path';
import { main as cli } from '../src/cli/index.js';
import {
  FIELDS, LABELS_NEEDED, checkAllow, compare, compareModules, describe, sumLabels,
} from '../scripts/nightly/compare.mjs';
import {
  CORPORA, countsOf, headingNames, missingHeadings, modulesOf, parseArgs, readPins, schemaErrors,
} from '../scripts/nightly/run.mjs';
import {
  ACCEPT_403, checkUrl, checkUrls, formatSummary, main as linksMain, normalUrl, pageUrls, registryUrls, urlsOf,
  verdict,
} from '../scripts/links/check-external.mjs';
import { lookup, names as registryNames } from '../registry/read.mjs';

export default async function ({ ok, eq, here, out }) {
  const fixtures = path.join(here, 'fixtures', 'nightly');
  const repo = path.dirname(here);
  const throws = (fn, re, msg) => {
    try {
      fn();
      ok(false, `${msg}: no error`);
    } catch (e) {
      ok(re.test(e.message), `${msg}: ${e.message}`);
    }
  };

  // ---------------------------------------------------------------- compare.mjs

  const base = {
    files: 10, skipped: 0, lines: 5000, units: 20, procedures: 30, arguments: 90, types: 2, interfaces: 1,
    entities: 120, errors: 0, warnings: 3, pages: 22, labels: 8,
  };
  eq(Object.keys(base), [...FIELDS], 'the counts, in the order of FIELDS');
  const same = compare(base, { ...base });
  eq(same, { baseline: true, failures: [], changes: [], allowed: [] }, 'the same counts: nothing to say');
  eq(compare(undefined, base), { baseline: false, failures: [], changes: [], allowed: [] },
    'no baseline for the corpus: nothing compared');

  // a lost file fails
  const lostFile = compare(base, { ...base, files: 9 });
  eq(lostFile.failures, [{ field: 'files', from: 10, to: 9 }], 'a lost file fails');
  eq(lostFile.changes, [], 'and is no mere change');
  eq(compare(base, { ...base, units: 19 }).failures, [{ field: 'units', from: 20, to: 19 }], 'a lost unit fails');
  eq(compare({ units: 20 }, {}).failures, [{ field: 'units', from: 20 }], 'a unit count the run lacks fails');
  // a gained entity, and other changes, are reported
  const gained = compare(base, { ...base, entities: 121, files: 11, procedures: 29 });
  eq(gained.failures, [], 'a gained entity, a gained file and a lost procedure fail nothing');
  eq(gained.changes, [{ field: 'files', from: 10, to: 11 }, { field: 'procedures', from: 30, to: 29 },
    { field: 'entities', from: 120, to: 121 }], 'they are reported, in the order of FIELDS');
  const fresh = compare({ files: 10 }, { files: 10, labels: 7 });
  eq(fresh.changes, [{ field: 'labels', to: 7 }], 'a count new to the baseline is reported');
  // allowlisted differences pass
  const allowed = compare(base, { ...base, units: 18, files: 9 }, [
    { field: 'units', to: 18, reason: 'two units merged on purpose' },
    { field: 'files', reason: 'a file removed upstream' },
  ]);
  eq(allowed.failures, [], 'allowlisted differences pass');
  eq(allowed.allowed, [{ field: 'files', from: 10, to: 9, reason: 'a file removed upstream' },
    { field: 'units', from: 20, to: 18, reason: 'two units merged on purpose' }], 'and are listed with their reasons');
  eq(compare(base, { ...base, units: 17 }, [{ field: 'units', to: 18, reason: 'x' }]).failures,
    [{ field: 'units', from: 20, to: 17 }], 'an allowance to one value does not cover a further loss');
  eq(describe({ field: 'units', from: 1234, to: 1230 }), 'units: 1,234 → 1,230 (4 fewer)', 'a loss in words');
  eq(describe({ field: 'entities', from: 120, to: 121, reason: 'new' }), 'entities: 120 → 121 (1 more): new',
    'a gain in words, with a reason');
  eq(describe({ field: 'labels', to: 7 }), 'labels: 7 (not in the baseline)', 'a new count in words');
  eq(describe({ field: 'pages', from: 3 }), 'pages: 3 → not counted', 'a count the run lacks in words');

  // allow.json's entries
  eq(checkAllow({ $comment: 'x', qe: [{ field: 'units', to: 3, reason: 'r' }], s: [{ module: 'm', reason: 'r' }] }),
    { qe: [{ field: 'units', to: 3, reason: 'r' }], s: [{ module: 'm', reason: 'r' }] }, 'allow.json read, its note left');
  throws(() => checkAllow({ qe: [{ field: 'units' }] }), /qe\[0\] has no reason/, 'an entry without a reason');
  throws(() => checkAllow({ qe: [{ field: 'units', module: 'm', reason: 'r' }] }), /not both/, 'a field and a module');
  throws(() => checkAllow({ qe: [{ reason: 'r' }] }), /not neither/, 'neither a field nor a module');
  throws(() => checkAllow({ qe: [{ module: 'm', to: 3, reason: 'r' }] }), /to is the number/, 'to with a module');
  throws(() => checkAllow({ qe: [{ field: 'units', reason: 'r', form: 1 }] }), /unknown key form/, 'a mistyped key');
  throws(() => checkAllow({ qe: {} }), /not a list/, 'a corpus that is not a list');
  throws(() => checkAllow([]), /object of corpora/, 'a list for the whole file');
  const allowFile = JSON.parse(fs.readFileSync(path.join(repo, 'scripts/nightly/allow.json'), 'utf8'));
  ok(Object.keys(checkAllow(allowFile)).every((k) => Object.hasOwn(CORPORA, k)), 'allow.json reads, for known corpora');
  const baselineFile = JSON.parse(fs.readFileSync(path.join(repo, 'scripts/nightly/baseline.json'), 'utf8'));
  ok(Object.keys(baselineFile).every((k) => Object.hasOwn(CORPORA, k)), 'baseline.json names known corpora only');

  // stdlib-fypp's module set against stdlib's
  const mods = compareModules(['stdlib_kinds', 'stdlib_Sorting', 'stdlib_only_fypp'],
    ['stdlib_kinds', 'stdlib_sorting', 'stdlib_only_fpm', 'stdlib_tested'],
    [{ module: 'stdlib_tested', reason: 'deployed for the tests' }]);
  eq(mods.failures, [{ module: 'stdlib_only_fpm', only: 'stdlib' }, { module: 'stdlib_only_fypp', only: 'stdlib-fypp' }],
    'each module only one side has fails, in name order, without regard to case');
  eq(mods.allowed, [{ module: 'stdlib_tested', only: 'stdlib', reason: 'deployed for the tests' }],
    'unless allow.json accepts it');
  eq([mods.mine, mods.theirs], [3, 4], 'the two sets counted');

  // the labelled doc blocks, over the corpora
  const forty = { 'labels-json-fortran': '8/8', 'labels-lapack': '8/8', 'labels-stdlib': '7/8', 'labels-qe': '8/8',
    'labels-wannier90': '7/8', 'labels-fpm': '' };
  const sum = sumLabels(forty);
  eq([sum.correct, sum.total, sum.ok, sum.corpora.length], [38, 40, true, 5], '38 of 40 pass; an empty count is none');
  eq(sum.corpora[0], { corpus: 'json-fortran', correct: 8, total: 8 }, 'the corpora by name, the prefix taken off');
  eq(sumLabels({ ...forty, 'labels-qe': '7/8' }).ok, false, '37 of 40 fail');
  eq(sumLabels({ ...forty, 'labels-qe': undefined }).ok, false, 'a corpus that did not count is 8 fewer: 30 fail');
  eq(sumLabels({ lapack: ' 8 / 8 ' }).corpora, [{ corpus: 'lapack', correct: 8, total: 8 }], 'a key without a prefix');
  eq(sumLabels({}).ok, false, 'nothing counted fails');
  ok(LABELS_NEEDED === 38, 'PLAN v0.1: 38');

  // ---------------------------------------------------------------- run.mjs

  // its counts are dump --summary's
  const src = path.join(here, 'fixtures', 'modern');
  const io = () => {
    const o = { cwd: src, text: '', err: '' };
    o.stdout = { write: (s) => { o.text += s; } };
    o.stderr = { write: (s) => { o.err += s; } };
    return o;
  };
  const summaryIo = io();
  const irFile = path.join(out, 'nightly-modern.json');
  const dumpIo = io();
  const sources = ['-DUSE_MPI', 'modern_ford.F90', 'modern_doxygen.f90'];
  eq(await cli(['dump', '--summary', ...sources], summaryIo), 0, 'dump --summary runs');
  eq(await cli(['dump', ...sources, '--out', irFile], dumpIo), 0, 'dump --out runs');
  const ir = JSON.parse(fs.readFileSync(irFile, 'utf8'));
  const counts = countsOf(ir);
  const rows = summaryIo.text.split('\n').filter((l) => /^(modern_ford\.F90|modern_doxygen\.f90)\s/.test(l))
    .map((l) => l.trim().split(/\s+/).slice(-6).map(Number));
  const col = (i) => rows.reduce((n, r) => n + r[i], 0);
  eq([counts.lines, counts.units, counts.procedures, counts.arguments, counts.types, counts.interfaces],
    [0, 1, 2, 3, 4, 5].map(col),
    "run.mjs counts lines, units, procedures, arguments, types and interfaces as dump --summary's columns");
  const total = /^(\d+) files?, (\d+) lines?, (\d+) entit(?:y|ies), (\d+) diagnostics?/m.exec(summaryIo.text);
  eq([counts.files, counts.lines, counts.entities, counts.errors + counts.warnings], total.slice(1, 5).map(Number),
    "and files, lines, entities and diagnostics as its totals'");
  eq(counts.skipped, 0, 'no file skipped');
  eq(modulesOf({ entities: { a: { kind: 'module', name: 'Zeta' }, b: { kind: 'module', name: 'alpha' },
    c: { kind: 'submodule', name: 'sub' }, d: { kind: 'module', name: 'ZETA' } } }), ['alpha', 'zeta'],
  "a model's modules, in lower case, once each");
  ok(modulesOf(ir).includes('solver_kernels'), "the fixture's module");

  // the headings of generated pages
  eq([...headingNames(path.join(fixtures, 'pages'))].sort(), ['dgemm', 'dgemv', 'dgesv', 'procedures',
    'solve', 'xerbla_array'], 'headings with an anchor, escapes undone, in lower case, without the label of same-named copies '
    + '(DGEMV · SRC); none from fenced code or without an anchor');
  eq(missingHeadings(path.join(fixtures, 'pages'), ['dgesv', 'DGEMM', 'zgemm', 'xerbla_array', 'dgesv_work']),
    ['zgemm', 'dgesv_work'], 'the names without a heading');
  const routines = registryNames('lapack');
  ok(routines.length > 2000 && missingHeadings(path.join(fixtures, 'pages')).length === routines.length - 4,
    `by default, the registry's ${routines.length} BLAS and LAPACK routines (four of them here)`);

  // the schema, through a validator as test/lib/schema.mjs gives it: validate(schema, value)
  const schemaFile = path.join(fixtures, 'schema', 'ir.json');
  const validatorFile = path.join(fixtures, 'schema', 'validator.mjs');
  eq(await schemaErrors(ir, { schemaFile, validatorFile }), [], 'a model that validates');
  eq(await schemaErrors({ files: [] }, { schemaFile, validatorFile }),
    ['/: irVersion is required', '/: entities is required'], "a model that does not: the validator's errors");
  const badSchema = path.join(out, 'nightly-bad-schema.json');
  fs.writeFileSync(badSchema, '{ "type": "object", "oneOf": [] }\n');
  eq(await schemaErrors(ir, { schemaFile: badSchema, validatorFile }), ['unsupported keyword oneOf'],
    'what the validator throws is an error');
  const none = await schemaErrors(ir, { schemaFile: path.join(out, 'none.json'), validatorFile });
  ok(none.length === 1 && none[0].endsWith('none.json is missing'), 'a schema file that is missing');

  // the command line
  eq(parseArgs(['lapack']), { corpus: 'lapack', update: false, work: null, json: null, summary: null, labels: null,
    headings: null, sidebar: null, help: false }, 'a corpus');
  const full = parseArgs(['qe', '--update', '--work', 'w', '--json=r.json', '--summary', 's.md']);
  eq([full.corpus, full.update, full.work, full.json, full.summary], ['qe', true, 'w', 'r.json', 's.md'],
    'a corpus with its options, --flag=value too');
  eq(parseArgs(['--labels', '{}', '--summary', 's.md']).labels, '{}', '--labels with --summary');
  eq(parseArgs(['--headings=docs/x']).headings, 'docs/x', '--headings');
  eq(parseArgs(['--sidebar', 'docs/out']).sidebar, 'docs/out', '--sidebar');
  throws(() => parseArgs([]), /a corpus is needed/, 'nothing to run');
  throws(() => parseArgs(['nope']), /unknown corpus nope/, 'an unknown corpus');
  throws(() => parseArgs(['qe', 'lapack']), /one corpus a run/, 'two corpora');
  throws(() => parseArgs(['qe', '--labels', '{}']), /do not go together/, 'a corpus and --labels');
  throws(() => parseArgs(['--headings', 'd', '--update']), /--update goes with a corpus/, '--update without a corpus');
  throws(() => parseArgs(['--sidebar', 'o', '--summary', 's']), /--summary goes with/, '--summary with --sidebar');
  throws(() => parseArgs(['qe', '--update=yes']), /takes no value/, '--update=yes');
  throws(() => parseArgs(['qe', '--work']), /--work needs a value/, '--work without a value');
  throws(() => parseArgs(['qe', '--fast']), /unknown option --fast/, 'an unknown option');

  // the corpora, the pins and the workflow
  const pins = readPins();
  const needed = Object.entries(CORPORA)
    .flatMap(([name, c]) => [...(c.fetch ?? [name]), ...(c.modules ? [c.modules] : [])]);
  eq(needed.filter((n) => !pins.has(n)), [], 'every corpus a run needs has a pin in scripts/fetch-corpus.sh');
  eq(pins.get('fpm')?.dirs, ['src'], "fpm's pin: its src folder");
  ok(/^[0-9a-f]{40}$/.test(pins.get('fpm')?.commit ?? '') && /^v\d+\.\d+\.\d+$/.test(pins.get('fpm')?.ref ?? ''),
    "fpm's pin: a release's commit");
  eq(Object.entries(CORPORA).filter(([, c]) => c.gpl).map(([n]) => n), ['qe', 'wannier90'], 'the GPL corpora');
  const nightly = fs.readFileSync(path.join(repo, '.github/workflows/nightly.yml'), 'utf8');
  const matrix = /^\s*corpus: \[([^\]]+)\]$/m.exec(nightly)?.[1].split(',').map((s) => s.trim());
  eq(matrix, Object.keys(CORPORA), "nightly.yml's matrix runs every corpus of run.mjs");
  eq(Object.keys(CORPORA).filter((n) => !nightly.includes(`labels-${n}: \${{ steps.labels.outputs['labels-${n}'] }}`)),
    [], "nightly.yml passes on each corpus's labelled blocks");
  ok(/gpl: true[\s\S]*!matrix\.gpl/.test(nightly) && /corpus: qe\n\s+gpl: true/.test(nightly)
    && /corpus: wannier90\n\s+gpl: true/.test(nightly), 'the GPL corpora upload nothing');
  ok(nightly.includes("cron: '30 3 * * *'") && nightly.includes("github.event.schedule == '30 3 * * *'"),
    'the corpora run at 03:30 UTC');
  ok(/--max-total 1000000000 --max-page 8000000 \\\n\s+--max-elements 80000/.test(nightly), 'the weekly budgets');

  // the canary's legs: the floor (SPEC §0.5), the last 16 and the latest. Up to 16 fumadocs-ui is Radix UI's, so those
  // two install @fumadocs/base-ui under its name; 17's is Base UI's own
  const canary = fs.readFileSync(path.join(repo, '.github/workflows/canary.yml'), 'utf8');
  const legs = [...canary.matchAll(/^ {10}- leg: (.+)\n((?: {12}\w+: .+\n)+)/gm)].map(([, leg, rest]) => ({ leg,
    ...Object.fromEntries([...rest.matchAll(/(\w+): '?([^'\n]+)/g)].map(([, key, value]) => [key, value])) }));
  const alias = 'npm:@fumadocs/base-ui@';
  eq(legs, [
    { leg: 'floor', core: '16.18.4', ui: '16.18.4', mdx: '15.5.3', alias },
    { leg: 'last 16', core: '16.20.6', ui: '16.20.6', mdx: '16.1.7', alias },
    { leg: 'latest', core: 'latest', ui: 'latest', mdx: 'latest' },
  ], "the canary's legs");
  ok(canary.includes('"fumadocs-core@$CORE" "fumadocs-ui@$ALIAS$UI" "fumadocs-mdx@$MDX"')
    && ['ALIAS: ${{ matrix.alias }}', 'CORE: ${{ matrix.core }}', 'UI: ${{ matrix.ui }}', 'MDX: ${{ matrix.mdx }}']
      .every((line) => canary.includes(`\n          ${line}\n`)), 'each leg installs its own versions, by its alias');
  ok(/matrix\.leg == 'latest' \}\}\n\s+run: node test\/run\.mjs site\n/.test(canary),
    "the latest leg runs the site's tests");
  // each pull request runs them all with the site's Fumadocs, and the integration's with the last 16: a step whose last
  // command prints that it skipped a check fails
  const [, last16] = legs;
  const ci = fs.readFileSync(path.join(repo, '.github/workflows/ci.yml'), 'utf8');
  const runs = (...commands) => ci.includes(`        shell: bash\n        run: |\n          ${commands.join('\n          ')} | tee `
    + `"$RUNNER_TEMP/tests.log"\n          ! grep ' skipped: ' "$RUNNER_TEMP/tests.log"\n`);
  ok(runs('npm test'), "CI's Docs job runs every test with the site's Fumadocs, and none may be skipped");
  ok(runs(`(cd docs && npm install --no-save fumadocs-core@${last16.core} "fumadocs-ui@${last16.alias}${last16.ui}" `
    + `fumadocs-mdx@${last16.mdx})`, 'node test/run.mjs fumadocs remark types'), "and the integration's with the last 16's");
  const limits = fs.readFileSync(path.join(repo, 'docs/content/docs/agents/limits.mdx'), 'utf8').split('\n');
  eq(legs.filter(({ leg, core, mdx }) => {
    const rows = limits.filter((line) => line.endsWith(`| the canary's ${leg} leg, weekly |`)).join('\n');
    return !rows.includes(core) || !rows.includes(mdx);
  }), [], "Limits' table has each leg's versions");
  // docs.yml's weekly legs that install from npm: the pages describe more than npm's latest while the changelog has
  // unreleased changes, and until npm has package.json's version
  const weekly = fs.readFileSync(path.join(repo, '.github/workflows/docs.yml'), 'utf8');
  const released = /\n {8}id: released\n {8}if: matrix\.released\n {8}run: \|\n((?: {10}.*\n)+)/.exec(weekly)?.[1] ?? '';
  eq([...released.matchAll(/\b(?:el)?if (.+); then|(match=\w+)/g)].map(([, when, match]) => when ?? match),
    ["grep -q '^## Unreleased' CHANGELOG.md", 'match=false', '[ "$want" = "$have" ]', 'match=true', 'match=false'],
    'the weekly legs that install from npm run once npm has all that the pages describe');
  // a contributor installs the Shiki job's packages into the top folder, whose fumadocs-core a site built there gives
  // the package (docs/scripts/link-package.mjs): with another major than the site's, the build stops
  const shikiJob = fs.readFileSync(path.join(repo, '.github/workflows/ci.yml'), 'utf8').split('\n  shiki:\n')[1] ?? '';
  const site = JSON.parse(fs.readFileSync(path.join(repo, 'docs/package.json'), 'utf8')).dependencies['fumadocs-core'];
  eq(/\sfumadocs-core@(\d+)\./.exec(shikiJob)?.[1], site.split('.')[0],
    "the fumadocs-core of ci.yml's Shiki job has the site's major");

  // ---------------------------------------------------------------- check-external.mjs: the URLs

  const page = fs.readFileSync(path.join(fixtures, 'links', 'page.mdx'), 'utf8');
  eq(urlsOf(page), [
    'https://www.front-matter.org/page',
    'https://netlib.org/lapack/explore-html/dd/d09/group__gemm.html',
    'https://github.com/owner/repo/blob/main/src/a_b.f90',
    'https://github.com/owner/repo/blob/main/src/a.f90',
    'https://gcc.gnu.org/onlinedocs/gfortran/ISO_005fFORTRAN_005fENV.html',
    'https://en.wikipedia.org/wiki/Fortran_(programming_language)',
    'http://www.fortran-lang.org/',
    'https://www.mpich.org/static/docs/v5.0.2/www3/MPI_Send.html?a=1&b=2',
    'https://www.openmp.org/spec-html/5.2/openmp.html',
  ], "a page's URLs: links, attributes and bare ones, once each and without fragments; not in code, nor reserved");
  eq([normalUrl('https://a.org/x#y'), normalUrl('www.a.org'), normalUrl('ftp://a.org/x'), normalUrl('http://[::1]/'),
    normalUrl('https://x.test/'), normalUrl('https://example.net'), normalUrl('https:// nope')],
  ['https://a.org/x', 'http://www.a.org/', null, null, null, null, null], 'URLs as they are requested, or none');
  const fromPages = pageUrls([path.join(fixtures, 'links')]);
  eq(fromPages.get('https://www.openmp.org/spec-html/5.2/openmp.html'), 'test/fixtures/nightly/links/page.mdx',
    'each URL with the page that has it');

  // the registry's
  const reg = registryUrls();
  ok(reg.size > 5000, `the registry's URLs: ${reg.size}`);
  const dgesv = lookup('lapack', 'dgesv').links;
  ok(reg.has(dgesv.netlib.replace(/#.*$/, '')) && reg.has(dgesv.mkl) && reg.has(dgesv.netlibFile),
    "dgesv's Netlib, Netlib file and oneMKL pages");
  ok(reg.has(lookup('mpi', 'MPI_Allreduce').links.mpich), "an MPI routine's MPICH page");
  ok(reg.has(lookup('intrinsics', 'co_sum').links.gfortran), "an intrinsic's gfortran page");
  ok([...reg.keys()].every((u) => /^https?:\/\/[^#{}]+$/.test(u)), 'whole URLs, without fragments or templates');
  ok([...reg.values()].every((v) => /^registry \w+ /.test(v)), 'each from a registry entry, or a file\'s links');

  // ---------------------------------------------------------------- check-external.mjs: the verdicts

  const v = (url, r) => verdict(url, r).verdict;
  eq([v('https://a.org', { status: 200 }), v('https://a.org', { status: 204 }), v('https://a.org', { status: 404 }),
    v('https://a.org', { status: 410 })], ['ok', 'ok', 'failed', 'failed'], '2xx ok; 404 and 410 fail');
  eq(ACCEPT_403, ['intel.com', 'mpich.org'], "PLAN §13's hosts");
  eq([v('https://www.intel.com/content/x', { status: 403 }), v('https://intel.com/x', { status: 403 }),
    v('https://www.mpich.org/x', { status: 403 }), v('https://notintel.com/x', { status: 403 }),
    v('https://a.org', { status: 403 }), v('https://www.intel.com/x', { status: 404 })],
  ['accepted', 'accepted', 'accepted', 'unchecked', 'unchecked', 'failed'],
  "403 from intel.com and mpich.org (and their subdomains) is accepted, another host's is not; their 404 fails");
  eq(verdict('https://a.org', { status: 503, retried: 2 }), { verdict: 'unchecked', reason: '503 after 2 retries' },
    '5xx after the retries: unchecked');
  eq(verdict('https://a.org', { status: 401 }), { verdict: 'unchecked', reason: '401' }, '401: unchecked');
  eq(verdict('https://a.org', { error: 'ENOTFOUND', dns: true }), { verdict: 'failed', reason: 'no such host (ENOTFOUND)' },
    'a host that does not resolve fails');
  eq(verdict('https://a.org', { error: 'timeout', timeout: true }), { verdict: 'unchecked', reason: 'no answer in time' },
    'a timeout: unchecked');
  eq(verdict('https://a.org', { error: 'ECONNREFUSED' }), { verdict: 'unchecked', reason: 'ECONNREFUSED' },
    'a refused connection: unchecked');

  // HEAD, then GET; the retries; through a stand-in for fetch, which answers each URL's requests in turn
  const stand = (script) => {
    const calls = [];
    const fake = async (url, init) => {
      calls.push(`${init.method} ${url}`);
      const next = script[url].shift();
      if (next instanceof Error) throw next;
      const { status, retryAfter } = typeof next === 'number' ? { status: next } : next;
      return { status, headers: { get: (k) => (k === 'retry-after' ? retryAfter ?? null : null) }, body: null };
    };
    return { fake, calls };
  };
  const slept = [];
  const sleep = async (ms) => { slept.push(ms); };
  // fetch's errors as Node gives them: `fetch failed`, its cause holding the code
  const failing = (code) => Object.assign(new TypeError('fetch failed'),
    { cause: Object.assign(new Error(`getaddrinfo ${code} x`), { code }) });
  const dnsError = failing('ENOTFOUND');
  const again = () => failing('EAI_AGAIN');
  const timeout = Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' });
  const s = stand({
    'https://a.org/ok': [200],
    'https://a.org/head': [405, 200],
    'https://www.intel.com/x': [403, 403],
    'https://b.org/forbidden': [403, 403],
    'https://b.org/head-404': [404, 200],
    'https://b.org/gone': [404, 410],
    'https://c.org/busy': [{ status: 429, retryAfter: '2' }, 503, 200],
    'https://c.org/down': [503, 502, 500],
    'https://nowhere.invalid-host.org/': [dnsError],
    'https://d.org/flaky-dns': [again(), again(), 200],
    'https://d.org/slow': [timeout],
  });
  const how = { fetch: s.fake, sleep };
  const r = async (url) => {
    const x = await checkUrl(url, how);
    return `${x.verdict} ${x.method} ${x.status ?? x.error}`;
  };
  eq(await r('https://a.org/ok'), 'ok HEAD 200', 'HEAD answered: no GET');
  eq(await r('https://a.org/head'), 'ok GET 200', '405 to HEAD: GET');
  eq(await r('https://www.intel.com/x'), 'accepted GET 403', "intel.com's 403, after the GET");
  eq(await r('https://b.org/forbidden'), 'unchecked GET 403', "another host's 403, after the GET");
  eq(await r('https://b.org/head-404'), 'ok GET 200', 'a 404 to HEAD that GET does not confirm');
  eq(await r('https://b.org/gone'), 'failed GET 410', 'a 404 to HEAD and a 410 to GET: failed');
  eq(await r('https://c.org/busy'), 'ok HEAD 200', '429 and 503, retried');
  eq(slept.splice(0), [2000, 15000], "the pauses: the answer's Retry-After, else 5 s then 15 s");
  eq(await r('https://c.org/down'), 'unchecked HEAD 500', 'two retries, then unchecked');
  eq(slept.splice(0), [5000, 15000], 'two pauses');
  eq(await r('https://nowhere.invalid-host.org/'), 'failed HEAD ENOTFOUND', 'a host that does not resolve: failed');
  eq(await r('https://d.org/flaky-dns'), 'ok HEAD 200', "a resolver's EAI_AGAIN, retried");
  eq(await r('https://d.org/slow'), 'unchecked HEAD timeout', 'a timeout: unchecked, not retried');
  slept.splice(0);
  eq(s.calls.filter((c) => c.endsWith('/forbidden')), ['HEAD https://b.org/forbidden', 'GET https://b.org/forbidden'],
    'one HEAD, one GET');
  ok(s.calls.every((c) => /^(HEAD|GET) /.test(c)), 'only HEAD and GET');

  // at most 8 at a time and 2 a host, the hosts in turn, the results in the URLs' order
  let now = 0;
  let most = 0;
  const perHost = new Map();
  let mostHost = 0;
  const slow = async (url) => {
    const host = new URL(url).hostname;
    now++;
    perHost.set(host, (perHost.get(host) ?? 0) + 1);
    most = Math.max(most, now);
    mostHost = Math.max(mostHost, perHost.get(host));
    await new Promise((resolve) => { setTimeout(resolve, 2); });
    now--;
    perHost.set(host, perHost.get(host) - 1);
    return { status: url.endsWith('/7') ? 404 : 200, headers: { get: () => null }, body: null };
  };
  const many = [];
  for (let h = 0; h < 6; h++) for (let i = 0; i < 8; i++) many.push(`https://h${h}.org/${i}`);
  const done = [];
  const results = await checkUrls(many, { fetch: slow, sleep, onResult: (x, n) => done.push(n) });
  eq([most, mostHost], [8, 2], '8 requests at a time, 2 to a host');
  eq(results.map((x) => x.url), many, 'the results in the order of the URLs');
  eq(results.filter((x) => x.verdict === 'failed').length, 6, "each host's 404, confirmed by GET");
  eq(done.at(-1), many.length, 'each result reported as it comes');
  eq(await checkUrls([], { fetch: slow }), [], 'no URL, no request');

  // the summary, and the command line
  const summary = formatSummary(results, { from: new Map([['https://h0.org/7', 'docs/x.mdx']]), pages: 40, registry: 8 });
  ok(summary.startsWith('## External links\n\n48 URLs (40 from the showcases\' pages, 8 from the registry): 42 ok, 0 '
    + 'accepted (403 from intel.com or mpich.org), 0 unchecked, 6 failed.'),
  `the summary's counts: ${summary.split('\n')[2]}`);
  ok(summary.includes('### Failed, by host\n\n- **h0.org** (1)\n  - 404: https://h0.org/7 (docs/x.mdx)'),
    'the failures by host, each with where it is from');
  ok(!summary.includes('Unchecked'), 'no unchecked section without one');

  const lio = () => {
    const o = { cwd: repo, text: '', err: '' };
    o.stdout = { write: (t) => { o.text += t; } };
    o.stderr = { write: (t) => { o.err += t; } };
    return o;
  };
  const listing = lio();
  eq(await linksMain(['--pages', 'test/fixtures/nightly/links', '--no-registry', '--list'], listing), 0, '--list');
  ok(listing.text.endsWith('9 URLs\n') && listing.text.includes('https://www.openmp.org/spec-html/5.2/openmp.html\t'
    + 'test/fixtures/nightly/links/page.mdx\n'), 'the URLs, each with its page, and their count');
  const skipping = lio();
  await linksMain(['--pages', 'test/fixtures/nightly/links', '--no-registry', '--list', '--skip',
    'https://github.com/owner/repo/'], skipping);
  ok(skipping.text.endsWith('7 URLs, 2 skipped\n'), `--skip leaves out a prefix's URLs: ${skipping.text.split('\n').at(-2)}`);
  const summaryFile = path.join(out, 'nightly-links-summary.md');
  fs.writeFileSync(summaryFile, '# Before\n\n');
  const checked = lio();
  const answers = (url) => ({ status: url.includes('wikipedia') ? 404 : 200, headers: { get: () => null }, body: null });
  eq(await linksMain(['--pages', 'test/fixtures/nightly/links', '--no-registry', '--summary', summaryFile],
    { ...checked, fetch: async (url) => answers(url), sleep }), 1, 'a dead link: exit 1');
  ok(checked.err.includes('failed: 404: https://en.wikipedia.org/wiki/Fortran_(programming_language) '
    + '(test/fixtures/nightly/links/page.mdx)'), 'the failure said as it comes, with its page');
  ok(fs.readFileSync(summaryFile, 'utf8').startsWith('# Before\n\n## External links\n\n9 URLs'),
    'the summary appended to the job summary');
  const fine = lio();
  eq(await linksMain(['--pages', 'test/fixtures/nightly/links', '--no-registry'],
    { ...fine, fetch: async () => ({ status: 200, headers: { get: () => null }, body: null }), sleep }), 0,
  'every link answers: exit 0');
  const bad = lio();
  eq(await linksMain(['--pages', 'nowhere'], bad), 2, 'a pages folder that does not exist: exit 2');
  eq(await linksMain(['--frobnicate'], lio()), 2, 'an unknown option: exit 2');
}
