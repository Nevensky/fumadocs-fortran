// The command line (src/cli/, SPEC §2.1): the dispatcher, today's messages and exit codes (all but the one with no
// command, which is now 2), each command's help, --flag=value, the values checked, the repeatable flags, the
// configuration it reads (a config file found from a sub-folder, --config, --ford, --root), each row of the exit-code
// table (generate --from-ir's and check's among them) and the lines generate prints after its counts. Most runs call
// main() in this process; a few run the binary. test/ir.test.mjs has the rest of --from-ir.
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { main, COMMANDS } from '../src/cli/index.js';
import { parseArgs, firstOperand, READING, CONFIG, OUTPUT, KEY_OPTIONS, GLOBAL, UsageError } from '../src/cli/args.js';
import { resolveOptions, SETUP_ERRORS, isSetupError } from '../src/cli/config.js';
import { failed, setupErrors, diagnosticLine } from '../src/cli/report.js';
import { optionText } from '../src/cli/help.js';
import { KEYS, CONFIG_ERRORS } from '../src/config/index.js';

export default async function ({ ok, eq, here, out }) {
  const repo = path.dirname(here);
  const bin = path.join(repo, 'bin/fumadocs-fortran.js');
  const version = JSON.parse(fs.readFileSync(path.join(repo, 'package.json'), 'utf8')).version;
  // a folder of files under a repository root of its own (a .git folder), so that discovery stops there
  let trees = 0;
  const tree = (files = {}) => {
    const dir = path.join(out, 'cli', `t${++trees}`);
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
  // its message, after `fumadocs-fortran: `
  const said = (r) => r.stderr.replace(/^fumadocs-fortran: /, '').trimEnd();
  // generate's standard output without the line that names the search level auto chose (SPEC §0.6 item 2), which
  // these checks do not look at
  const counts = (r) => r.stdout.replace(/^search: [a-z]+ \(\d+(?:\.\d+)? MB of index projected\)\n/m, '');
  const read = (dir, file) => {
    try {
      return fs.readFileSync(path.join(dir, file), 'utf8');
    } catch {
      return null;
    }
  };
  const config = (obj) => `/** @type {import('fumadocs-fortran').Config} */\nexport default ${JSON.stringify(obj)};\n`;
  const ONE = 'module one\ncontains\n  subroutine s()\n  end subroutine s\nend module one\n';
  const TWO = 'module two\nend module two\n';
  const FYPP = '#:set KINDS = ["sp", "dp"]\nmodule m\nend module m\n';
  const OPEN = 'module open\n';
  const base = tree({ 'one.f90': ONE, 'macros.fypp': FYPP, 'open.f90': OPEN, 'empty/.keep': '' });

  // ---- no command, --help, --version: the "none" row of the exit codes
  const help = await run(base, '--help');
  eq([help.code, help.stderr], [0, ''], '--help: exit 0');
  ok(help.stdout.startsWith('Usage: fumadocs-fortran <command> [options]\n'), '--help: the usage first');
  const commands = /\nCommands:\n((?: {2}\S.*\n(?: {4,}\S.*\n)*)+)/.exec(help.stdout)?.[1] ?? '';
  eq(commands.split('\n').filter((l) => /^ {2}\S/.test(l)).map((l) => l.trim().split(/\s/)[0]),
    ['dump', 'generate', 'check', 'doctor', 'init', 'trim-export'], '--help lists every command');
  eq((await run(base, '-h')).stdout, help.stdout, '-h is --help');
  for (const v of ['--version', '-v']) {
    eq(await run(base, v), { code: 0, stdout: `${version}\n`, stderr: '' }, `${v} prints the version`);
  }
  eq((await run(base, 'dump', '--version')).stdout, `${version}\n`, '--version after a command too');
  const none = await run(base);
  eq([none.code, none.stdout, none.stderr], [2, help.stdout, ''], 'no command: the help, exit 2 (was 1)');
  eq([(await run(base, '-D', 'X')).code, (await run(base, '-D', 'X')).stdout], [2, help.stdout],
    'options and no command: the help, exit 2');

  // ---- today's messages, word for word, and their exit code 2
  const cmdList = 'dump, generate, check, doctor, init and trim-export';
  const messages = [
    [['frob'], `unknown command frob; the commands are ${cmdList}`],
    [['gen'], `unknown command gen; the commands are ${cmdList}`],
    [['dump', '--frob'], 'unknown option --frob'],
    [['--frob', 'dump'], 'unknown option --frob'],
    [['dump', '--frob=1'], 'unknown option --frob'],
    [['frob', '--frob'], 'unknown option --frob'],
    [['dump', '-'], 'unknown option -'],
    [['dump', '--'], 'unknown option --'],
    [['dump', '-ofile.json'], 'unknown option -ofile.json'],
    [['dump', '-I'], '-I needs a value'],
    [['generate', '-o'], '-o needs a value'],
    [['generate', '--title'], '--title needs a value'],
    [['generate', '--math', 'tex'], '--math takes katex or code'],
    [['generate', '--source', 'none'], '--source takes embed or link'],
    [['generate', '--library-cards', 'off'], '--library-cards takes registry or none'],
    [['generate', '--links', 'mpi'], '--links takes library=provider pairs, comma-separated, such as mpi=mpich, not mpi'],
    [['generate', '--links', 'pvm=x'], '--links: unknown library "pvm"; the libraries are lapack (BLAS and LAPACK), '
      + 'scalapack (with PBLAS, BLACS, its tools and REDIST), mpi, openmp, openacc and intrinsics'],
    [['generate', '--links', 'mpi=lam'], '--links: mpi takes openmpi, mpich or standard, not "lam"'],
    // units is new, so the message names it
    [['generate', '--graphs', 'dot'], '--graphs takes mermaid, none or units'],
    // new checks of values
    [['dump', '--form', 'modern'], '--form takes free or fixed'],
    [['dump', '--fixed-length', '80'], '--fixed-length takes 0, 72 or 132, not 80'],
    [['dump', '--fixed-length=wide'], '--fixed-length takes 0, 72 or 132, not wide'],
    [['generate', '--split', '0'], '--split takes a size such as 256k, 1m or 300000 (bytes), or none, not 0'],
    [['generate', '--split', '12x'], '--split takes a size such as 256k, 1m or 300000 (bytes), or none, not 12x'],
    [['generate', '--search', 'fast'], '--search takes auto, full, arguments or entities'],
    [['generate', '--display', 'public,secret'],
      '--display takes public, protected and private, comma-separated, not public,secret'],
    [['generate', '--source-max-lines', 'many'], '--source-max-lines takes a number of lines, not many'],
    [['dump', '-D', '1X'], '-D takes NAME or NAME=VALUE, not 1X'],
    [['dump', '-D1X'], '-D takes NAME or NAME=VALUE, not 1X'],
    // a switch takes no value
    [['generate', '--clean=yes'], '--clean takes no value'],
    [['dump', '--strict=true'], '--strict takes no value'],
    // an option of another command
    [['dump', '--title', 'T'], '--title is an option of generate and check, not of dump'],
    [['generate', '--summary'], '--summary is an option of dump, not of generate'],
    [['check', '--clean'], '--clean is an option of generate, not of check'],
    [['trim-export', '--strict'], '--strict is an option of dump, generate, check and doctor, not of trim-export'],
    [['init', '-DX'], '-D is an option of dump, generate, check and doctor, not of init'],
    // --from-ir: a model instead of the sources
    [['generate', '--from-ir'], '--from-ir needs a value'],
    [['dump', '--from-ir', 'x.json'], '--from-ir is an option of generate, not of dump'],
    [['generate', '--from-ir', 'missing.json'], 'IR file not found: missing.json'],
    [['generate', '--from-ir', 'x.json', '--watch'], '--from-ir reads no sources, so --watch has nothing to watch'],
    [['generate', '--from-ir', 'x.json', 'src'], '--from-ir takes no paths, not src: the model comes from x.json'],
    // --summary prints counts, so -o has nothing to write
    [['dump', '--summary', '-o', 'counts.txt', 'one.f90'], '--summary prints counts, not the model: it takes no --out'],
  ];
  for (const [argv, message] of messages) {
    const r = await run(base, ...argv);
    eq([r.code, said(r), r.stdout], [2, message, ''], `fumadocs-fortran ${argv.join(' ')}`);
  }
  ok(!fs.existsSync(path.join(base, 'counts.txt')), 'dump --summary -o: nothing written');
  // a mistake wins over --help, as it always did; --help with an unknown command prints the help
  eq([(await run(base, '--frob', '--help')).code, said(await run(base, '--help', '--frob'))], [2, 'unknown option --frob'],
    'a mistake in the options wins over --help');
  eq([(await run(base, 'frob', '--help')).code, (await run(base, 'frob', '--help')).stdout], [0, help.stdout],
    '--help with an unknown command: the help, exit 0, as before');

  // ---- each command's help lists only the options it takes
  const everySpec = [...new Map([...COMMANDS.flatMap((c) => c.options), ...GLOBAL].map((s) => [optionText(s), s]))
    .values()];
  const listsOption = (text, spec) => new RegExp(`\\n {2}${optionText(spec).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?: {2,}|\\n)`)
    .test(text);
  for (const c of COMMANDS) {
    const r = await run(base, c.name, '--help');
    ok(r.code === 0 && r.stdout.startsWith(`Usage: fumadocs-fortran ${c.usage}`), `${c.name} --help: exit 0, its usage`);
    const takes = new Set([...c.options, GLOBAL[0]].map(optionText));
    const wrong = everySpec.filter((s) => listsOption(r.stdout, s) !== takes.has(optionText(s))).map(optionText);
    eq(wrong, [], `${c.name} --help lists the options it takes, and no other`);
    eq((await run(base, '--help', c.name)).stdout, r.stdout, `--help before ${c.name}: its help too`);
  }
  // the main help: the commands, the shared groups, --strict, and no command's own option
  // by the option's text: init's own --root DIR stands for CONFIG's in everySpec, which keeps the last spec of a text
  const shared = new Set([...READING, ...CONFIG, ...GLOBAL].map(optionText));
  eq(everySpec.filter((s) => listsOption(help.stdout, s) !== shared.has(optionText(s))).map(optionText), [],
    '--help lists the reading options, the config options (--config, --ford, --root), --strict, --help and --version');
  ok(/\nReading options \(dump, generate, check and doctor\):\n/.test(help.stdout)
    && /\nConfig options \(dump, generate, check and doctor\):\n/.test(help.stdout),
  '--help names the commands that take each group');
  ok(['--config FILE', '--ford FILE', '--root DIR', '--strict'].every((t) => CONFIG.some((s) => optionText(s) === t))
    && CONFIG.length === 4, 'the config options are --config FILE, --ford FILE, --root DIR and --strict');
  ok(help.stdout.split('\n').every((l) => l.length <= 120), 'the help wraps at 120 columns');
  const gen = (await run(base, 'generate', '--help')).stdout;
  ok(/\n {2}--repo URL +link each entity to its lines in this GitHub repository \(URL\/blob\/REV\/FILE#L10-L20\)\n/.test(gen),
    "generate's help: --repo in its words");
  ok(['--description TEXT', '--default-open', '--clean', '--watch', '--from-ir FILE'].every((t) => new RegExp(`\\n {2}${t} `)
    .test(gen)), "generate's help: the new flags --description, --default-open, --clean, --watch and --from-ir FILE");

  // ---- the options generated from KEYS: every row with a flag, by its key
  eq(KEY_OPTIONS.map((s) => s.key).sort(), KEYS.filter((k) => k.flag).map((k) => k.key).sort(),
    'each KEYS row with a flag is an option');
  for (const s of KEY_OPTIONS) {
    const row = KEYS.find((k) => k.key === s.key);
    ok(s.flag === row.flag && s.alias === row.alias && s.value === row.value && s.summary === row.summary
      && !!s.repeat === !!row.repeat, `${s.flag}: as its KEYS row ${row.key} says`);
  }
  eq([...OUTPUT.map((s) => s.flag)].filter((f) => !generateTakes(f)), [], 'generate takes every output option');
  function generateTakes(flag) {
    return COMMANDS.find((c) => c.name === 'generate').options.some((s) => s.flag === flag);
  }
  ok(COMMANDS.find((c) => c.name === 'dump').options.every((s) => !s.key || !s.key.startsWith('output.')),
    "dump's -o is its own option, not output.dir");

  // ---- the parser: --flag=value, attached short options, operands, repeatable flags, the last value
  const specs = [...COMMANDS.find((c) => c.name === 'generate').options, ...GLOBAL];
  const p = parseArgs(['--title=Hello', 'src', '-DA', '-D', 'B=2', '-Iinc', '-I', 'inc2', '--exclude', 'x/**',
    '--exclude=y/**', '--links', 'mpi=mpich', '--links=openmp=6.0', '--display', 'public', '--display', 'private',
    '--fixed-length=132', '--graphs', 'units', '--split', 'none', '--library-cards', 'none', '--default-open', 'lib'],
  specs);
  eq([p._, p['output.title'], p['cpp.macros'], p['cpp.includeDirs'], p['sources.exclude'], p['hpc.links'],
    p['output.display'], p['sources.fixedLength'], p['output.graphs'], p['output.split'], p['hpc.cards'],
    p['output.defaultOpen']],
  [['src', 'lib'], 'Hello', { A: true, B: '2' }, ['inc', 'inc2'], ['x/**', 'y/**'], { mpi: 'mpich', openmp: '6.0' },
    ['private'], 132, 'units', false, false, true],
  'parseArgs: --flag=value, -DNAME and -Idir, operands; the repeatable flags add, any other option takes its last value');
  eq(firstOperand(['-o', 'x', '--title=T', '-DA', 'generate', 'src'], specs), 4,
    'the command is the first operand: an option\'s value is none');
  let thrown = null;
  try {
    parseArgs(['--nope'], specs);
  } catch (e) {
    thrown = e;
  }
  ok(thrown instanceof UsageError && thrown.code === 'usage', 'a mistake throws a UsageError');

  // ---- --flag=value, options before the command, and the values written
  const eqRun = await run(base, '--out=o1', 'generate', 'one.f90', '--title=Hello', '--description=A test.',
    '--default-open', '--base-url=/docs/x');
  const o1 = read(base, 'o1/index.mdx') ?? '';
  ok(eqRun.code === 0 && o1.startsWith('---\ntitle: "Hello"\ndescription: "A test."\n'),
    `--flag=value, and options before the command: ${said(eqRun)}`);
  eq(JSON.parse(read(base, 'o1/meta.json') ?? '{}').defaultOpen, true, '--default-open opens the folder in the sidebar');
  ok(o1.includes('href="/docs/x/one"'), '--base-url=URL');

  // ---- dump and generate: their output, as before
  const dumped = await run(base, 'dump', 'one.f90');
  const ir = JSON.parse(dumped.stdout || '{}');
  eq([dumped.code, ir.files?.map((f) => f.path), dumped.stderr], [0, ['one.f90'], ''], 'dump: the model as JSON, exit 0');
  const sum = await run(base, 'dump', '--summary', 'one.f90');
  ok(sum.code === 0 && /\n\n1 file, 5 lines, 2 entities, 0 diagnostics, \d+ ms\n$/.test(sum.stdout), `dump --summary: ${sum.stdout}`);
  const toFile = await run(base, 'dump', 'one.f90', '-o', 'one.json');
  ok(toFile.code === 0 && toFile.stdout === '' && JSON.parse(read(base, 'one.json') ?? '{}').files?.length === 1,
    'dump -o FILE writes the JSON there');
  const generated = await run(base, 'generate', 'one.f90', '-o', 'g1');
  ok(generated.code === 0 && /^(\d+) files \(\1 changed, 0 removed\) from 1 source in \d+ ms\n$/.test(counts(generated))
    && generated.stderr === '', `generate: its counts, exit 0: ${generated.stdout}`);
  const again = await run(base, 'generate', 'one.f90', '-o', 'g1');
  ok(/^\d+ files \(0 changed, 0 removed\) from 1 source in \d+ ms\n$/.test(counts(again)), 'a second run changes nothing');
  // generate and check count the same files, the manifest among them
  const checkedG1 = await run(base, 'check', 'one.f90', '-o', 'g1');
  eq([checkedG1.code, /^(\d+) files checked /.exec(checkedG1.stdout)?.[1], fs.readdirSync(path.join(base, 'g1')).length],
    [0, /^(\d+) files /.exec(again.stdout)?.[1], Number(/^(\d+) files /.exec(again.stdout)?.[1])],
  `generate and check count the same files, the manifest among them: ${again.stdout}${checkedG1.stdout}`);
  const warned = await run(base, 'generate', 'macros.fypp', '-o', 'g2');
  ok(warned.code === 0 && /; 1 diagnostic\n$/.test(counts(warned)) && warned.stderr === 'macros.fypp:1: warning: fypp '
    + 'source skipped: run fypp first, and give fumadocs-fortran the Fortran it writes [fypp]\n',
  `generate: a diagnostic as FILE:LINE: SEVERITY: MESSAGE [CODE], exit 0: ${warned.stdout}${warned.stderr}`);
  eq(diagnosticLine({ file: 'src', line: 0, severity: 'warning', message: 'no such file or folder', code: 'no-sources' }),
    'src: warning: no such file or folder [no-sources]', 'a diagnostic of a whole path has no line');

  // ---- --clean on the command line
  fs.writeFileSync(path.join(base, 'g1', 'orphan.mdx'), '---\ntitle: x\n---\n\n{/* Generated by fumadocs-fortran from '
    + 'gone.f90. Do not edit. */}\n');
  fs.writeFileSync(path.join(base, 'g1', 'notes.mdx'), '---\ntitle: Notes\n---\n\nWritten by hand.\n');
  const cleaned = await run(base, 'generate', 'one.f90', '-o', 'g1', '--clean');
  // every file is written again but the manifest, whose text is the same (the orphan was not listed in it)
  const cleanedCounts = /^(\d+) files \((\d+) changed, 1 removed\)/.exec(cleaned.stdout);
  ok(cleaned.code === 0 && Number(cleanedCounts?.[2]) === Number(cleanedCounts?.[1]) - 1 && !read(base, 'g1/orphan.mdx')
    && read(base, 'g1/notes.mdx') !== null, `generate --clean: what fumadocs-fortran wrote goes, a page written by hand stays: ${cleaned.stdout}`);

  // ---- no-sources: a path that does not exist, a folder with no Fortran file
  const missing = await run(base, 'dump', 'nowhere');
  eq([missing.code, missing.stderr], [0, 'nowhere: warning: no such file or folder [no-sources]\n'],
    'dump: a missing path is a no-sources warning on standard error');
  const empty = await run(base, 'generate', 'empty', '-o', 'g3');
  ok(empty.code === 0 && /from 0 sources in \d+ ms; 1 diagnostic\n$/.test(counts(empty))
    && empty.stderr === 'empty: warning: no Fortran file in this folder [no-sources]\n',
  `generate: a folder with no Fortran file is a no-sources warning: ${empty.stdout}${empty.stderr}`);

  // ---- the exit codes of each command (SPEC §2.1's table)
  // dump: 0 the model printed; 1 an error diagnostic, and with --strict a warning; 2 usage or setup
  eq((await run(base, 'dump', 'open.f90')).code, 0, 'dump: a warning, exit 0');
  eq((await run(base, 'dump', 'open.f90', '--strict')).code, 1, 'dump --strict: a warning, exit 1');
  eq((await run(base, 'dump', 'nowhere', '--strict')).code, 1, 'dump --strict: a no-sources warning, exit 1');
  eq((await run(base, 'dump', '--frob')).code, 2, 'dump: a usage error, exit 2');
  const noConfig = await run(base, 'dump', '--config', 'missing.mjs');
  eq([noConfig.code, said(noConfig)], [2, 'config file not found: missing.mjs'], 'dump: a setup error, exit 2');
  ok(failed([{ severity: 'error' }], { errors: true }) && !failed([{ severity: 'warning' }], { errors: true })
    && failed([{ severity: 'warning' }], { errors: true, strict: true }) && !failed([{ severity: 'info' }], { strict: true }),
  "dump's rule: an error diagnostic fails the run (exit 1), a warning only with strict, an info never");
  // generate: 0 written; 1 with --strict a warning or an error; 2 usage or setup
  eq((await run(base, 'generate', 'open.f90', '-o', 'g4')).code, 0, 'generate: a warning, exit 0');
  const strictGen = await run(base, 'generate', 'open.f90', '-o', 'g4', '--strict');
  ok(strictGen.code === 1 && /open\.f90:1: warning: .* \[unclosed\]/.test(strictGen.stderr)
    && /; 1 diagnostic\n$/.test(counts(strictGen)), 'generate --strict: a warning, the pages written, exit 1');
  ok(!failed([{ severity: 'error' }]) && failed([{ severity: 'error' }], { strict: true })
    && failed([], { strict: true, warnings: ['ford.md: x'] }),
  "generate's rule: an error diagnostic fails the run only with strict, as a configuration's warning does");
  const unwritable = await run(base, 'generate', 'one.f90', '-o', 'one.f90/out');
  eq([unwritable.code, said(unwritable), unwritable.stdout], [2, 'cannot write one.f90/out: not a directory', ''],
    'generate: an output folder that cannot be written is a setup error, exit 2');
  const unwritableDump = await run(base, 'dump', 'one.f90', '-o', 'one.f90/x.json');
  eq([unwritableDump.code, said(unwritableDump)], [2, 'cannot write one.f90/x.json: not a directory'],
    'dump -o: a file that cannot be written, exit 2');
  // generate --from-ir: 0 from a model that dump wrote; 2 for a model of another major version, nothing written
  eq((await run(base, 'dump', 'one.f90', '-o', 'model.json')).code, 0, 'dump -o model.json');
  const fromIr = await run(base, 'generate', '--from-ir', 'model.json', '-o', 'g7');
  ok(fromIr.code === 0 && /^\d+ files \(\d+ changed, 0 removed\) from 1 source in \d+ ms\n$/.test(counts(fromIr))
    && read(base, 'g7/one.mdx') === read(base, 'g1/one.mdx'), `generate --from-ir: the pages of the model, exit 0: ${fromIr.stdout}`);
  fs.writeFileSync(path.join(base, 'model2.json'), JSON.stringify({ ...JSON.parse(read(base, 'model.json')), irVersion: '2.0' }));
  const major = await run(base, 'generate', '--from-ir', 'model2.json', '-o', 'g8');
  eq([major.code, said(major), read(base, 'g8/index.mdx')], [2, 'IR version 2.0 is not supported (this reader takes 1.x)', null],
    'generate --from-ir: a model of another major version, exit 2, nothing written');
  // the lines generate prints about its pages after its counts: a page over the budget split into parts
  const many = tree({ 'many.f90': `module many\ncontains\n${['a', 'b', 'c'].map((x) => `  !> Procedure ${x}, documented at `
    + `some length so that the page goes over the budget.\n  subroutine ${x}(v)\n    real, intent(in) :: v !! a value\n  `
    + `end subroutine ${x}\n`).join('')}end module many\n` });
  const split = await run(many, 'generate', 'many.f90', '-o', 'api', '--split', '1k');
  ok(split.code === 0 && /^\d+ files \(\d+ changed, 0 removed\) from 1 source in \d+ ms(; \d+ diagnostics?)?\nsplit 1 page into \d+ parts\n$/
    .test(counts(split)), `generate: the split line after the counts: ${split.stdout}`);
  // the search level: with auto (the default) the level it chose, last; with a level set, no line
  const auto = await run(many, 'generate', 'many.f90', '-o', 'api', '--split', '1k');
  const full = await run(many, 'generate', 'many.f90', '-o', 'api', '--split', '1k', '--search', 'full');
  ok(/\nsplit 1 page into \d+ parts\nsearch: (full|arguments|entities) \(\d+(\.\d+)? MB of index projected\)\n$/
    .test(auto.stdout), `generate: the search level auto chose, after the split line: ${auto.stdout}`);
  ok(full.code === 0 && !/^search: /m.test(full.stdout), `generate --search full: no search line: ${full.stdout}`);
  const noFord = await run(base, 'generate', '--ford', 'missing.md', '-o', 'g5');
  eq([noFord.code, said(noFord), read(base, 'g5/index.mdx')], [2, 'FORD project file not found: missing.md', null],
    'generate: a FORD project file named that is missing, exit 2, nothing written');
  // every command is built: init without a site, and trim-export without a folder, are usage errors
  const noSite = await run(base, 'init');
  eq([noSite.code, said(noSite), noSite.stdout], [2, 'no Fumadocs site found: neither docs nor the working folder has a '
    + "package.json that depends on fumadocs-mdx; --site names the site's folder", ''],
  'init: no site found, exit 2, nothing written');
  const noOut = await run(base, 'trim-export');
  eq([noOut.code, said(noOut), noOut.stdout], [2, 'trim-export needs the folder of a static export, such as out', ''],
    'trim-export: no folder named, exit 2');
  // check: 0 when the files are what generate writes; 1 when one differs; 2 for a setup error
  const checked = tree({ 'fumadocs-fortran.config.mjs': config({ sources: { dirs: ['src'] }, output: { dir: 'api' } }),
    'src/one.f90': ONE });
  eq((await run(checked, 'generate')).code, 0, 'check: the reference generated');
  const same = await run(checked, 'check');
  eq([same.code, same.stderr], [0, ''], 'check: the files are what generate writes, exit 0');
  fs.appendFileSync(path.join(checked, 'api/one.mdx'), '\nEdited by hand.\n');
  eq((await run(checked, 'check')).code, 1, 'check: a file differs, exit 1');
  eq([(await run(checked, 'check', '--config', 'missing.mjs')).code], [2], 'check: a setup error, exit 2');
  // the setup errors: the configuration's, a preprocessor that cannot start, an output that cannot be written
  eq([...SETUP_ERRORS].sort(), [...CONFIG_ERRORS, 'preprocessor-missing', 'output-unwritable'].sort(),
    'SETUP_ERRORS: the configuration errors, preprocessor-missing and output-unwritable');
  const diags = [{ code: 'fypp', severity: 'warning' }, { code: 'preprocessor-missing', severity: 'error' }];
  eq(setupErrors(diags).map((d) => d.code), ['preprocessor-missing'], 'a preprocessor-missing diagnostic is a setup error');
  ok(isSetupError({ code: 'config-key' }) && !isSetupError({ code: 'ENOENT' }) && !isSetupError(null),
    'isSetupError: by the code');

  // ---- the configuration: a config file in a parent folder, found from a sub-folder
  const proj = tree({
    'fumadocs-fortran.config.mjs': config({ sources: { dirs: ['src'] }, output: { dir: 'site/api', title: 'From the config' } }),
    'src/one.f90': ONE, 'src/two.f90': TWO, 'sub/deeper/.keep': '',
  });
  const found = await run(path.join(proj, 'sub/deeper'), 'generate');
  ok(found.code === 0 && / from 2 sources in /.test(found.stdout)
    && (read(proj, 'site/api/index.mdx') ?? '').startsWith('---\ntitle: "From the config"\n'),
  `a config file in a parent folder, found from a sub-folder: its paths against its folder: ${found.stdout}${found.stderr}`);
  // paths given on the command line are against the working folder, and replace the config's
  const given = await run(path.join(proj, 'src'), 'generate', 'one.f90', '--title', 'Given');
  ok(given.code === 0 && /from 1 source/.test(given.stdout)
    && (read(proj, 'site/api/index.mdx') ?? '').startsWith('---\ntitle: "Given"\n'),
  'paths and options on the command line: against the working folder, over the config');
  // --config names another file; a bad key in it is a setup error
  fs.writeFileSync(path.join(proj, 'other.mjs'), config({ sources: { dirs: ['src/two.f90'] }, output: { dir: 'other' } }));
  const other = await run(proj, 'generate', '--config', 'other.mjs');
  ok(other.code === 0 && /from 1 source/.test(other.stdout) && read(proj, 'other/two.mdx') !== null,
    '--config FILE: that file instead of the one found');
  fs.writeFileSync(path.join(proj, 'bad.mjs'), config({ outptu: { dir: 'x' } }));
  const bad = await run(proj, 'dump', '--config=bad.mjs');
  eq([bad.code, said(bad)], [2, 'bad.mjs: unknown key outptu'], 'a config file with an unknown key: exit 2');
  // --ford: a FORD project file's settings; its warnings, which --strict fails on
  const fordTree = tree({ 'doc/ford.md': 'project: From FORD\nsrc_dir: ../src\nfpp_extensions: F90\n', 'src/one.f90': ONE });
  const ford = await run(fordTree, 'generate', '--ford', 'doc/ford.md', '-o', 'api');
  ok(ford.code === 0 && (read(fordTree, 'api/index.mdx') ?? '').startsWith('---\ntitle: "From FORD"\n')
    && /from 1 source/.test(ford.stdout) && /^fumadocs-fortran: warning: .*fpp_extensions/m.test(ford.stderr),
  `--ford FILE: its settings, against its folder, and its warnings: ${ford.stdout}${ford.stderr}`);
  // the configuration's warning counts in the count line, generate's and check's
  const fordCheck = await run(fordTree, 'check', '--ford', 'doc/ford.md', '-o', 'api');
  ok(/ ms; 1 configuration warning\n/.test(ford.stdout)
    && /^\d+ files checked .* ms; 1 configuration warning\n/.test(fordCheck.stdout)
    && /^(\d+) files /.exec(ford.stdout)?.[1] === /^(\d+) files checked/.exec(fordCheck.stdout)?.[1],
  `the configuration's warning is counted, and both commands count the same files: ${ford.stdout}${fordCheck.stdout}`);
  eq((await run(fordTree, 'generate', '--ford', 'doc/ford.md', '-o', 'api', '--strict')).code, 1,
    "--strict: a configuration's warning fails the run");
  // --root: the defaults against it, the paths given against the working folder
  const rooted = tree({ 'proj/src/one.f90': ONE });
  const r1 = await run(rooted, 'generate', '--root', 'proj');
  ok(r1.code === 0 && read(rooted, 'proj/content/docs/api/one.mdx') !== null && /from 1 source/.test(r1.stdout),
    '--root DIR: the sources and the output folder by default under it');

  // ---- repeatable flags add to the config's lists; the other options replace the config's values
  const lists = tree({
    'fumadocs-fortran.config.mjs': config({
      cpp: { macros: { C: 1 }, includeDirs: ['inc1'] }, sources: { exclude: ['old/**'] },
      output: { display: ['public'] }, hpc: { links: { mpi: 'mpich' } },
    }),
  });
  const dumpCmd = COMMANDS.find((c) => c.name === 'dump');
  const genCmd = COMMANDS.find((c) => c.name === 'generate');
  const flags = parseArgs(['-I', 'inc2', '-DA', '--exclude', 'new/**'], dumpCmd.options);
  const resolved = await resolveOptions(dumpCmd, flags, { cwd: lists });
  eq([resolved.generate.cpp.includeDirs, resolved.generate.cpp.macros, resolved.generate.exclude],
    [[path.join(lists, 'inc1'), path.join(lists, 'inc2')], { C: 1, A: true }, ['old/**', 'new/**']],
    'resolveOptions: -I, -D and --exclude add to the config\'s lists');
  const over = await resolveOptions(genCmd, parseArgs(['--display', 'private', '--links', 'openmp=6.0', 'src'],
    genCmd.options), { cwd: lists });
  eq([over.generate.display, over.generate.hpc.links, over.generate.sources],
    [['private'], { mpi: 'mpich', openmp: '6.0' }, [path.join(lists, 'src')]],
    'resolveOptions: --display replaces the config\'s list, --links merges, the paths are sources.dirs');
  const deep = path.join(lists, 'deep');
  fs.mkdirSync(deep, { recursive: true });
  eq((await resolveOptions(dumpCmd, { _: ['x.f90'] }, { cwd: deep })).generate.sources, [path.join(deep, 'x.f90')],
    'resolveOptions: an operand against the working folder');
  eq((await resolveOptions({ options: [] }, { _: ['x.f90'] }, { cwd: deep })).generate.sources, [lists],
    'resolveOptions: the operands of a command without paths are no sources');

  // ---- the binary: exit codes through the process, and a large model to a pipe
  const proc = (...argv) => spawnSync(process.execPath, [bin, ...argv], { cwd: base, encoding: 'utf8' });
  const bare = proc();
  eq([bare.status, bare.stdout], [2, help.stdout], 'the binary: no command, the help and exit 2');
  eq([proc('--version').status, proc('--version').stdout], [0, `${version}\n`], 'the binary: --version');
  const piped = spawnSync(process.execPath, [bin, 'dump', path.join(repo, 'examples/modern/src')],
    { cwd: base, encoding: 'utf8', maxBuffer: 1 << 26 });
  let model = null;
  try {
    model = JSON.parse(piped.stdout);
  } catch {
    // not JSON: the check below says so
  }
  ok(piped.status === 0 && model?.files?.length > 0, 'the binary: the whole model through a pipe, exit 0');
  eq([proc('frob').status, proc('frob').stderr], [2, `fumadocs-fortran: unknown command frob; the commands are ${cmdList}\n`],
    'the binary: a message and exit 2');
  // a reader that closes the pipe before the end, as grep -q can: the run ends as it does otherwise
  const early = (argv, both) => new Promise((resolve) => {
    const child = spawn(process.execPath, [bin, ...argv], { cwd: base });
    let stderr = '';
    child.stderr.on('data', (d) => { stderr += d; });
    child.stdout.destroy();
    if (both) child.stderr.destroy();
    child.on('exit', (code) => resolve([code, stderr]));
  });
  const [sources, unread] = [path.join(repo, 'examples/modern/src'), path.join(base, 'unread')];
  eq([await early(['generate', sources, '-o', unread]), fs.existsSync(path.join(unread, 'index.mdx')),
    await early(['dump', sources]), await early(['frob'], true)], [[0, ''], true, [0, ''], [2, '']],
  'the binary: a closed pipe, exit 0 with the pages written, and 2 for a message that nothing reads');
}
