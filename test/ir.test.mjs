// The model frozen at 1.0 (SPEC §3.1): schema/ir-1.json read by test/lib/schema.mjs (which knows the keywords the
// schema uses and throws on any other); the model of every fixture valid against it, and every field of the schema one
// that the parser writes for test/fixtures/ir; readIR (any 1.x, unknown fields kept, another major refused);
// buildOutputs and generate with a model (generate({ ir })); generate --from-ir, to which a fresh dump of
// examples/modern goes round to the pages its sources give, with source blocks only where the files are there, and
// whose 2.0 exits 2 while a 1.9 with a field unknown to it is read; the frozen test/fixtures/ir/modern-1.0.json, when
// release prep has written it, valid and rendered; the search level's log line; and docs/scripts/check-ir.mjs.
import fs from 'node:fs';
import path from 'node:path';
import { buildOutputs, extract, extractFiles, generate, IR_VERSION, readIR } from '../src/index.js';
import { main } from '../src/cli/index.js';
import { logLines } from '../src/emit/generate.js';
import { RenderSetupError, loadRenderer } from '../src/check/render.js';
import { KEYWORDS, compile, validate } from './lib/schema.mjs';
import { IR_SECTION, checkIR, irPage, schemaObjects } from '../docs/scripts/check-ir.mjs';

export default async function ({ ok, eq, here, out }) {
  const repo = path.dirname(here);
  const schemaFile = path.join(repo, 'schema/ir-1.json');
  const schema = JSON.parse(fs.readFileSync(schemaFile, 'utf8'));
  const check = compile(schema);
  // a model as dump writes it: its JSON
  const asJson = (ir) => JSON.parse(JSON.stringify(ir));
  const shown = (errors) => errors.slice(0, 5).map((e) => `${e.path || '(the model)'} ${e.message}`).join('; ');
  const dir = path.join(out, 'ir');
  fs.mkdirSync(dir, { recursive: true });
  // a folder under a repository root of its own (a .git folder), so that no config file is found above it
  let trees = 0;
  const tree = (files = {}) => {
    const t = path.join(dir, `t${++trees}`);
    fs.mkdirSync(path.join(t, '.git'), { recursive: true });
    for (const [name, text] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(t, name)), { recursive: true });
      fs.writeFileSync(path.join(t, name), text);
    }
    return t;
  };
  const run = async (cwd, ...argv) => {
    let stdout = '';
    let stderr = '';
    const io = { cwd, stdout: { write: (s) => { stdout += s; } }, stderr: { write: (s) => { stderr += s; } } };
    return { code: await main(argv, io), stdout, stderr };
  };
  // the files under a folder, relative to it, with their text
  const filesUnder = (top) => {
    const found = {};
    const visit = (d) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) visit(p);
        else found[path.relative(top, p).split(path.sep).join('/')] = fs.readFileSync(p, 'utf8');
      }
    };
    if (fs.existsSync(top)) visit(top);
    return found;
  };

  // ---- the version and the schema's own form
  eq(IR_VERSION, '1.0', 'IR_VERSION is 1.0');
  eq([schema.$schema, schema.$id, schema.title, schema.additionalProperties],
    ['https://json-schema.org/draft/2020-12/schema', 'https://nevensky.github.io/fumadocs-fortran/schema/ir-1.json',
      'FortranIR', false], 'schema/ir-1.json: JSON Schema 2020-12, its id, the model under its type\'s name, closed');
  eq(Object.keys(schema.$defs), ['SourceFile', 'Diagnostic', 'EntityKind', 'FortranType', 'DocBlock', 'UnattachedBlock',
    'Doc', 'Variable', 'TypeParam', 'Use', 'Call', 'Directive', 'Entity'],
  "the schema's definitions are types/model.d.ts's types, by their names");
  // the declarations of types/model.d.ts, member for member, against the schema's fields (the explain-only ones too)
  const dts = fs.readFileSync(path.join(repo, 'types/model.d.ts'), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
  const membersOf = (name) => {
    const at = new RegExp(`export interface ${name} \\{`).exec(dts);
    if (!at) return null;
    let depth = 0;
    let i = at.index + at[0].length - 1;
    const start = i + 1;
    for (; i < dts.length; i++) {
      if (dts[i] === '{') depth++;
      else if (dts[i] === '}' && --depth === 0) break;
    }
    // the members at the interface's own depth
    const body = dts.slice(start, i);
    const names = [];
    let d = 0;
    for (const line of body.split('\n')) {
      const m = /^\s*(\w+)\??:/.exec(line);
      if (m && d === 0) names.push(m[1]);
      for (const c of line) {
        if ('{(<['.includes(c)) d++;
        else if ('})>]'.includes(c) && !(c === '>' && line.includes('=>'))) d--;
      }
    }
    return names;
  };
  for (const { name, fields } of schemaObjects(schema)) {
    const own = fields.filter((f) => !/[.[]/.test(f));
    eq(membersOf(name), own, `${name}: the members types/model.d.ts declares are the schema's fields, in its order`);
  }
  eq(schema.$defs.EntityKind.enum, /export type EntityKind =([^;]*);/.exec(dts)?.[1].match(/'(\w+)'/g).map((k) => k.slice(1, -1)),
    'EntityKind: the kinds of types/model.d.ts');

  // ---- the validator: the keywords it knows, and no other
  eq([...KEYWORDS].sort(), ['$comment', '$defs', '$id', '$ref', '$schema', 'additionalProperties', 'anyOf', 'const',
    'description', 'enum', 'items', 'minimum', 'pattern', 'properties', 'required', 'title', 'type'],
  'test/lib/schema.mjs knows these keywords');
  const throws = (s) => {
    try {
      compile(s);
      return null;
    } catch (e) {
      return e.message;
    }
  };
  ok(/minProperties is not one this validator knows/.test(throws({ type: 'object', minProperties: 1 }) ?? ''),
    'a keyword it does not know throws when the schema is read');
  ok(/oneOf is not one/.test(throws({ $defs: { A: { oneOf: [{ type: 'string' }] } } }) ?? ''),
    'even in a definition no value reaches');
  ok(/is not inside the schema/.test(throws({ $ref: 'https://example.org/x.json' }) ?? '')
    && /points at nothing/.test(throws({ $ref: '#/$defs/Nowhere' }) ?? ''), 'a $ref must point inside the schema');
  const tiny = {
    type: 'object',
    properties: {
      n: { type: 'integer', minimum: 1 }, s: { enum: ['a', 'b'] }, v: { type: 'string', pattern: '^1\\.\\d+$' },
      t: { const: true }, x: { anyOf: [{ $ref: '#/$defs/P' }, { type: 'null' }] }, l: { type: 'array', items: { type: 'string' } },
      m: { type: 'object', additionalProperties: { type: ['string', 'number'] } },
    },
    required: ['n'],
    additionalProperties: false,
    $defs: { P: { type: 'object', properties: { a: { type: 'string' } }, required: ['a'], additionalProperties: false } },
  };
  eq(validate(tiny, { n: 1, s: 'a', v: '1.9', t: true, x: null, l: ['q'], m: { 'a/b': 2 } }), [], 'a valid value: no error');
  eq(validate(tiny, { n: 0.5, s: 'c', v: '2.0', t: false, x: { b: 1 }, l: [3], m: { 'a/b': false }, z: 1 }).map((e) => `${e.path} ${e.message}`), [
    '/n must be integer, not number', '/s must be one of "a", "b", not "c"', '/v must match ^1\\.\\d+$, not "2.0"',
    '/t must be true, not false', "/x must match one of anyOf's 2 schemas", '/l/0 must be string, not integer',
    '/m/a~1b must be string or number, not boolean', '/z is no field of this object',
  ], 'each keyword: the failing value by its JSON Pointer, and what is wrong');
  eq(validate(tiny, {}).map((e) => e.message), ['must have n'], 'required');
  eq(validate(tiny, { n: 0 }).map((e) => e.message), ['must be at least 1, not 0'], 'minimum');

  // ---- every fixture's model is valid
  const fixtureSets = [
    [['fixtures/modern/modern_ford.F90'], { cpp: { macros: { USE_MPI: 1, _OPENMP: 1 } } }],
    [['fixtures/modern/modern_ford.F90'], { cpp: { keepAllBranches: true } }],
    [['fixtures/modern/modern_doxygen.f90'], {}],
    [['fixtures/nasty/nasty.F90'], {}],
    [['fixtures/nasty/nasty.F90'], { cpp: { keepAllBranches: true }, explain: true }],
    [fs.readdirSync(path.join(repo, 'docs/snippets/doc-comments')).filter((f) => /\.f(90)?$/.test(f))
      .map((f) => `../docs/snippets/doc-comments/${f}`), { explain: true }],
    [['../docs/snippets/doc-comments/blocks.f90', 'fixtures/nasty/nasty.F90'],
      { marks: { predocmarkAlt: '>', predocmark: '<', docmarkAlt: '', docmark: '!' } }],
  ];
  const IR_FIXTURES = ['every-field.F90', 'legacy.f', 'main.f90', 'skipped.fypp'].map((f) => `fixtures/ir/${f}`);
  const ownSets = [
    [IR_FIXTURES, { cpp: { macros: { USE_MPI: 1 } } }],
    [IR_FIXTURES, { cpp: { keepAllBranches: true } }],
    [IR_FIXTURES, { cpp: { macros: { USE_MPI: 1 } }, explain: true }],
  ];
  const models = [];
  for (const [files, o] of [...fixtureSets, ...ownSets]) {
    const ir = asJson(extractFiles(files.map((f) => path.join(here, f)), { root: here, ...o }));
    models.push(ir);
    const errors = check(ir);
    eq(errors.length, 0, `${files.length > 1 ? `${files.length} files from ${path.dirname(files[0])}` : files[0]} `
      + `(${JSON.stringify(o)}): its model is valid: ${shown(errors)}`);
  }
  // the folders of the fixtures, read as generate reads them
  const folders = [
    ['../examples/modern', {}], ['../examples/modern', { explain: true }], ['fixtures/check/project', {}],
    ['fixtures/pages', {}], ['fixtures/init/cpp', {}], ['fixtures/preprocess/project', { cpp: { includeDirs: ['include'] } }],
  ];
  for (const [folder, o] of folders) {
    const ir = asJson(await extract({ root: path.join(here, folder), ...o }));
    models.push(ir);
    const errors = check(ir);
    eq(errors.length, 0, `${folder} (${JSON.stringify(o)}): its model is valid: ${shown(errors)}`);
  }
  // the preprocessor commands, run by the stand-in of test/preprocess.test.mjs
  const pre = path.join(dir, 'preprocess');
  fs.cpSync(path.join(here, 'fixtures/preprocess/project'), pre, { recursive: true });
  const fake = path.join(here, 'fixtures/preprocess/fake.mjs');
  const preIr = asJson(await extract({ root: pre, fypp: { command: [process.execPath, fake, '-I', 'include'] },
    cpp: { command: [process.execPath, fake, '--mode', 'cpp'] } }));
  models.push(preIr);
  eq([[...new Set(preIr.files.map((f) => f.preprocessor ?? '-'))].sort(), check(preIr).length], [['-', 'command', 'fypp'], 0],
    'the model of files a fypp and a cpp command ran on is valid');

  // ---- every field of the schema is one the parser writes for these models (so the schema holds none that is dead)
  const covered = new Map();
  const note = (name, field) => {
    if (!covered.has(name)) covered.set(name, new Set());
    covered.get(name).add(field);
  };
  const defOf = (ref) => ref.split('/').pop();
  const walk = (s, v, name, prefix) => {
    if (s.$ref) {
      walk(schema.$defs[defOf(s.$ref)], v, defOf(s.$ref), '');
      return;
    }
    if (s.anyOf) {
      const ref = s.anyOf.find((b) => b.$ref);
      if (ref && v !== null && typeof v === 'object') walk(ref, v, name, prefix);
      return;
    }
    if (!v || typeof v !== 'object' || Array.isArray(v)) return;
    if (s.properties) {
      for (const [k, x] of Object.entries(v)) {
        const sub = s.properties[k];
        if (!sub) continue;
        note(name, `${prefix}${k}`);
        if (sub.properties) walk(sub, x, name, `${prefix}${k}.`);
        else if (sub.items?.properties) for (const y of x) walk(sub.items, y, name, `${prefix}${k}[].`);
        else if (sub.items) for (const y of x) walk(sub.items, y, name, '');
        else walk(sub, x, name, '');
      }
    } else if (typeof s.additionalProperties === 'object') {
      for (const x of Object.values(v)) walk(s.additionalProperties, x, name, '');
    }
  };
  for (const ir of models) walk(schema, ir, schema.title, '');
  const unwritten = schemaObjects(schema).flatMap(({ name, fields }) => fields.filter((f) => !covered.get(name)?.has(f))
    .map((f) => `${name}.${f}`));
  eq(unwritten, [], 'every field of the schema is written for the fixtures (test/fixtures/ir gives the rare ones)');

  // ---- readIR: any 1.x, with fields it does not know; another major refused
  const modern = models.find((m) => m.files.some((f) => f.path === 'src/tridiag.f'));
  const text = JSON.stringify(modern);
  const fromText = readIR(text);
  eq(fromText, modern, 'readIR(text): the model its JSON holds');
  ok(readIR(fromText) === fromText, 'readIR(object): the object itself, checked');
  const future = { ...modern, irVersion: '1.9', later: { added: 'in 1.9' } };
  eq(readIR(future).later, { added: 'in 1.9' }, 'readIR: a 1.9 model is read, with a field this reader does not know kept');
  eq(readIR({ ...modern, irVersion: '1.0-draft' }).irVersion, '1.0-draft', "readIR: 0.1's 1.0-draft is a 1.x");
  const refused = (x) => {
    try {
      readIR(x);
      return null;
    } catch (e) {
      return `${e.code}: ${e.message}`;
    }
  };
  eq([refused({ ...modern, irVersion: '2.0' }), refused({ ...modern, irVersion: '0.9' }), refused({ ...modern, irVersion: 'x' })], [
    'ir-version: IR version 2.0 is not supported (this reader takes 1.x)',
    'ir-version: IR version 0.9 is not supported (this reader takes 1.x)',
    'ir-version: IR version x is not supported (this reader takes 1.x)',
  ], 'readIR: another major version is refused, with SPEC §3.1\'s message');
  eq([refused('{"irVersion": '), refused([]), refused({ files: [] }), refused({ ...modern, entities: [] }),
    refused({ ...modern, files: undefined }), refused({ irVersion: '1.0', files: [], entities: {} })], [
    `ir-invalid: not an IR: the text is not JSON (${(() => {
      try {
        JSON.parse('{"irVersion": ');
      } catch (e) {
        return e.message.split('\n')[0];
      }
      return '';
    })()})`,
    'ir-invalid: not an IR: a JSON object is expected', 'ir-invalid: not an IR: it has no irVersion',
    'ir-invalid: not an IR: entities should be an object', 'ir-invalid: not an IR: files should be a list',
    'ir-invalid: not an IR: diagnostics should be a list',
  ], 'readIR: what is no model is refused, saying why');

  // ---- buildOutputs and generate with a model: no source read, the same files
  const copy = tree();
  fs.cpSync(path.join(repo, 'examples/modern'), copy, { recursive: true });
  const sourceRun = await buildOutputs({ root: copy, out: 'api' });
  const model = asJson(sourceRun.ir);
  const modelRun = await buildOutputs({ root: copy, out: 'api', ir: model, sources: ['nowhere'] });
  eq([...modelRun.files.keys()], [...sourceRun.files.keys()], 'buildOutputs({ ir }): the files the sources give');
  eq([...modelRun.files].filter(([k, v]) => sourceRun.files.get(k) !== v).map(([k]) => k), [],
    'buildOutputs({ ir }): each with the text the sources give');
  eq([modelRun.ir === model, modelRun.diagnostics], [true, sourceRun.diagnostics],
    'buildOutputs({ ir }): the model given, its diagnostics, and no no-sources warning for the sources it does not read');
  const fromJs = await generate({ root: copy, out: 'api-js', ir: JSON.stringify(model) });
  eq(fromJs.written.sort(), [...sourceRun.files.keys()].filter((k) => !k.endsWith('.fumadocs-fortran.json'))
    .map((k) => k.slice('api/'.length)).sort(), "generate({ ir }) with the model's JSON writes the pages the sources give");
  // every output from a model: the reference's pages and manifest (with its inventory), FORD's pages and media, and
  // modules.json in the site's public folder
  const project = path.join(dir, 'pages');
  fs.cpSync(path.join(here, 'fixtures/pages'), project, { recursive: true });
  fs.mkdirSync(path.join(project, 'public'), { recursive: true });
  const every = { root: project, sources: ['src'], out: 'content/docs/api', siteUrl: 'https://example.org/site',
    public: 'public', pages: { dir: 'doc', out: 'content/docs/guide', baseUrl: '/docs/guide', media: 'doc/media' } };
  const everyBySources = await buildOutputs(every);
  const everyByModel = await buildOutputs({ ...every, ir: asJson(everyBySources.ir) });
  const keys = [...everyBySources.files.keys()];
  const same = (a, b) => (typeof a === 'string' ? a === b : b instanceof Uint8Array && Buffer.from(a).equals(Buffer.from(b)));
  ok(keys.some((k) => k.startsWith('content/docs/guide/')) && keys.some((k) => k.startsWith('content/docs/api/media/'))
    && keys.includes('public/docs/api/modules.json')
    && JSON.parse(everyBySources.files.get('content/docs/api/.fumadocs-fortran.json')).inventory?.entities.length > 0,
  `the pages fixture gives every kind of output: ${keys.join(', ')}`);
  eq([...everyByModel.files.keys()], keys, 'buildOutputs({ ir }): every output, the guides, the media and modules.json too');
  eq(keys.filter((k) => !same(everyBySources.files.get(k), everyByModel.files.get(k))), [],
    'buildOutputs({ ir }): each output as the sources give it');
  let thrown = null;
  try {
    await buildOutputs({ root: copy, out: 'api-2', ir: { ...model, irVersion: '2.0' } });
  } catch (e) {
    thrown = e;
  }
  eq([thrown?.code, fs.existsSync(path.join(copy, 'api-2'))], ['ir-version', false], 'buildOutputs({ ir }) of a 2.0 model throws');

  // ---- generate --from-ir: a fresh dump of examples/modern goes round to the pages its sources give
  const dumped = await run(copy, 'dump', '-o', 'ir.json');
  const irText = fs.readFileSync(path.join(copy, 'ir.json'), 'utf8');
  const fresh = JSON.parse(irText);
  eq([dumped.code, fresh.irVersion, fresh.files.map((f) => f.path).sort()],
    [0, '1.0', ['src/modern_doxygen.f90', 'src/modern_ford.F90', 'src/tridiag.f']], 'dump -o ir.json: the model, at 1.0');
  eq(check(fresh).length, 0, `a fresh dump of examples/modern is valid: ${shown(check(fresh))}`);
  const bySources = await run(copy, 'generate', '-o', 'api-src');
  const byModel = await run(copy, 'generate', '--from-ir', 'ir.json', '-o', 'api-ir');
  ok(bySources.code === 0 && byModel.code === 0 && byModel.stderr === bySources.stderr
    && /^(\d+) files \(\1 changed, 0 removed\) from 3 sources in \d+ ms(; \d+ diagnostics?)?\n(search: .*\n)?$/
      .test(byModel.stdout),
  `generate --from-ir: exit 0, the counts, the diagnostics the sources give: ${byModel.stdout}${byModel.stderr}`);
  const srcPages = filesUnder(path.join(copy, 'api-src'));
  const irPages = filesUnder(path.join(copy, 'api-ir'));
  eq(Object.keys(irPages), Object.keys(srcPages), 'generate --from-ir: the files the sources give');
  eq(Object.keys(irPages).filter((f) => irPages[f] !== srcPages[f]), [], 'generate --from-ir: each byte for byte');
  ok(Object.values(srcPages).some((t) => /```f90 lineNumbers=\d+\n/.test(t)), 'the pages have source blocks');
  // elsewhere, without the sources: links to the lines instead of source blocks
  const away = tree({ 'ir.json': irText });
  const linked = await run(away, 'generate', '--from-ir', 'ir.json', '-o', 'api', '--repo', 'https://example.org/team/code');
  const awayPages = filesUnder(path.join(away, 'api'));
  const solver = awayPages['solver_kernels.mdx'] ?? '';
  const linkOnly = new RegExp('<FortranSource file="src/modern_ford\\.F90" line=\\{\\d+\\} lineEnd=\\{\\d+\\} '
    + 'href="https://example\\.org/team/code/blob/main/src/modern_ford\\.F90#L\\d+-L\\d+" />');
  ok(linked.code === 0 && linked.stderr === bySources.stderr && Object.keys(awayPages).length === Object.keys(srcPages).length
    && !Object.values(awayPages).some((t) => /```f(90|77) lineNumbers=/.test(t)) && linkOnly.test(solver),
  `--from-ir where the files are not: every page, each entity linking to its lines: ${linked.stderr}`);
  // a model from a later 1.x, with fields this reader does not know
  const later = { ...fresh, irVersion: '1.9', provenance: { tool: 'a later producer' } };
  const firstId = Object.keys(later.entities)[0];
  later.entities = { ...later.entities, [firstId]: { ...later.entities[firstId], score: 3 } };
  fs.writeFileSync(path.join(copy, 'ir-1.9.json'), JSON.stringify(later));
  const read19 = await run(copy, 'generate', '--from-ir', 'ir-1.9.json', '-o', 'api-19');
  const pages19 = filesUnder(path.join(copy, 'api-19'));
  ok(read19.code === 0 && Object.keys(pages19).every((f) => pages19[f] === srcPages[f])
    && Object.keys(pages19).length === Object.keys(srcPages).length,
  `--from-ir with a 1.9 model and fields unknown to it: read, the same pages: ${read19.stderr}`);
  // another major version: exit 2, nothing written
  fs.writeFileSync(path.join(copy, 'ir-2.0.json'), JSON.stringify({ ...fresh, irVersion: '2.0' }));
  const two = await run(copy, 'generate', '--from-ir', 'ir-2.0.json', '-o', 'api-20');
  eq([two.code, two.stdout, two.stderr, fs.existsSync(path.join(copy, 'api-20'))],
    [2, '', 'fumadocs-fortran: IR version 2.0 is not supported (this reader takes 1.x)\n', false],
    'generate --from-ir with a 2.0 model: exit 2, SPEC §3.1\'s message, nothing written');
  fs.writeFileSync(path.join(copy, 'not.json'), '{ "irVersion": "1.0", ');
  const bad = await run(copy, 'generate', '--from-ir', 'not.json', '-o', 'api-bad');
  ok(bad.code === 2 && /^fumadocs-fortran: not an IR: the text is not JSON \(.+\)\n$/.test(bad.stderr)
    && !fs.existsSync(path.join(copy, 'api-bad')), `--from-ir with a file that is not JSON: exit 2: ${bad.stderr}`);
  eq([(await run(copy, 'generate', '--from-ir', 'src', '-o', 'x')).code, (await run(copy, 'generate', '--from-ir', 'src',
    '-o', 'x')).stderr.startsWith('fumadocs-fortran: cannot read src: ')], [2, true], '--from-ir with a folder: exit 2');

  // ---- the frozen fixture (written at release prep, SPEC §3.7, and never regenerated): valid, and its pages render
  let renderer = null;
  try {
    renderer = await loadRenderer(repo);
  } catch (e) {
    if (!(e instanceof RenderSetupError)) throw e;
    console.log(`the models' pages are not rendered: ${e.message}`);
  }
  const validAndRendered = async (ir, label) => {
    const errors = check(asJson(ir));
    eq(errors.length, 0, `${label}: valid against schema/ir-1.json: ${shown(errors)}`);
    const built = await buildOutputs({ root: path.join(repo, 'examples/modern'), out: path.join(dir, 'rendered'), ir });
    ok(built.pages.length > 0, `${label}: its pages are built`);
    if (!renderer) return;
    const failures = [];
    for (const p of built.pages) {
      try {
        await renderer.render({ path: path.join(dir, 'rendered', p.path), mdx: p.mdx });
      } catch (e) {
        failures.push(`${p.path}: ${String(e?.message ?? e).split('\n')[0]}`);
      }
    }
    eq(failures, [], `${label}: each of its ${built.pages.length} pages renders`);
  };
  await validAndRendered(fresh, 'a fresh dump of examples/modern');
  const frozen = path.join(here, 'fixtures/ir/modern-1.0.json');
  if (fs.existsSync(frozen)) {
    const ir = readIR(fs.readFileSync(frozen, 'utf8'));
    eq(ir.irVersion, '1.0', 'test/fixtures/ir/modern-1.0.json is a 1.0 model');
    await validAndRendered(ir, 'test/fixtures/ir/modern-1.0.json');
  } else console.log('test/fixtures/ir/modern-1.0.json is not there yet (release prep writes it): its checks skipped');

  // ---- the log lines: the split, then the search level that auto chose
  eq([logLines({ pages: 2, parts: 7 }, { level: 'arguments', bytes: 9_812_345 }), logLines(undefined, { level: 'full',
    bytes: 31_234 }), logLines({ pages: 1, parts: 3 }), logLines({ pages: 0, parts: 0 }, { level: 'entities', bytes: 12_400_000 })],
  [['split 2 pages into 7 parts', 'search: arguments (9.8 MB of index projected)'],
    ['search: full (0.031 MB of index projected)'], ['split 1 page into 3 parts'],
    ['search: entities (12 MB of index projected; no level is within 8 MB)']],
  'logLines: the split line, then the level auto chose with its projected index in MB, and when none is within 8 MB');

  // ---- check-ir: the IR section of agents/api.mdx against the schema
  eq(path.relative(repo, irPage).split(path.sep).join('/'), 'docs/content/docs/agents/api.mdx', "check-ir's page");
  const objects = schemaObjects(schema);
  ok(objects[0].name === 'FortranIR' && objects[0].fields.includes('generator.version')
    && objects.find((o) => o.name === 'Entity').fields.includes('commons[].members') && !objects.some((o) => o.name === 'EntityKind'),
  'schemaObjects: the model and each definition with fields, a field written out in place by its path');
  const table = (fields) => ['| Field | Meaning |', '| --- | --- |', ...fields.map((f) => `| \`${f}\` | … |`)].join('\n');
  const pageText = (objs, extra = '') => [
    '---', 'title: Low-level API', '---', '', '## Reading [#reading]', '', '| `irVersion` | not in the section |', '',
    `## The model as JSON [#${IR_SECTION}]`, '', 'Some prose.', '',
    ...objs.flatMap((o) => [`### ${o.name}`, '', table(o.fields), '']), extra, '## Next [#next]', '', '| `nope` | after |', '',
  ].join('\n');
  const page = path.join(dir, 'api.mdx');
  fs.writeFileSync(page, pageText(objects, '### The freeze audit\n\n| `project` | dropped |\n'));
  const clean = checkIR({ page });
  eq([clean.length, clean.counts.objects, clean.counts.fields], [0, 13, objects.reduce((n, o) => n + o.fields.length, 0)],
    `check-ir: a section with a table for each object passes: ${clean.join('; ')}`);
  const short = objects.map((o) => (o.name === 'Entity' ? { ...o, fields: [...o.fields.filter((f) => f !== 'lineEnd'), 'score'] }
    : o)).filter((o) => o.name !== 'Call');
  fs.writeFileSync(page, pageText(short));
  const where = path.relative(repo, page).split(path.sep).join('/');
  const lines = fs.readFileSync(page, 'utf8').split('\n');
  const lineOf = (t) => lines.indexOf(t) + 1;
  eq(checkIR({ page }), [
    `${where}:${lineOf(`## The model as JSON [#${IR_SECTION}]`)}: no ### Call in the IR section, for the fields of Call in `
      + 'schema/ir-1.json',
    `${where}:${lineOf('### Entity')}: ### Entity lacks lineEnd, which Entity has in schema/ir-1.json`,
    `${where}:${lineOf('| `score` | … |')}: ### Entity has score, which Entity lacks in schema/ir-1.json`,
  ], 'check-ir: an object without its section, a field the table lacks, and one the schema lacks');
  fs.writeFileSync(page, '---\ntitle: x\n---\n\n## The model [#model]\n');
  eq(checkIR({ page }), [`${where}: no ## section with the id ir (## … [#ir]), for the fields of schema/ir-1.json`],
    'check-ir: a page without the section');
  eq(checkIR({ page: path.join(dir, 'none.mdx') }), [`${path.relative(repo, path.join(dir, 'none.mdx')).split(path.sep)
    .join('/')}: missing`], 'check-ir: no page');
}
