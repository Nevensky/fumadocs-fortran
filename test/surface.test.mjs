// What a reader of the package sees besides the pages: the command line's help (the commands, the options they share,
// each command's own), its messages and counts, and each entry point's exports, which are the names its types declare,
// no more and no fewer.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

export default async function ({ ok, eq, here, out }) {
  const root = path.dirname(here);
  const bin = path.join(root, 'bin/fumadocs-fortran.js');
  const dir = path.join(out, 'surface');
  fs.mkdirSync(dir, { recursive: true });
  const run = (...args) => spawnSync(process.execPath, [bin, ...args], { cwd: dir, encoding: 'utf8' });
  const put = (name, text) => fs.writeFileSync(path.join(dir, name), text);
  const page = (folder, name) => {
    try {
      return fs.readFileSync(path.join(dir, folder, name), 'utf8');
    } catch {
      return '';
    }
  };

  // ---- the help: the commands there are, the options they share, and each command's own
  const help = run('--help').stdout;
  const commands = /\nCommands:\n((?: {2}.*\n)+)/.exec(help)?.[1] ?? '';
  eq(commands.split('\n').filter((l) => /^ {2}\S/.test(l)).map((l) => l.trim().split(/\s/)[0]),
    ['dump', 'generate', 'check', 'doctor', 'init', 'trim-export'], 'the help lists the commands there are');
  ok(!/\bv0\.\d|\bM\d\b/.test(help), 'the help names no milestone');
  ok(/\nReading options \(dump, generate, check and doctor\):\n/.test(help) && help.includes('\n  --fixed-length N ')
    && /\nConfig options \(dump, generate, check and doctor\):\n/.test(help) && help.includes('\n  --strict '),
  'the help lists the reading options, --fixed-length among them, the config options and --strict, with the commands '
    + 'that take them');
  ok(!/\n {2}(?:--title|--summary|--clean|--from-ir)\b/.test(help), "the help leaves each command's own options to its help");
  const dumpHelp = run('dump', '--help').stdout;
  const genHelp = run('generate', '--help').stdout;
  ok(dumpHelp.includes('\n  --summary ') && !/\n {2}--title\b/.test(dumpHelp) && genHelp.includes('\n  --title TEXT ')
    && !/\n {2}--summary\b/.test(genHelp) && /\nReading options:\n[\s\S]*\n {2}--fixed-length N /.test(genHelp),
  "each command's help lists the options it takes, generate's the reading options, --fixed-length among them");
  ok(genHelp.includes('\n  --from-ir FILE ') && /\n--from-ir takes a model of any IR version 1\.x/.test(genHelp),
    "generate's help: --from-ir FILE, and its note");
  // the options that set a configuration key are those src/cli/args.js builds from KEYS (src/config/defaults.js): in
  // every command, the spec of the key's row (check's -o in its own words), whose summary its help says word for word
  const { KEY_OPTIONS } = await import('../src/cli/args.js');
  const { COMMANDS } = await import('../src/cli/index.js');
  const keyed = new Map(KEY_OPTIONS.map((s) => [s.key, s]));
  const SPEC = ['key', 'flag', 'alias', 'value', 'repeat', 'parse', 'choices', 'group'];
  const unlike = COMMANDS.flatMap((c) => c.options.filter((o) => o.key).filter((o) => {
    const s = keyed.get(o.key);
    return !s || SPEC.some((p) => o[p] !== s[p]) || (o.summary !== s.summary && `${c.name} ${o.key}` !== 'check output.dir');
  }).map((o) => `${c.name} ${o.flag}`));
  eq(unlike, [], "each command's options that set a configuration key are the ones its KEYS row gives");
  const flat = (s) => String(s).replace(/\s+/g, ' ');
  const unsaid = COMMANDS.flatMap((c) => {
    const text = flat(run(c.name, '--help').stdout);
    return c.options.filter((o) => o.key && !text.includes(flat(o.summary))).map((o) => `${c.name} ${o.flag}`);
  });
  eq(unsaid, [], "each command's help says its configuration options in their rows' words");
  const repoLine = 'link each entity to its lines in this GitHub repository (URL/blob/REV/FILE#L10-L20)';
  ok(new RegExp(`\\n {2}--repo URL +${repoLine.replace(/[()/]/g, '\\$&')}\\n`).test(genHelp) && !genHelp.includes('GitLab'),
    '--repo: the help names the link form generate writes, GitHub\'s');

  // generate takes --fixed-length: past column 72 the header goes on, so with the default the unit is a main program
  put('long.f', `      SUBROUTINE LONG(A,${' '.repeat(49)}B)\n      REAL A, B\n      END\n`);
  const fixed = run('generate', 'long.f', '-o', 'f132', '--fixed-length', '132');
  const cut = run('generate', 'long.f', '-o', 'f72');
  ok(fixed.status === 0 && page('f132', 'long.mdx').includes('LONG') && cut.status === 0 && !page('f72', 'long.mdx'),
    'generate reads --fixed-length, as the help says');

  // --repo and --rev: GitHub's form, URL/blob/REV/FILE#Lfirst-Llast
  put('one.f90', 'module one\ncontains\n  subroutine s()\n  end subroutine s\nend module one\n');
  const repo = run('generate', 'one.f90', '-o', 'repo', '--repo', 'https://example.org/team/code/', '--rev', 'v1.0');
  ok(repo.status === 0 && page('repo', 'one.mdx').includes('https://example.org/team/code/blob/v1.0/one.f90#L3-L4'),
    '--repo links each entity to its lines in GitHub\'s form, on any host');

  // ---- messages
  const unknown = run('gen');
  eq([unknown.status, unknown.stderr], [2, 'fumadocs-fortran: unknown command gen; the commands are dump, generate, '
    + 'check, doctor, init and trim-export\n'], 'gen: an unknown command, and the commands there are');
  // a fypp source is skipped with a warning that says what to do, and the counts read as English
  put('macros.fypp', '#:set KINDS = ["sp", "dp"]\nmodule m\nend module m\n');
  const fypp = run('generate', 'macros.fypp', '-o', 'fypp');
  const singular = /^\d+ files \(\d+ changed, 0 removed\) from 1 source in \d+ ms; 1 diagnostic\n$/;
  // without the line that names the search level auto chose (SPEC §0.6 item 2)
  const countsOf = (stdout) => stdout.replace(/^search: [a-z]+ \(\d+(?:\.\d+)? MB of index projected\)\n/m, '');
  ok(fypp.status === 0 && singular.test(countsOf(fypp.stdout)),
    `generate counts 1 source and 1 diagnostic in the singular: ${JSON.stringify(fypp.stdout)}`);
  eq(fypp.stderr, 'macros.fypp:1: warning: fypp source skipped: run fypp first, and give fumadocs-fortran the Fortran '
    + 'it writes [fypp]\n', 'the fypp warning names no setting that does not exist');
  put('tiny.f90', 'subroutine tiny(); end subroutine tiny\n');
  const total = run('dump', '--summary', 'tiny.f90').stdout.trim().split('\n').pop();
  ok(/^1 file, 1 line, 1 entity, 0 diagnostics, \d+ ms$/.test(total),
    `dump --summary: 1 file, 1 line, 1 entity: ${total}`);
  const two = run('dump', '--summary', 'tiny.f90', 'one.f90').stdout.trim().split('\n').pop();
  ok(/^2 files, 6 lines, 3 entities, 0 diagnostics, \d+ ms$/.test(two), `and the plural above 1: ${two}`);

  // ---- each entry point exports what its types declare
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  // the values a .d.ts file declares: its own, and those it re-exports with export * and export { … } from, read from
  // the files they name (types/index.d.ts re-exports types/{extract,pages,model,config}.d.ts); an interface or a type
  // is no export of the module
  const declared = (file, seen = new Set()) => {
    const abs = path.resolve(root, file);
    if (seen.has(abs)) return [];
    seen.add(abs);
    const text = fs.readFileSync(abs, 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
    const target = (from) => path.join(path.dirname(abs), from.replace(/\.js$/, '.d.ts'));
    const names = [...text.matchAll(/^export (?:declare )?(?:const|function|class|let|var) (\w+)/gm)].map((m) => m[1]);
    for (const m of text.matchAll(/^export \* from ['"]([^'"]+)['"]/gm)) names.push(...declared(target(m[1]), seen));
    for (const m of text.matchAll(/^export \{([^}]*)\} from ['"]([^'"]+)['"]/gm)) {
      const there = new Set(declared(target(m[2])));
      for (const spec of m[1].split(',').map((x) => x.trim()).filter(Boolean)) {
        const [name, as = name] = spec.split(/\s+as\s+/);
        if (there.has(name)) names.push(as);
      }
    }
    return [...new Set(names)].sort();
  };
  const own = declared('types/index.d.ts');
  ok(['extract', 'buildPages', 'IR_VERSION', 'readIR', 'defineConfig', 'katexMacros'].every((n) => own.includes(n))
    && !own.includes('ExtractOptions') && !own.includes('Config'),
  'types/index.d.ts declares, through the files it re-exports, the reading, the pages, the model, the config and the '
    + 'maths helpers, and no interface as a value');
  // fumadocs-fortran/remark: remarkFortran, its own folder in the package, with no static import of fumadocs-core (it
  // loads its stringifier when there is one), so that any unified pipeline can use it
  eq([pkg.exports['./remark'], pkg.files.includes('remark'), declared('types/remark.d.ts')],
    [{ types: './types/remark.d.ts', default: './remark/index.js' }, true, ['remarkFortran']],
    'fumadocs-fortran/remark: an entry point, with its types, whose folder the package holds, and that declares remarkFortran');
  // fumadocs-fortran/schema/ir-1.json: the model's schema (JSON Schema 2020-12), a file of the package's own folder
  let irSchema = null;
  try {
    irSchema = JSON.parse(fs.readFileSync(path.join(root, pkg.exports['./schema/ir-1.json'] ?? 'schema/ir-1.json'), 'utf8'));
  } catch {
    // not there, or not JSON: the check below says so
  }
  eq([pkg.exports['./schema/ir-1.json'], pkg.files.includes('schema'), irSchema?.$schema, irSchema?.title],
    ['./schema/ir-1.json', true, 'https://json-schema.org/draft/2020-12/schema', 'FortranIR'],
    'fumadocs-fortran/schema/ir-1.json: an entry point to the schema of the model, whose folder the package holds');
  const statics = fs.readdirSync(path.join(root, 'remark')).filter((f) => f.endsWith('.js'))
    .filter((f) => /^import\b[^;]*?from\s+['"]fumadocs-core/m.test(fs.readFileSync(path.join(root, 'remark', f), 'utf8')));
  eq(statics, [], 'no module of remark/ imports fumadocs-core statically');
  // fumadocs-fortran/mdx has a module of its own for browsers, which load it as it is: with the same names, and without a
  // module of Node.js or a package
  const { browser } = pkg.exports['./mdx'];
  ok(browser && Object.keys(pkg.exports['./mdx']).join() === 'types,browser,default',
    'fumadocs-fortran/mdx has a module for browsers, before the one that every other reader gets');
  const loaded = [path.join(root, browser)];
  const outside = [];
  for (const file of loaded) { // which grows as its modules are read
    for (const [, from] of fs.readFileSync(file, 'utf8').matchAll(/^(?:import|export)\b(?:[^;'"=]*\bfrom)?\s*['"]([^'"]+)['"]/gm)) {
      const next = path.join(path.dirname(file), from);
      if (!from.startsWith('.')) outside.push(from);
      else if (!loaded.includes(next)) loaded.push(next);
    }
  }
  eq([outside, loaded.map((file) => path.basename(file))], [[], ['mdx.browser.js', 'schema.js']],
    'which imports no module of Node.js and no package');
  eq(Object.keys(await import(pathToFileURL(loaded[0]).href)).sort(), declared(pkg.exports['./mdx'].types),
    'and exports the names its types declare');
  for (const [entry, target] of Object.entries(pkg.exports)) {
    if (typeof target !== 'object' || !target.types) continue;
    let mod;
    try {
      mod = await import(pathToFileURL(path.join(root, target.default)).href);
    } catch (e) {
      // ./react needs React, which the package does not depend on
      console.log(`exports of ${entry} not checked: ${e.message.split('\n')[0]}`);
      continue;
    }
    eq(Object.keys(mod).sort(), declared(target.types), `${entry}: its exports are the names ${target.types} declares`);
  }
}
