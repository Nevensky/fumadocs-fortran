// Preprocessor commands (src/source/command.js, SPEC §1.7): fypp.command and cpp.command run from the root on the
// files that need them, here with a stand-in for both (test/fixtures/preprocess/fake.mjs) that writes a file with line
// markers; the markers map the model back to the files' own lines; a command that fails, and one that cannot be
// started; .fypp files found in folders; the built-in cpp untouched without cpp.command; extractFiles and parseSource
// run no command; commands at most as many at a time as Node may use CPUs; GNU cpp itself where it is installed.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { extract, extractFiles, parseSource, discover } from '../src/index.js';
import {
  commandArgs, fyppArgs, preprocessors, preprocessorFor, includedFiles, runPreprocessors, pool, parallelism,
  definesOpenMP, marksFile,
} from '../src/source/command.js';

export default async function ({ ok, eq, here, out }) {
  const repo = path.dirname(here);
  const fixtures = path.join(here, 'fixtures', 'preprocess');
  const fake = path.join(fixtures, 'fake.mjs');
  const node = process.execPath;
  const nodeName = path.basename(node);
  let n = 0;
  // a project of its own: the fixture's files (src/kinds.fypp, which includes include/helpers.fypp, src/legacy.F90,
  // src/plain.f90) and `files`
  const project = (files = {}) => {
    const dir = path.join(out, 'preprocess', `p${++n}`);
    fs.cpSync(path.join(fixtures, 'project'), dir, { recursive: true });
    for (const [name, text] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
      fs.writeFileSync(path.join(dir, name), text);
    }
    return dir;
  };
  // the stand-in's runs, as its --log FILE records them: { cwd, args }
  const runs = (log) => (fs.existsSync(log)
    ? fs.readFileSync(log, 'utf8').trim().split('\n').map((line) => JSON.parse(line)) : []);
  const entity = (ir, id) => ir.entities[id] ?? {};
  const where = (e) => `${e.file}:${e.line}-${e.lineEnd ?? e.line}`;
  const args = (e) => (e.args ?? []).map((a) => `${a.name}: ${a.type?.text}`);
  const fypp = (log, ...more) => ({ command: [node, fake, '--log', log, '-I', 'include', ...more] });
  const cppCommand = (log, ...more) => [node, fake, '--mode', 'cpp', '--log', log, ...more];

  // ---- the commands, their arguments and the files each runs on
  eq([commandArgs('fypp  -DMAXRANK=4 -I include '), commandArgs(['python3', 'fypp.py', '', '-n']), commandArgs(''),
    commandArgs(undefined)], [['fypp', '-DMAXRANK=4', '-I', 'include'], ['python3', 'fypp.py', '-n'], [], []],
  'a command: a string split at blanks, or an argument list as it is');
  eq([fyppArgs(['fypp', '-DX']), fyppArgs(['fypp', '-n']), fyppArgs(['fypp', '--line-numbering', '-DX'])],
    [['fypp', '-DX', '--line-numbering'], ['fypp', '-n'], ['fypp', '--line-numbering', '-DX']],
    'fypp gets --line-numbering, unless it has it or -n');
  const both = preprocessors({ fypp: { command: 'fypp -DX' }, cpp: { command: ['cpp', '-E'] } });
  eq([both.fypp.argv, [...both.fypp.extensions], both.cpp.argv, both.fypp.kind, both.cpp.kind],
    [['fypp', '-DX', '--line-numbering'], ['fypp'], ['cpp', '-E'], 'fypp', 'command'],
    'fypp.command (default extensions fypp) and cpp.command, named fypp and command in the model');
  eq([preprocessors({}), preprocessors({ fypp: { command: '' }, cpp: { command: [], macros: { A: 1 } } })],
    [null, null], 'no command, or an empty one: none runs');
  const kind = (hooks, file, text) => preprocessorFor(file, text, hooks)?.kind ?? null;
  const onF90 = preprocessors({ fypp: { command: 'fypp', extensions: ['F90'] }, cpp: { command: 'cpp' } });
  const cppOnly = preprocessors({ cpp: { command: 'cpp' } });
  const DIRECTIVES = '#ifdef X\n#endif\n';
  eq([kind(both, '/p/a.fypp', 'module a\nend module\n'), kind(both, '/p/a.f90', '#:set X = 1\n'),
    kind(both, '/p/a.f90', 'x = ${y}$\n'), kind(both, '/p/a.F90', DIRECTIVES), kind(both, '/p/a.f90', 'end\n'),
    kind(onF90, '/p/a.F90', DIRECTIVES), kind(onF90, '/p/a.fypp', 'end\n')],
  ['fypp', 'fypp', 'fypp', 'command', null, 'fypp', 'fypp'],
  'fypp runs on .fypp files, on its extensions and on fypp syntax; cpp.command on the other files with directives');
  eq([kind(cppOnly, '/p/a.fypp', DIRECTIVES), kind(cppOnly, '/p/a.F90', `#:if X\n${DIRECTIVES}#:endif\n`)],
    [null, null], 'a fypp source never goes to cpp.command');
  {
    const root = project();
    const marked = '# 0 "src/legacy.F90"\n# 0 "<built-in>"\n# 1 "/usr/include/stdc-predef.h" 1 3 4\n'
      + '# 1 "include/helpers.fypp" 1\nx\n#line 4 "src/plain.f90"\ny\n# 9 "./src/legacy.F90" 2\n# 2 "gone.h" 1\n';
    eq(includedFiles(marked, path.join(root, 'src/legacy.F90'), root).map((f) => path.relative(root, f)),
      [path.join('include', 'helpers.fypp'), path.join('src', 'plain.f90')],
      'the files a command included: those its markers name, not the file itself, a system header or no file');
  }

  // ---- fypp through extract(): its output read, the lines mapped back to the .fypp file and the file it includes
  {
    const root = project();
    const log = path.join(root, 'fypp.log');
    const ir = await extract({ root, sources: ['src'], fypp: fypp(log) });
    eq(ir.files, [
      { path: 'src/kinds.fypp', preprocessor: 'fypp', form: 'free', lines: 17, includes: ['include/helpers.fypp'] },
      { path: 'src/legacy.F90', form: 'free', cpp: true, lines: 18, inactiveLines: 5 },
      { path: 'src/plain.f90', form: 'free', lines: 5 },
    ], 'the .fypp file is found in the folder and read from fypp\'s output, with the file it includes; the others as '
      + 'before');
    eq(['module:kinds_m', 'module:kinds_m/procedure:add_sp', 'module:kinds_m/procedure:add_dp',
      'module:kinds_m/procedure:twice'].map((id) => where(entity(ir, id))),
    ['src/kinds.fypp:3-17', 'src/kinds.fypp:10-14', 'src/kinds.fypp:10-14', 'include/helpers.fypp:2-6'],
    'the markers map each entity to its lines in the fypp source, and in the file it includes');
    const addDp = entity(ir, 'module:kinds_m/procedure:add_dp');
    eq([args(entity(ir, 'module:kinds_m/procedure:add_sp')), args(addDp), addDp.doc?.blocks?.[0]],
      [['a: real(sp)', 'b: real(sp)'], ['a: real(dp)', 'b: real(dp)'],
        { dir: 'before', line: 9, lines: [' Adds b to a, in dp.'] }],
      'a procedure written once for each kind, with its doc comment');
    eq(ir.diagnostics, [], 'no diagnostics');
    const r = runs(log);
    eq([r.length, r[0]?.cwd === fs.realpathSync(root), r[0]?.args.slice(-2)],
      [1, true, ['--line-numbering', 'src/kinds.fypp']],
      'fypp ran once, from the root, on the file relative to it, with --line-numbering added');

    // with -n, nothing is added; a file of another extension in fypp's syntax goes through fypp too
    const root2 = project({ 'src/loop.f90': 'module loop_m\ncontains\n#:for k in [a, b]\n  subroutine s_${k}$()\n'
      + '  end subroutine s_${k}$\n#:endfor\nend module loop_m\n' });
    const log2 = path.join(root2, 'fypp.log');
    const ir2 = await extract({ root: root2, sources: ['src/loop.f90'], fypp: fypp(log2, '-n') });
    eq([runs(log2).map((x) => x.args.filter((a) => a === '-n' || a === '--line-numbering')), ir2.files[0].preprocessor,
      ['s_a', 's_b'].map((s) => where(entity(ir2, `module:loop_m/procedure:${s}`)))],
    [[['-n']], 'fypp', ['src/loop.f90:4-5', 'src/loop.f90:4-5']],
    'with -n, no --line-numbering is added; a .f90 file in fypp\'s syntax goes through fypp');
  }

  // ---- cpp.command in place of the built-in cpp; the built-in one untouched without it
  {
    const root = project();
    const log = path.join(root, 'cpp.log');
    // the folder, whose .fypp file is not found without fypp.command, and that file named
    const options = { root, sources: ['src', 'src/kinds.fypp'],
      cpp: { command: cppCommand(log, '-DUSE_MPI'), macros: { WP: 'dp' } } };
    const ir = await extract(options);
    const total = entity(ir, 'module:legacy_m/procedure:total');
    eq([ir.files.find((f) => f.path === 'src/legacy.F90'), where(total), args(total), total.cond,
      entity(ir, 'module:legacy_m').uses?.map((u) => `${u.module}${u.cond ? ' if …' : ''}`)],
    [{ path: 'src/legacy.F90', preprocessor: 'command', form: 'free', cpp: true, lines: 18 }, 'src/legacy.F90:9-12',
      ['x: real(WP)', 'comm: type(MPI_Comm)'], undefined, ['mpi_f08']],
    'cpp.command\'s output is read: its branch, its lines mapped back, no conditions, its macros not expanded again');
    eq(runs(log).map((x) => x.args.at(-1)), ['src/legacy.F90'], 'cpp.command ran on the one file with directives');
    eq([ir.files.find((f) => f.path === 'src/kinds.fypp'), ir.diagnostics.map((d) => `${d.file}:${d.line} ${d.code}`)],
      [{ path: 'src/kinds.fypp', skipped: 'fypp' }, ['src/kinds.fypp:1 fypp']],
      'without fypp.command, a fypp source is skipped as before, and never given to cpp.command');

    const builtin = { root, sources: ['src/legacy.F90'], cpp: { macros: { USE_MPI: 1, WP: 'dp' } } };
    const viaExtract = await extract(builtin);
    const t2 = entity(viaExtract, 'module:legacy_m/procedure:total');
    eq([viaExtract.files[0], args(t2), t2.cond],
      [{ path: 'src/legacy.F90', form: 'free', cpp: true, lines: 18, inactiveLines: 3 },
        ['x: real(dp)', 'comm: type(MPI_Comm)'], ['defined(USE_MPI)']],
      'without cpp.command, the built-in cpp, with its macros and the branch\'s condition');
    eq(JSON.stringify(viaExtract), JSON.stringify(extractFiles([path.join(root, 'src/legacy.F90')], builtin)),
      'without a command, extract() gives what extractFiles gives');
  }

  // ---- cpp.command's own -D_OPENMP: OpenMP's `!$` lines are code in its output, as with cpp.macros
  {
    eq([['cpp', '-D_OPENMP'], ['cpp', '-D', '_OPENMP'], ['cpp', '-D_OPENMP=201511'], ['cpp', '-D', '_OPENMP=1'],
      ['cpp', '-D_OPENMPX'], ['cpp', '-DX', '_OPENMP'], ['cpp']].map(definesOpenMP),
    [true, true, true, true, false, false, false], 'definesOpenMP: -D_OPENMP, -D _OPENMP and -D_OPENMP=…');
    eq([['gfortran', '-E', '-cpp', '-fopenmp'], ['icx', '-qopenmp'], ['icx', '-fiopenmp'], ['nvfortran', '-mp'],
      ['nvfortran', '-mp=gpu'], ['cpp', '-fopenmp-simd'], ['cpp', '-fno-openmp'], ['cpp', '-mpx']].map(definesOpenMP),
    [true, true, true, true, true, false, false, false], 'definesOpenMP: the compilers\' OpenMP flags define it too');
    // as GCC 12's cpp gives them: the last -D/-U _OPENMP decides, over the flags; else the last flag
    eq([['cpp', '-D_OPENMP', '-U_OPENMP'], ['cpp', '-U', '_OPENMP', '-D', '_OPENMP'], ['cpp', '-fopenmp', '-U_OPENMP'],
      ['cpp', '-U_OPENMP', '-fopenmp'], ['cpp', '-fopenmp', '-fno-openmp'], ['cpp', '-fno-openmp', '-fopenmp'],
      ['cpp', '-fno-openmp', '-D_OPENMP'], ['cpp', '-D_OPENMP', '-UX']].map(definesOpenMP),
    [false, true, false, false, false, true, true, true],
    'definesOpenMP: argv in order, the last -D_OPENMP or -U_OPENMP deciding, else the last OpenMP flag');
    eq([preprocessors({ cpp: { command: 'cpp -E -D_OPENMP' } }).cpp.omp,
      preprocessors({ cpp: { command: 'cpp -E' } }).cpp.omp], [true, false], 'cpp.command\'s hook says so');
    const root = project({ 'src/omp.F90': 'module omp_m\n!$ use omp_lib\n  implicit none\n#ifdef X\n#endif\n'
      + 'end module omp_m\n' });
    const uses = async (...flags) => {
      const ir = await extract({ root, sources: ['src/omp.F90'], cpp: { command: cppCommand(path.join(root, 'omp.log'),
        ...flags) } });
      return (entity(ir, 'module:omp_m').uses ?? []).map((u) => u.module);
    };
    eq([await uses('-D_OPENMP'), await uses('-D', '_OPENMP'), await uses('-D_OPENMP=201511'), await uses('-fopenmp'),
      await uses()],
    [['omp_lib'], ['omp_lib'], ['omp_lib'], ['omp_lib'], []],
    'cpp.command with -D_OPENMP or -fopenmp: the !$ use is read; without it, it is a comment');
    // decided once per run: a file with no directive, which the command does not run on, reads its !$ lines as code
    const mixed = project({ 'src/omp.F90': 'module omp_m\n!$ use omp_lib\n#ifdef X\n#endif\nend module omp_m\n',
      'src/bare.f90': 'module bare_m\n!$ use omp_lib\n  implicit none\nend module bare_m\n' });
    const read = async (...flags) => {
      const log = path.join(mixed, `mixed${flags.length}.log`);
      const ir = await extract({ root: mixed, sources: ['src/omp.F90', 'src/bare.f90'],
        cpp: { command: cppCommand(log, ...flags) } });
      return [['module:omp_m', 'module:bare_m'].map((id) => (entity(ir, id).uses ?? []).map((u) => u.module)),
        runs(log).map((r) => path.basename(r.args.at(-1)))];
    };
    eq(await read('-D_OPENMP'), [[['omp_lib'], ['omp_lib']], ['omp.F90']],
      'cpp.command with -D_OPENMP: a file without directives, which it does not run on, reads its !$ use too');
    eq(await read(), [[[], []], ['omp.F90']], 'without it, neither file does');
  }

  // ---- an output without a line marker for its file: a warning, preprocessor-markers; the file is still read
  {
    const root = project();
    const legacy = path.join(root, 'src/legacy.F90');
    eq([marksFile('# 1 "src/legacy.F90"\nx\n', legacy, root), marksFile('# 1 "./src/legacy.F90" 1\n', legacy, root),
      marksFile('# 1 "src/plain.f90"\nx\n', legacy, root), marksFile('x\n', legacy, root), marksFile('\n', legacy, root)],
    [true, true, false, false, true], 'marksFile: a marker that names the file, wherever it was run from; an empty '
      + 'output needs none');
    const cat = [node, '-e', "process.stdout.write(require('fs').readFileSync(process.argv[1], 'utf8'))"];
    const ir = await extract({ root, sources: ['src/legacy.F90'], cpp: { command: cat } });
    eq([ir.diagnostics, ir.files[0].form, !!ir.entities['module:legacy_m']], [[{ code: 'preprocessor-markers',
      severity: 'warning', file: 'src/legacy.F90', line: 0, message: `${nodeName} wrote no line marker for this `
        + 'file: its lines are counted in the output, not in the file' }], 'free', true],
    'a status-0 output that names no marker for its file: a warning, and the file is read');
  }

  // ---- a command that fails: the file skipped with a warning, the first line of standard error, the others read
  {
    const root = project({
      'src/bad.fypp': 'module bad_m\n#:set X = 1\nFAIL\nend module bad_m\n',
      'src/bad.F90': 'module badc_m\n#ifdef X\nFAIL\n#endif\nend module badc_m\n',
      'src/killed.fypp': '#:set X = 1\nKILL\n',
      'src/quiet.fypp': '#:set X = 1\nQUIET\n',
    });
    const log = path.join(root, 'both.log');
    const ir = await extract({ root, sources: ['src'], fypp: fypp(log), cpp: { command: cppCommand(log) } });
    eq(ir.files.filter((f) => f.skipped).map((f) => `${f.path} ${f.preprocessor} ${f.skipped}`),
      ['src/bad.F90 command cpp-failed', 'src/bad.fypp fypp fypp-failed', 'src/killed.fypp fypp fypp-failed',
        'src/quiet.fypp fypp fypp-failed'], 'the files whose command failed are skipped');
    const said = 'error: the fake preprocessor stops here';
    eq(ir.diagnostics, [
      { code: 'cpp-failed', severity: 'warning', file: 'src/bad.F90', line: 3,
        message: `${nodeName} exited with status 3: src/bad.F90:3: ${said}` },
      { code: 'fypp-failed', severity: 'warning', file: 'src/bad.fypp', line: 3,
        message: `${nodeName} exited with status 3: src/bad.fypp:3: ${said}` },
      { code: 'fypp-failed', severity: 'warning', file: 'src/killed.fypp', line: 0,
        message: `${nodeName} was stopped by SIGKILL` },
      { code: 'fypp-failed', severity: 'warning', file: 'src/quiet.fypp', line: 0,
        message: `${nodeName} exited with status 4` },
    ], 'cpp-failed and fypp-failed: warnings with the first line of standard error, at the line it names');
    ok(['module:kinds_m', 'module:legacy_m', 'module:plain_m'].every((id) => ir.entities[id])
      && !ir.entities['module:bad_m'] && !ir.entities['module:badc_m'], 'the other files are read');
    eq(runs(log).length, 6, 'each command ran on its files: four fypp sources, two with directives');
  }

  // ---- a command that cannot be started: one error for each command, every file of it skipped
  {
    const root = project({ 'src/more.fypp': 'module more_m\n#:set X = 1\nend module more_m\n' });
    const ir = await extract({ root, sources: ['src'], fypp: { command: '/nonexistent/fypp-not-here -DX' },
      cpp: { command: ['/nonexistent/cpp-not-here', '-E'] } });
    eq(ir.diagnostics, [
      { code: 'preprocessor-missing', severity: 'error', file: 'src/kinds.fypp', line: 0,
        message: 'cannot start fypp-not-here (fypp.command): not found' },
      { code: 'preprocessor-missing', severity: 'error', file: 'src/legacy.F90', line: 0,
        message: 'cannot start cpp-not-here (cpp.command): not found' },
    ], 'preprocessor-missing: an error, once for each command, on the first file it was to run on');
    eq(ir.files.map((f) => `${f.path} ${f.skipped ?? f.form}`), ['src/kinds.fypp preprocessor-missing',
      'src/legacy.F90 preprocessor-missing', 'src/more.fypp preprocessor-missing', 'src/plain.f90 free'],
    'every file of a command that cannot start is skipped; the others are read');
  }

  // ---- .fypp files found in folders when fypp runs
  {
    const root = project({ 'src/sub/deep.fypp': 'module deep_m\nend module deep_m\n', 'src/other.fyp': 'end\n' });
    const rel = (files) => files.map((f) => path.relative(root, f).split(path.sep).join('/'));
    eq(rel(discover(['src'], { root })), ['src/legacy.F90', 'src/plain.f90'], 'without fypp, no .fypp file is found');
    eq(rel(discover(['src'], { root, fypp: {} })), ['src/kinds.fypp', 'src/legacy.F90', 'src/plain.f90',
      'src/sub/deep.fypp'], 'with fypp, .fypp files are found, in subfolders too');
    eq(rel(discover(['src'], { root, fypp: { extensions: ['fyp'] }, extensions: ['f90'] })),
      ['src/other.fyp', 'src/plain.f90'], 'with fypp\'s own extensions, those and the extensions read');
    const plain = await extract({ root, sources: ['src'] });
    eq(plain.files.map((f) => f.path), ['src/legacy.F90', 'src/plain.f90'],
      'extract() finds no .fypp file without fypp');
  }

  // ---- sources.exclude: `./src/x/**`, `src/x/` and `src/x/**` written at the root exclude the same files
  {
    const root = project({ 'src/x/a.f90': 'end\n', 'src/x/sub/b.f90': 'end\n', 'src/xy.f90': 'end\n' });
    const rel = (files) => files.map((f) => path.relative(root, f).split(path.sep).join('/'));
    const kept = ['src/legacy.F90', 'src/plain.f90', 'src/xy.f90'];
    const forms = ['./src/x/**', 'src/x/', 'src/x/**', './src/x/', 'src/x'];
    eq(forms.map((g) => rel(discover(['.'], { root, exclude: [g] }))), forms.map(() => kept),
      'exclude: a leading ./ is dropped, and a trailing / stands for the folder\'s files');
    eq(rel(discover(['.'], { root, exclude: ['./plain.f90', 'plain.f90'] })).filter((f) => f.endsWith('plain.f90')),
      [], 'exclude: a name without a slash matches at any depth');
    eq(rel(discover(['.'], { root, exclude: ['./plain.f90'] })).filter((f) => f.endsWith('plain.f90')),
      ['src/plain.f90'], 'exclude: ./NAME matches from the root only');
  }

  // ---- extractFiles and parseSource run no command
  {
    const root = project();
    const log = path.join(root, 'never.log');
    const kindsFile = path.join(root, 'src/kinds.fypp');
    const opts = { root, fypp: fypp(log), cpp: { command: cppCommand(log), macros: { USE_MPI: 1 } } };
    const viaFiles = extractFiles([kindsFile, path.join(root, 'src/legacy.F90')], opts);
    const viaSource = parseSource(fs.readFileSync(kindsFile, 'utf8'), { ...opts, path: 'src/kinds.fypp' });
    eq([fs.existsSync(log), viaFiles.files.map((f) => f.skipped ?? f.preprocessor ?? 'built-in'),
      viaFiles.diagnostics.map((d) => d.code), viaSource.files[0].skipped],
    [false, ['fypp', 'built-in'], ['fypp'], 'fypp'],
    'extractFiles and parseSource run no command: the fypp source skipped, the built-in cpp on the other');
  }

  // ---- at most as many commands at a time as Node may use CPUs
  {
    eq(parallelism(), typeof os.availableParallelism === 'function' ? os.availableParallelism() : os.cpus().length,
      'commands run at most os.availableParallelism() at a time');
    let running = 0;
    let most = 0;
    const started = [];
    await pool([0, 1, 2, 3, 4, 5, 6], 2, async (x) => {
      started.push(x);
      most = Math.max(most, ++running);
      await new Promise((resolve) => setTimeout(resolve, 5));
      running--;
    });
    eq([most, started], [2, [0, 1, 2, 3, 4, 5, 6]], 'the pool runs at most its limit at a time, in order');
    const root = project({ 'src/a.fypp': 'module a_m\nend module a_m\n',
      'src/b.fypp': 'module b_m\nend module b_m\n' });
    const log = path.join(root, 'one.log');
    const files = ['src/a.fypp', 'src/b.fypp', 'src/kinds.fypp'].map((f) => path.join(root, f));
    const outputs = await runPreprocessors(files, { root, fypp: fypp(log) }, { limit: 1 });
    eq([[...outputs.values()].map((o) => o.preprocessor), runs(log).map((x) => x.args.at(-1))],
      [['fypp', 'fypp', 'fypp'], ['src/a.fypp', 'src/b.fypp', 'src/kinds.fypp']],
      'one at a time, in order, with a limit of 1');
  }

  // ---- on the command line: --fypp, and exit 2 for a command that cannot be started, before anything is written
  {
    const root = project();
    const bin = path.join(repo, 'bin/fumadocs-fortran.js');
    const cli = (...a) => spawnSync(node, [bin, ...a], { cwd: root, encoding: 'utf8' });
    const read = (file) => (fs.existsSync(path.join(root, file)) ? fs.readFileSync(path.join(root, file), 'utf8') : '');
    if (/\s/.test(`${node}${fake}`)) console.log('--fypp on the command line not checked: a path has a blank in it');
    else {
      const gen = cli('generate', 'src', '-o', 'api', '--fypp', `${node} ${fake} -I include`,
        '--repo', 'https://example.org/team/code', '--rev', 'v1');
      const page = read('api/kinds_m.mdx');
      ok(gen.status === 0 && gen.stderr === '' && page.includes('add_sp') && page.includes('add_dp')
        && page.includes('https://example.org/team/code/blob/v1/src/kinds.fypp#L10-L14'),
      `generate --fypp: the page of the fypp module, linked to the .fypp file's lines: ${gen.stderr}`);
    }
    const dump = cli('dump', 'src', '--fypp', '/nonexistent/fypp-not-here');
    eq([dump.status, dump.stdout, dump.stderr], [2, '', 'src/kinds.fypp: error: cannot start fypp-not-here '
      + '(fypp.command): not found [preprocessor-missing]\n'],
    'dump: a fypp command that cannot be started is a setup error, exit 2');
    const gen2 = cli('generate', 'src', '-o', 'api2', '--cpp', '/nonexistent/cpp-not-here -E');
    ok(gen2.status === 2 && gen2.stderr.includes('[preprocessor-missing]') && !fs.existsSync(path.join(root, 'api2')),
      `generate: exit 2 before anything is written: ${gen2.stdout}${gen2.stderr}`);
  }

  // ---- GNU cpp itself, where it is installed: its markers (its built-in ones, the system header's, an #include)
  {
    const version = spawnSync('cpp', ['--version'], { encoding: 'utf8' });
    if (version.status !== 0 || !/\b(GCC|Free Software Foundation)\b/.test(version.stdout ?? '')) {
      console.log('checks with GNU cpp skipped: it is not installed');
    } else {
      const root = project({
        'src/withinc.F90': 'module withinc_m\n  implicit none\ncontains\n#include "parts.h"\nend module withinc_m\n',
        'src/parts.h': '#ifdef USE_MPI\n  subroutine part(comm)\n    integer :: comm\n  end subroutine part\n#endif\n',
      });
      const ir = await extract({ root, sources: ['src/legacy.F90', 'src/withinc.F90'],
        cpp: { command: 'cpp -traditional-cpp -E -DUSE_MPI' } });
      const total = entity(ir, 'module:legacy_m/procedure:total');
      eq([ir.files.map((f) => `${f.path} ${f.preprocessor} ${f.lines} [${f.includes ?? ''}]`), where(total),
        args(total), where(entity(ir, 'module:withinc_m')), where(entity(ir, 'module:withinc_m/procedure:part')),
        ir.diagnostics],
      [['src/legacy.F90 command 18 []', 'src/withinc.F90 command 5 [src/parts.h]'], 'src/legacy.F90:9-12',
        ['x: real(WP)', 'comm: type(MPI_Comm)'], 'src/withinc.F90:1-5', 'src/parts.h:2-4', []],
      'GNU cpp: its line markers map the model back to the file and to the header it includes, the system\'s left out');
    }
  }
}
