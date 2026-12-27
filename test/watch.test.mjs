// generate --watch (SPEC §2.11), with polling forced: an edit rewrites its page, a new file is found, a config change
// reloads the configuration, and a signal stops the watch cleanly (exit 0, its watchers and timers gone). Also what is
// watched and what a change asks for, where fs.watch is used, the native watch where this Node has it, and generate's
// log lines (`split N pages into M parts`) and page-over-budget notes, which it now prints.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { changeKind, recursiveWatch, watch, watchTargets } from '../src/watch.js';
import { main } from '../src/cli/index.js';
import { buildOutputs, writeOutputs } from '../src/emit/generate.js';
import { loadConfig } from '../src/config/index.js';

export default async function ({ ok, eq, here, out }) {
  const repo = path.dirname(here);
  const bin = path.join(repo, 'bin/fumadocs-fortran.js');
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  // a promise's value, or `fallback` after `ms`; the timer is cleared either way, so that none is left running
  const race = (promise, ms, fallback) => {
    let timer;
    const late = new Promise((r) => {
      timer = setTimeout(() => r(fallback), ms);
    });
    return Promise.race([promise, late]).finally(() => clearTimeout(timer));
  };
  // waits until cond() holds, at most `ms`: whether it did
  const until = async (cond, ms = 8000) => {
    const end = Date.now() + ms;
    for (;;) {
      if (await cond()) return true;
      if (Date.now() > end) return false;
      await sleep(15);
    }
  };
  // a project under a repository root of its own (a .git folder), so that the config file is not looked for above it
  let trees = 0;
  const tree = (files) => {
    const dir = path.join(out, 'watch', `t${++trees}`);
    fs.mkdirSync(path.join(dir, '.git'), { recursive: true });
    for (const [name, text] of Object.entries(files)) put(dir, name, text);
    return dir;
  };
  function put(dir, name, text) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), text);
  }
  // an atomic save, as editors make one: a temporary file renamed over the file
  const save = (dir, name, text) => {
    const tmp = path.join(dir, path.dirname(name), `.${path.basename(name)}.tmp`);
    fs.writeFileSync(tmp, text);
    fs.renameSync(tmp, path.join(dir, name));
  };
  const read = (dir, name) => {
    try {
      return fs.readFileSync(path.join(dir, name), 'utf8');
    } catch {
      return null;
    }
  };
  // a config file's text; `bump` moves its time on, so that a reload never meets a file system's coarse times
  const config = (obj) => `export default ${JSON.stringify(obj)};\n`;
  const writeConfig = (dir, obj) => {
    const file = path.join(dir, 'fumadocs-fortran.config.mjs');
    const before = fs.existsSync(file) ? fs.statSync(file).mtimeMs : 0;
    fs.writeFileSync(file, config(obj));
    const t = new Date(Math.max(Date.now(), before + 2000));
    fs.utimesSync(file, t, t);
  };
  const ONE = "module one\n  !! The first module.\ncontains\n  subroutine s()\n  !! Does nothing.\n  end subroutine s\n"
    + "  include 'body.inc'\nend module one\n";
  const BODY = "  subroutine t()\n  !! From the include.\n  end subroutine t\n";
  // the watchers and timers alive: what a watch that ended must leave as it found
  const handles = () => process.getActiveResourcesInfo().filter((r) => /^(FSEventWrap|StatWatcher|Timeout)$/.test(r))
    .sort().join(',');

  // ---- where fs.watch watches a folder with its sub-folders: macOS, Windows, Linux from Node 24
  eq([recursiveWatch('darwin', '18.20.8'), recursiveWatch('win32', '20.0.0'), recursiveWatch('linux', '18.20.8'),
    recursiveWatch('linux', '20.20.2'), recursiveWatch('linux', '22.23.3'), recursiveWatch('linux', '24.0.0'),
    recursiveWatch('linux', '26.1.0'), recursiveWatch('freebsd', '24.0.0')],
  [true, true, false, false, false, true, true, false],
  'recursiveWatch: macOS and Windows; Linux from Node 24 (20 and 22 lose a file after an atomic save); polling elsewhere');

  // ---- what is watched, and what a change asks for
  const t1 = tree({
    'fumadocs-fortran.config.mjs': config({ sources: { dirs: ['src'] }, cpp: { includeDirs: ['inc'] },
      output: { dir: 'api', title: 'One' } }),
    'src/one.f90': ONE, 'src/body.inc': BODY, 'src/old/legacy.f': '      SUBROUTINE LEGACY\n      END\n', 'inc/defs.h': '',
  });
  const c1 = await loadConfig({ cwd: t1 });
  const built1 = await buildOutputs(c1.generate);
  const targets = watchTargets(c1, built1.ir, { cwd: t1 });
  const at = (p) => path.join(t1, p);
  eq([targets.trees, [...targets.sources].sort(), [...targets.read].sort(), [...targets.config].sort(), targets.ignore],
    [[{ path: at('src'), any: false }, { path: at('inc'), any: true }], [at('src/old/legacy.f'), at('src/one.f90')],
      [at('src/body.inc'), at('src/old/legacy.f'), at('src/one.f90')], [at('fpm.toml'), at('fumadocs-fortran.config.mjs')],
      [at('api')]],
    'watchTargets: the source folders, the include folders (every file), the files read (the include too), the config '
      + 'file and fpm.toml (not there yet), and the output folder to ignore');
  const kinds = {
    'src/one.f90': 'run', 'src/body.inc': 'run', 'src/new.F90': 'rescan', 'src/new.txt': null, 'src/one.f90~': null,
    'src/.one.f90.swp': null, 'src/node_modules/x.f90': null, 'src/.git/x.f90': null, 'src/old': 'rescan',
    'inc/defs.h': 'run', 'inc/new.h': 'run', 'inc/new.h~': null, 'inc/#new.h#': null, 'inc/.new.h.swp': null,
    'api/one.mdx': null, 'api/new.f90': null, 'fumadocs-fortran.config.mjs': 'reload', 'fpm.toml': 'reload',
    'README.md': null, '.': 'rescan',
  };
  eq(Object.fromEntries(Object.keys(kinds).map((k) => [k, changeKind(targets, at(k))])), kinds,
    'changeKind: a file read runs, a file discovery may read searches again, the config reloads, an include folder\'s '
      + 'file runs; dot files, backups, node_modules and the output folder count for nothing');
  fs.rmSync(at('src/old'), { recursive: true });
  eq([changeKind(targets, at('src/old')), changeKind(targets, at('src/old/legacy.f')), changeKind(targets, null)],
    ['run', 'run', 'reload'], 'changeKind: a folder of sources removed runs; a change fs.watch names no file for reloads');
  const named = watchTargets({ ...c1, files: { ...c1.files, fpm: at('fpm.toml') } }, null, { cwd: t1 });
  ok(named.config.has(at('fpm.toml')) && named.read.size === 0 && named.sources.size === 0,
    'watchTargets before the first run: the configuration\'s files, no model yet');

  // ---- the files a FORD {!file!} line takes in, outside the sources and the include folders: buildOutputs' `included`,
  // which a run gives the watch, are read as a source is, and a change to one runs generate
  {
    const dir = tree({
      'fumadocs-fortran.config.mjs': config({ sources: { dirs: ['src'] }, output: { dir: 'api', title: 'Notes' } }),
      'src/one.f90': 'module one\n  !! {!notes/one.md!}\nend module one\n',
      'notes/one.md': 'The first notes.\n',
    });
    const c = await loadConfig({ cwd: dir });
    const built = await buildOutputs(c.generate);
    const note = path.join(dir, 'notes/one.md');
    const withNotes = watchTargets(c, built.ir, { cwd: dir, included: built.included });
    eq([built.included, withNotes.read.has(note), changeKind(withNotes, note), changeKind(watchTargets(c, built.ir, { cwd: dir }), note)],
      [[note], true, 'run', null], 'watchTargets: the files {!file!} lines took in are read, and a change to one runs; '
        + 'without them, nothing watches it');
    const runs = [];
    let ready = null;
    const controller = new AbortController();
    const done = watch({
      config: c,
      load: () => loadConfig({ cwd: dir }),
      async run(cfg, how) {
        const b = await buildOutputs(cfg.generate);
        writeOutputs(b.files, { root: cfg.generate.root });
        runs.push(how);
        // the first run says what its {!file!} lines took in; the later ones do not, and the watch keeps it
        return { ok: true, ir: b.ir, ...(how.first ? { included: b.included } : {}) };
      },
      signal: controller.signal,
      cwd: dir,
      poll: true,
      interval: 20,
      rescan: 60,
      debounce: 10,
      onReady: (r) => {
        ready = r;
      },
    });
    ok(await until(() => ready) && read(dir, 'api/one.mdx')?.includes('The first notes.'), 'watch: the first run takes in the notes');
    save(dir, 'notes/one.md', 'The edited notes.\n');
    ok(await until(() => read(dir, 'api/one.mdx')?.includes('The edited notes.')),
      'polling: an edit of a file a {!file!} line takes in rewrites the page');
    save(dir, 'notes/one.md', 'The notes, edited again.\n');
    ok(await until(() => read(dir, 'api/one.mdx')?.includes('The notes, edited again.')) && runs.length === 3,
      'and again after a run that did not say what it took in: the watch keeps the last run\'s');
    controller.abort();
    eq(await done, true, 'watch: the signal ends it');
  }

  // ---- the loop, polling forced: an edit, an include, a new file, a config change, a deletion, files that count for
  // nothing, a stop
  {
    const dir = tree({
      'fumadocs-fortran.config.mjs': config({ sources: { dirs: ['src'] }, output: { dir: 'api', title: 'One' } }),
      'src/one.f90': ONE, 'src/body.inc': BODY,
    });
    const runs = [];
    let ready = null;
    const errors = [];
    const before = handles();
    const controller = new AbortController();
    const done = watch({
      config: await loadConfig({ cwd: dir }),
      load: () => loadConfig({ cwd: dir }),
      async run(c, how) {
        const built = await buildOutputs(c.generate);
        const w = writeOutputs(built.files, { root: c.generate.root });
        runs.push({ ...how, changed: w.changed, removed: w.removed });
        return { ok: true, ir: built.ir };
      },
      signal: controller.signal,
      cwd: dir,
      poll: true,
      interval: 20,
      rescan: 60,
      debounce: 10,
      onReady: (r) => {
        ready = r;
      },
      onError: (e) => errors.push(e),
    });
    ok(await until(() => ready) && ready.polling === true && runs.length === 1 && runs[0].first,
      'watch: the first run, then the watch begins, polling');
    put(dir, 'src/one.f90', ONE.replace('Does nothing.', 'Does nothing at all.'));
    ok(await until(() => read(dir, 'api/one.mdx')?.includes('Does nothing at all.')),
      'polling: an edit of a source rewrites its page');
    save(dir, 'src/body.inc', BODY.replace('From the include.', 'From the edited include.'));
    ok(await until(() => read(dir, 'api/one.mdx')?.includes('From the edited include.')),
      'polling: an edit of a file a source includes rewrites the page');
    put(dir, 'src/sub/two.f90', 'module two\n  !! The second module.\nend module two\n');
    ok(await until(() => read(dir, 'api/two.mdx')?.includes('The second module.')),
      'polling: a new file, in a new folder, is found and gets its page');
    writeConfig(dir, { sources: { dirs: ['src'] }, output: { dir: 'api', title: 'Reloaded title' } });
    ok(await until(() => read(dir, 'api/index.mdx')?.startsWith('---\ntitle: "Reloaded title"\n'))
      && runs.some((r) => r.reloaded), 'polling: a config change reloads the configuration, and the run follows it');
    fs.rmSync(path.join(dir, 'src/sub'), { recursive: true });
    ok(await until(() => read(dir, 'api/two.mdx') === null), 'polling: a removed source\'s page is removed');
    // quiet, then files that count for nothing: no run
    await sleep(150);
    const quiet = runs.length;
    put(dir, 'src/notes.txt', 'not Fortran\n');
    put(dir, 'src/.one.f90.swp', 'an editor\'s swap file\n');
    put(dir, 'api/extra.mdx', 'in the output folder\n');
    put(dir, 'README.md', 'beside the config\n');
    await sleep(250);
    eq([runs.length - quiet, errors], [0, []], 'polling: a text file, a swap file, the output folder and a README run nothing');
    // a broken configuration: reported, nothing runs until it is fixed, then the change made meanwhile is in
    writeConfig(dir, { outptu: { dir: 'api' } });
    ok(await until(() => errors.length === 1) && /unknown key outptu/.test(errors[0]?.message),
      'polling: a configuration that does not load is reported, and the watch goes on');
    const broken = runs.length;
    save(dir, 'src/one.f90', ONE.replace('Does nothing.', 'Changed while broken.'));
    await sleep(150);
    eq(runs.length, broken, 'polling: while the configuration does not load, a source change waits');
    writeConfig(dir, { sources: { dirs: ['src'] }, output: { dir: 'api', title: 'Fixed' } });
    ok(await until(() => read(dir, 'api/one.mdx')?.includes('Changed while broken.'))
      && read(dir, 'api/index.mdx')?.startsWith('---\ntitle: "Fixed"\n'),
    'polling: the configuration fixed, the run has the change made meanwhile');
    // the stop: the run in progress ends, nothing runs after, the timers are gone
    controller.abort();
    eq(await done, true, 'watch: the signal ends it, true');
    const stopped = runs.length;
    save(dir, 'src/one.f90', ONE.replace('Does nothing.', 'After the stop.'));
    await sleep(120);
    eq([runs.length - stopped, handles()], [0, before], 'watch stopped: no run after, no timer or watcher left');
  }

  // ---- the command line, polling forced by FUMADOCS_FORTRAN_WATCH=poll: generate's lines, then one a run; SIGINT
  {
    const dir = tree({
      'fumadocs-fortran.config.mjs': config({ sources: { dirs: ['src'] }, output: { dir: 'api' } }),
      'src/one.f90': ONE, 'src/body.inc': BODY,
    });
    let stdout = '';
    let stderr = '';
    const io = { cwd: dir, stdout: { write: (s) => { stdout += s; } }, stderr: { write: (s) => { stderr += s; } } };
    const listening = [process.listenerCount('SIGINT'), process.listenerCount('SIGTERM')];
    const before = handles();
    const env = process.env.FUMADOCS_FORTRAN_WATCH;
    process.env.FUMADOCS_FORTRAN_WATCH = 'poll';
    const running = main(['generate', '--watch'], io);
    try {
      ok(await until(() => stdout.includes('(Ctrl+C to stop)\n')) && /^\d+ files \(\d+ changed, 0 removed\) from 1 source in \d+ ms\n/
        .test(stdout) && stdout.endsWith('\nwatching for changes, polling every 500 ms (Ctrl+C to stop)\n') && stderr === '',
      `generate --watch: generate's line, then that it watches, polling: ${stdout}${stderr}`);
      eq([process.listenerCount('SIGINT'), process.listenerCount('SIGTERM')], [listening[0] + 1, listening[1] + 1],
        'generate --watch listens for SIGINT and SIGTERM');
      const lines = stdout.split('\n').length;
      save(dir, 'src/one.f90', ONE.replace('Does nothing.', 'Does nothing, watched.'));
      ok(await until(() => stdout.split('\n').length > lines) && /\nupdated 1 file in \d+ ms\n$/.test(stdout)
        && read(dir, 'api/one.mdx')?.includes('Does nothing, watched.'),
      `generate --watch: an edit rewrites its page, one line a run: ${stdout.split('\n').slice(lines - 1).join('\n')}`);
      const more = stdout.split('\n').length;
      save(dir, 'src/one.f90', ONE.replace("  include 'body.inc'\n", "  include 'body.inc'\n  include 'nowhere.inc'\n"));
      ok(await until(() => stdout.split('\n').length > more) && /\nupdated \d+ files? in \d+ ms; 1 diagnostic\n$/.test(stdout)
        && /^src\/one\.f90:\d+: warning: include file not found: nowhere\.inc \[include-missing\]\n$/.test(stderr),
      `generate --watch: a new diagnostic is printed once, with the count on the line: ${stdout.split('\n').slice(more - 1)
        .join('\n')}${stderr}`);
      process.emit('SIGINT');
      eq(await race(running, 8000, 'still running'), 0, 'generate --watch: SIGINT stops it, exit 0');
    } finally {
      if (env === undefined) delete process.env.FUMADOCS_FORTRAN_WATCH;
      else process.env.FUMADOCS_FORTRAN_WATCH = env;
      process.emit('SIGTERM');
    }
    await sleep(50);
    eq([process.listenerCount('SIGINT'), process.listenerCount('SIGTERM'), handles()], [...listening, before],
      'generate --watch stopped: its signal listeners, watchers and timers gone');
  }

  // ---- a setup error before the first run: exit 2, nothing left watching
  {
    const dir = tree({ 'one.f90': ONE.replace("  include 'body.inc'\n", '') });
    const before = handles();
    let stderr = '';
    const io = { cwd: dir, stdout: { write: () => {} }, stderr: { write: (s) => { stderr += s; } } };
    eq([await main(['generate', '--watch', 'one.f90', '-o', 'one.f90/out'], io), stderr],
      [2, 'fumadocs-fortran: cannot write one.f90/out: not a directory\n'],
      'generate --watch: an output folder that cannot be written stops the first run, exit 2');
    stderr = '';
    eq([await main(['generate', '--watch', '--config', 'missing.mjs'], io), stderr],
      [2, 'fumadocs-fortran: config file not found: missing.mjs\n'], 'generate --watch: a config file not found, exit 2');
    await sleep(50);
    eq(handles(), before, 'generate --watch stopped by a setup error: no timer or watcher left');
  }

  // ---- the process: SIGTERM stops it, exit 0, nothing on standard error
  {
    const dir = tree({ 'src/one.f90': ONE, 'src/body.inc': BODY });
    const child = spawn(process.execPath, [bin, 'generate', '--watch', 'src', '-o', 'api'],
      { cwd: dir, env: { ...process.env, FUMADOCS_FORTRAN_WATCH: 'poll' } });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => { stdout += d; });
    child.stderr.on('data', (d) => { stderr += d; });
    const exited = new Promise((r) => child.on('exit', (code, signal) => r({ code, signal })));
    const started = await until(() => stdout.includes('(Ctrl+C to stop)\n'), 15000);
    child.kill('SIGTERM');
    const ended = await race(exited, 10000, null);
    if (!ended) child.kill('SIGKILL');
    eq([started, ended, stderr], [true, { code: 0, signal: null }, ''],
      `fumadocs-fortran generate --watch: SIGTERM stops the process, exit 0: ${stdout}`);
  }

  // ---- the process with its output into a pipe: a reader that closes it stops the watch at the next run, exit 0
  {
    const dir = tree({ 'src/one.f90': ONE, 'src/body.inc': BODY });
    const child = spawn(process.execPath, [bin, 'generate', '--watch', 'src', '-o', 'api'],
      { cwd: dir, env: { ...process.env, FUMADOCS_FORTRAN_WATCH: 'poll' } });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => { stdout += d; });
    child.stderr.on('data', (d) => { stderr += d; });
    const exited = new Promise((r) => child.on('exit', (code, signal) => r({ code, signal })));
    const started = await until(() => stdout.includes('(Ctrl+C to stop)\n'), 15000);
    child.stdout.destroy();
    save(dir, 'src/one.f90', ONE.replace('Does nothing.', 'Not read.'));
    const ended = await race(exited, 15000, null);
    if (!ended) child.kill('SIGKILL');
    eq([started, ended, stderr, read(dir, 'api/one.mdx').includes('Not read.')], [true, { code: 0, signal: null }, '', true],
      'fumadocs-fortran generate --watch: a closed pipe stops the process once it has written the pages');
  }

  // ---- fs.watch itself, where this Node watches a folder with its sub-folders
  if (recursiveWatch()) {
    const dir = tree({ 'src/one.f90': ONE, 'src/body.inc': BODY, 'fumadocs-fortran.config.mjs': config({ output: { dir: 'api' } }) });
    const controller = new AbortController();
    let ready = null;
    const before = handles();
    const c = await loadConfig({ cwd: dir });
    const done = watch({
      config: c,
      load: () => loadConfig({ cwd: dir }),
      async run(cfg) {
        const built = await buildOutputs(cfg.generate);
        writeOutputs(built.files, { root: cfg.generate.root });
        return { ok: true, ir: built.ir };
      },
      signal: controller.signal,
      cwd: dir,
      onReady: (r) => {
        ready = r;
      },
    });
    ok(await until(() => ready) && ready.polling === false, 'fs.watch: used where this Node watches sub-folders');
    save(dir, 'src/one.f90', ONE.replace('Does nothing.', 'Seen by fs.watch.'));
    ok(await until(() => read(dir, 'api/one.mdx')?.includes('Seen by fs.watch.')), 'fs.watch: an atomic save rewrites the page');
    put(dir, 'src/one.f90', ONE.replace('Does nothing.', 'Seen again.'));
    ok(await until(() => read(dir, 'api/one.mdx')?.includes('Seen again.')), 'fs.watch: and an edit after it');
    put(dir, 'src/deep/er/two.f90', 'module two\nend module two\n');
    ok(await until(() => read(dir, 'api/two.mdx') !== null), 'fs.watch: a new file in a new folder');
    controller.abort();
    eq(await done, true, 'fs.watch: the signal ends the watch');
    await sleep(50);
    eq(handles(), before, 'fs.watch: its watchers closed');
  }

  // ---- generate prints the lines buildOutputs logs, and every page-over-budget note past the first 20 diagnostics
  {
    // a module over the 1 KiB budget, whose procedure s alone is over it too; 22 warnings before the notes
    const many = Array.from({ length: 22 }, (_, i) => `  include 'missing${i}.inc'\n`).join('');
    const dir = tree({
      'one.f90': `module one\n  !! A module of two procedures.\ncontains\n  subroutine s()\n  !! ${'Long. '.repeat(250)}\n`
        + `  end subroutine s\n${BODY}${many}end module one\n`,
    });
    let stdout = '';
    let stderr = '';
    const io = { cwd: dir, stdout: { write: (s) => { stdout += s; } }, stderr: { write: (s) => { stderr += s; } } };
    const code = await main(['generate', 'one.f90', '-o', 'api', '--split', '1k'], io);
    const lines = stderr.trimEnd().split('\n');
    ok(code === 0 && new RegExp('^\\d+ files \\(\\d+ changed, 0 removed\\) from 1 source in \\d+ ms; \\d+ diagnostics\\n'
      + 'split 1 page into \\d+ parts?\\nsearch: [a-z]+ \\(\\d+(\\.\\d+)? MB of index projected\\)\\n$').test(stdout),
    `generate prints buildOutputs' log after its counts, the split and then the search level: ${stdout}`);
    ok(lines.length > 20 && lines.slice(0, 20).every((l) => l.endsWith('[include-missing]'))
      && lines.slice(20).length > 0 && lines.slice(20).every((l) => l.endsWith('[page-over-budget]')),
    `generate: the first 20 diagnostics, then every page-over-budget note: ${lines.slice(18).join('\n')}`);
  }
}
