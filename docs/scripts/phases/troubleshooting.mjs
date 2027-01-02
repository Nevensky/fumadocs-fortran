// Troubleshooting (guides/troubleshooting.mdx): the commands of Diagnose, run as the page writes them or, for check
// --render, on a page broken on purpose; each entry's cause reproduced where a run can reproduce it, with the fix run
// after it; every message heading's words found in a log of this run (the logs of Get started and of every phase),
// or, for the few no run can reproduce, named with the log of the trial or review that printed them; and the Docker
// route of "Without Node.js", run as the page writes it on a published port, where docker is on PATH.
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';

// every heading of the page, and how it is checked. A message's heading holds its words as printed, without code
// font: each part of it between commas must be in a log of this run (from: the phase whose logs hold it), or, where
// no run can print it, in the log of the trial or review named (outside); words: more that a log must hold; pattern:
// what a log must match, in place of the heading's words, for a heading with placeholders (PAGE, N) or with a name
// that a run cannot give (fypp, which no run here has). A symptom's heading says what the page or the site shows, and
// its check is the phase named, or the entry's below.
export const ENTRIES = {
  'docs-exists': { message: true },
  // the Git installs below: the page's command, npm 12 and npm 11.12.1 with and without --allow-git=root, no Git on
  // PATH and a repository Git cannot read (Limits' npm matrix, which the entry links, has the rest)
  'github-install': {},
  // npm 11's words on a site with fumadocs-mdx 15, as 16 installs no esbuild; npm 12 says it blocked the script, and
  // npm 10 runs it and says nothing
  esbuild: { message: true, outside: 'this test up to create-fumadocs-app 16.3.9, whose template has fumadocs-mdx '
    + '15.6.4, with npm 11 (Get started)' },
  'katex-version': {},
  // the changelog's Upgrading from 0.1, which the release writes; check-links checks the link
  upgrade: {},
  'zero-files': { message: true,
    words: ['from 0 sources', 'no such file or folder', 'no Fortran file in this folder'] },
  fypp: { message: true, words: ['run fypp first, and give fumadocs-fortran the Fortran it writes'] },
  // a program no PATH has, given as --fypp; exit 2
  'preprocessor-missing': { message: true, pattern: /cannot start \S+ \(fypp\.command\): not found/ },
  // false as fypp.command
  'fypp-failed': { message: true, pattern: /: \S+ exited with status 1 \[fypp-failed\]/ },
  unclosed: { message: true },
  'include-missing': { message: true, pattern: /include file not found: \S+ \[include-missing\]/ },
  'link-unresolved': { message: true,
    pattern: /\[\[\w+\]\] links to nothing: no \w+ in the project \[link-unresolved\]/ },
  'dot-dot-src': {},
  'hand-written': {},
  'not-in-sidebar': {},
  'base-url': {},
  'page-over-budget': { message: true, pattern: /\.mdx is [\d,]+ bytes of MDX, over the page budget of [\d,]+/,
    words: ['which is never split [page-over-budget]'] },
  drift: { message: true },
  // FUMADOCS_FORTRAN_WATCH=poll, the fix: --watch says it polls; no run here has a network drive
  watch: {},
  // 0.9.1 and older print it on Fumadocs 17, not the package of this repository
  'fumadocs-17': { message: true, outside: 'the build of a site from create-fumadocs-app 16.3.37, whose template has '
    + 'Fumadocs 17, with fumadocs-fortran 0.9.1' },
  acorn: { message: true, from: 'site-setup', words: ['Expecting Unicode escape sequence'] },
  // the component named is the first the first page built uses: FortranBadge or FortranArg, as the builds go
  'expected-component': { message: true, from: 'site-setup', pattern: /Expected component Fortran\w+ to be defined/,
    words: ['to be defined: you likely forgot to import, pass, or provide it'] },
  'expected-mermaid': { message: true, from: 'site-setup' },
  metadatabase: { message: true, from: 'get-started' },
  'api-search': { message: true, words: ['export const revalidate not configured'] },
  // Next.js 16.4 and older print it: the build the large-references phase runs with the search route renamed and the
  // development server's types left, on a site with one of them (--scaffold 16.3.9)
  'route-types': { message: true, outside: 'this test up to create-fumadocs-app 16.3.9, whose template has Next.js '
    + '16.4.6 (phase large-references)' },
  // the heading's FILE stands for the file's path, which the message has in quotation marks
  'outside-root': { message: true, pattern: /webpack loader path "[^"]+" is outside configured roots/ },
  font: { message: true, outside: 'a build of the tutorial\'s site with no network (docker run --network none), '
    + 'run by hand for the Troubleshooting page' },
  // no run here can be made to run out of memory as a reader's build does
  killed: { message: true, outside: 'the clean-room review\'s builds of stdlib\'s reference in a container of 6 GiB '
    + '(rc/logs/007-stdlib-build-.log, exit 137), the page\'s Large codes' },
  // check --render on a page broken on purpose (Diagnose, below) names its file, line and column
  'generated-page': {},
  // no run can make TanStack Start leave a page empty each time; init on a site of it prints the entry's line
  'empty-page': {},
  'graphs-as-code': { from: 'site-setup' },
  maths: { from: 'site-setup' },
  'no-letters': { from: 'site-setup' },
  'no-layout': { from: 'site-setup' },
  // the index under its name, and as npm start sends it (gzipped, application/json): the large-references phase
  'slow-search': { from: 'large-references' },
  // GitHub's own Jekyll build, which runs only on GitHub with Pages set to deploy from a branch
  liquid: { message: true, outside: 'GitHub\'s pages build and deployment run on this repository, with Pages set to '
    + 'deploy from a branch: Liquid syntax error (line 104) on reference/components.mdx' },
  'pages-404': {},
  'off-site': { from: 'github-pages' },
  reload: { from: 'github-pages' },
  'markdown-twice': { from: 'github-pages' },
};

/** Every log of the run, as one text, and the phases that wrote one. */
function allLogs(dir) {
  const texts = [];
  const phases = new Set(['get-started']);
  const walk = (d, phase) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) {
        phases.add(e.name);
        walk(p, e.name);
      } else if (e.name.endsWith('.log')) texts.push(fs.readFileSync(p, 'utf8'));
    }
  };
  walk(dir, 'get-started');
  return { text: texts.join('\n'), phases };
}

const freePort = () => new Promise((ok, no) => {
  const s = net.createServer();
  s.on('error', no);
  s.listen(0, '127.0.0.1', () => {
    const { port } = s.address();
    s.close(() => ok(port));
  });
});

const version = (file) => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')).version : null);

// a module with a public and a private procedure, whose doc links to both
const LINKS = `!> See [[hidden]] and [[shown]].
module links_m
  implicit none
  private
  public :: shown
contains
  !> Shown.
  subroutine shown()
  end subroutine shown
  !> Hidden.
  subroutine hidden()
  end subroutine hidden
end module links_m
`;

export default {
  name: 'troubleshooting',
  async run(ctx) {
    const page = ctx.page('guides/troubleshooting.mdx');
    const entries = page.headings.filter((h) => h.depth === 3).map((h) => h.id);
    for (const id of entries) ctx.expect(ENTRIES[id], `the heading #${id} has no check in phases/troubleshooting.mjs`);
    for (const id of Object.keys(ENTRIES)) ctx.expect(entries.includes(id), `no heading #${id} on the page`);
    const heading = (id) => page.headings.find((h) => h.id === id)?.title ?? '';
    // the site's copy of the command, from any folder: npm exec keeps the folder it runs in
    const fdf = `npm exec --prefix "${ctx.site}" -- fumadocs-fortran`;
    const out = ctx.scratch('generate');

    // ---- Diagnose: doctor and dump --explain as the page writes them, from the top folder, with the output the page
    // quotes; check --render on a reference written into the site's folder, outside its content, with a page broken
    // on purpose, as the page's command reads the config file's folder, which earlier phases may have changed
    {
      const blockOf = (cmd) => page.blocks.find((b) => b.lang === 'bash' && b.sections.includes('diagnose')
        && ctx.commands(b.body)[0]?.includes(cmd));
      const doctor = blockOf('fumadocs-fortran doctor');
      const explain = blockOf('fumadocs-fortran dump --explain ');
      const render = blockOf('fumadocs-fortran check --render');
      ctx.expect(doctor && explain && render, '#diagnose lacks the doctor, dump --explain or check --render command');
      if (doctor) {
        const r = ctx.run(ctx.commands(doctor.body)[0], { label: 'doctor, as Diagnose writes it' });
        ctx.expect(r.code === 0 && r.out.includes('Doc coverage of what the pages show')
          && r.out.includes('Doc comments not used:'), 'doctor printed no doc coverage, or no unused doc comments');
      }
      if (explain) {
        const next = page.blocks[page.blocks.indexOf(explain) + 1];
        const quoted = next?.lang === 'text' && next.sections.includes('diagnose') ? next : null;
        ctx.expect(quoted, 'the dump --explain command has no output quoted after it');
        // the command, then each line of the quoted output in what it printed
        await ctx.follow({ ...page, blocks: [explain, quoted].filter(Boolean) });
      }
      const rel = 'docs/render-check';
      const dir = path.join(ctx.project, rel);
      const flags = `src -o ${rel} --math code --graphs none`;
      ctx.run(`${fdf} generate ${flags}`, { label: 'a reference for check --render' });
      const good = ctx.run(`${fdf} check ${flags} --render`, { allowFail: true, label: 'check --render' });
      if (good.out.includes('prebuild mode')) {
        ctx.note('  check --render is not checked: the config file sets prebuild mode, which renders no page on disk');
      } else {
        ctx.expect(good.code === 0 && /\d+ pages rendered in /.test(good.out),
          `check --render on the reference as written: exit ${good.code}, or no "N pages rendered"`);
        fs.appendFileSync(path.join(dir, 'demo.mdx'), '\nA broken expression: {1 +}\n');
        const bad = ctx.run(`${fdf} check ${flags} --render`,
          { allowFail: true, label: 'check --render, a page broken' });
        ctx.expect(bad.code === 1 && bad.out.includes('1 page fails to render:')
          && /demo\.mdx:\d+:\d+: Could not parse expression with acorn/.test(bad.out),
        `check --render on a broken page: exit ${bad.code}, or the page not named with its line and the error`);
      }
      fs.rmSync(dir, { recursive: true, force: true });
    }

    // ---- creating the site over a docs/ with files in it, then with another name: Get started's command, in its
    // section #create-the-site
    {
      const gs = ctx.page('get-started.mdx');
      const step1 = gs.blocks.find((b) => b.lang === 'bash' && b.body.includes('create-fumadocs-app'));
      if (!ctx.expect(step1, `${gs.rel} has no create-fumadocs-app command`)) return;
      const cmd = ctx.commands(step1.body)[0];
      const dir = ctx.scratch('docs-exists');
      fs.mkdirSync(path.join(dir, 'docs'));
      fs.writeFileSync(path.join(dir, 'docs', 'notes.md'), 'FORD output\n');
      const r = ctx.run(cmd, { cwd: dir, allowFail: true, label: 'create the site over docs/' });
      ctx.expect(r.code !== 0 && fs.readdirSync(path.join(dir, 'docs')).join() === 'notes.md',
        `over a docs/ with files, step 1 exited ${r.code} or changed docs/`);
      // the fix, another name; without installing the packages, which the steps did already
      const fix = cmd.replace(/ docs /, ' site ').replace('--install', '--no-install');
      const f = ctx.run(fix, { cwd: dir, allowFail: true, label: 'create the site as site/' });
      ctx.expect(f.code === 0 && fs.existsSync(path.join(dir, 'site', 'package.json')),
        'step 1 with another name failed');
    }

    // ---- installing from Git: a repository of the packed package, fetched by the page's command and by npm 12,
    // 11.12.1, 10 and this one
    if (!ctx.tarball) ctx.note('  the Git installs are not checked: with --npm, no tarball to make a repository of');
    else {
      const repoDir = ctx.scratch('git-repo');
      ctx.run(`tar -xzf "${ctx.tarball}" -C "${repoDir}" --strip-components=1`, { label: 'the package as a repo' });
      const id = '-c user.name=test -c user.email=test@example.invalid';
      const git = (cmd, cwd = repoDir) => ctx.run(`git ${id} ${cmd}`, { cwd });
      git('init -q');
      git('add -A');
      git('commit -qm one');
      const sha1 = git('rev-parse HEAD').out.trim().split('\n')[0];
      const spec = `git+file://${repoDir}`;
      const fresh = (name) => {
        const d = ctx.scratch(name);
        fs.writeFileSync(path.join(d, 'package.json'), '{ "name": "p", "version": "1.0.0", "private": true }\n');
        return d;
      };
      const installed = (d) => fs.existsSync(path.join(d, 'node_modules', 'fumadocs-fortran', 'package.json'));
      const npm = (v, args, cwd, label) => ctx.run(`npx --yes npm@${v} ${args} --no-audit --no-fund`,
        { cwd, allowFail: true, label });

      // the page's command, with the repository for GitHub's and a folder of its own for docs
      const block = page.blocks.find((b) => b.lang === 'bash' && b.sections.includes('github-install'));
      const line = block && ctx.commands(block.body)[0];
      const github = 'github:Nevensky/fumadocs-fortran';
      const shaped = line?.startsWith('npm install --prefix docs ') && line.includes(github)
        && line.includes('--allow-git=root');
      if (ctx.expect(shaped, `#github-install has no npm install of ${github} with --allow-git=root`)) {
        const d = fresh('github-install');
        ctx.run(`${line.replace(github, spec).replace('--prefix docs', `--prefix "${d}"`)} --no-audit --no-fund`,
          { label: 'the page\'s GitHub install, from the repository' });
        ctx.expect(installed(d), 'the page\'s GitHub install, from the repository, installed nothing');
      }

      let d = fresh('npm12');
      const n12 = npm(12, `install ${spec}`, d, 'npm 12 without --allow-git');
      ctx.expect(n12.code !== 0 && !installed(d) && n12.out.includes('EALLOWGIT'),
        'npm 12 installed from Git without --allow-git, or did not say EALLOWGIT');
      const n12f = npm(12, `install ${spec} --allow-git=root`, d, 'npm 12 with --allow-git=root');
      ctx.expect(n12f.code === 0 && installed(d), 'npm 12 with --allow-git=root failed');
      fs.rmSync(path.join(d, 'node_modules'), { recursive: true });
      fs.writeFileSync(path.join(d, '.npmrc'), 'allow-git=root\n');
      const n12r = npm(12, 'ci', d, 'npm 12 ci with allow-git=root in .npmrc');
      ctx.expect(n12r.code === 0 && installed(d), 'npm 12 ci with allow-git=root in .npmrc failed');

      d = fresh('npm11-12-1');
      const n1112c = npm('11.12.1', `install ${spec} --allow-git=root`, d, 'npm 11.12.1, the install line');
      ctx.expect(n1112c.code !== 0 && !installed(d) && n1112c.out.includes('EALLOWGIT'),
        'npm 11.12.1 installed from Git with --allow-git=root, or did not say EALLOWGIT');
      const bare = fresh('npm11-12-1-no-flag');
      const n1112b = npm('11.12.1', `install ${spec}`, bare, 'npm 11.12.1 without --allow-git');
      ctx.expect(n1112b.code === 0 && installed(bare), 'npm 11.12.1 failed from Git without --allow-git');
      fs.writeFileSync(path.join(d, 'package.json'), JSON.stringify({ name: 'p', version: '1.0.0', private: true,
        dependencies: { 'fumadocs-fortran': spec } }, null, 2));
      const n1112 = npm('11.12.1', 'install --allow-git=root', d, 'npm 11.12.1 with the dependency in package.json, and the flag');
      ctx.expect(n1112.code !== 0, 'npm 11.12.1 installed a Git dependency of package.json with --allow-git=root');
      const n11 = ctx.run('npm install --allow-git=root --no-audit --no-fund',
        { cwd: d, allowFail: true, label: 'this npm, the same' });
      ctx.expect(n11.code === 0 && installed(d), "this run's npm failed on the Git dependency of package.json");

      d = fresh('npm10');
      fs.writeFileSync(path.join(d, '.npmrc'), 'allow-git=root\n');
      const n10 = npm(10, `install ${spec}`, d, 'npm 10 with allow-git=root in .npmrc');
      ctx.expect(n10.code === 0 && installed(d), 'npm 10 with allow-git=root in .npmrc failed');
      const warned = /unknown[^\n]*allow-git[^\n]*/i.exec(n10.out)?.[0];
      ctx.note(`  npm 10 on allow-git in .npmrc: ${warned ?? 'no warning'}`);

      // a repository Git cannot read: code 128
      d = fresh('no-repo');
      const norepo = ctx.run(`npm install git+file://${path.join(d, 'nowhere')} --no-audit --no-fund`,
        { cwd: d, allowFail: true, label: 'npm with a repository Git cannot read' });
      ctx.expect(norepo.code !== 0 && norepo.out.includes('code 128'), 'a repository Git cannot read: no code 128');

      // no Git on PATH, then Git
      d = fresh('no-git');
      const nodeDir = path.dirname(process.execPath);
      const nogit = ctx.run(`PATH="${nodeDir}" "${nodeDir}/npm" install ${spec} --no-audit --no-fund`,
        { cwd: d, allowFail: true, label: 'npm without Git on PATH' });
      ctx.expect(nogit.code !== 0 && !installed(d) && nogit.out.includes('spawn git'),
        'npm installed from Git with no Git on PATH, or did not say spawn git');
      // the lock records the commit; ci installs it again; installing again takes the newer one
      const withGit = ctx.run(`npm install ${spec} --no-audit --no-fund`, { cwd: d, label: 'npm with Git' });
      const lock = () => fs.readFileSync(path.join(d, 'package-lock.json'), 'utf8');
      ctx.expect(withGit.code === 0 && lock().includes(`#${sha1}`), 'package-lock.json does not record the commit');
      fs.appendFileSync(path.join(repoDir, 'README.md'), '\nA second commit.\n');
      git('commit -qam two');
      const sha2 = git('rev-parse HEAD').out.trim().split('\n')[0];
      ctx.run('npm ci --no-audit --no-fund', { cwd: d, label: 'npm ci after a new commit' });
      const readme = () => fs.readFileSync(path.join(d, 'node_modules', 'fumadocs-fortran', 'README.md'), 'utf8');
      ctx.expect(!readme().includes('A second commit.'), 'npm ci did not install the commit of the lock');
      ctx.run(`npm install ${spec} --no-audit --no-fund`, { cwd: d, label: 'the install command again' });
      ctx.expect(lock().includes(`#${sha2}`) && readme().includes('A second commit.'),
        'installing again did not take the newer commit');
      ctx.run(`npm install ${spec}#${sha1} --no-audit --no-fund`, { cwd: d, label: 'a pinned commit' });
      ctx.expect(lock().includes(`#${sha1}`) && !readme().includes('A second commit.'),
        'the pinned commit is not installed');
    }

    // ---- KaTeX 0.19 beside rehype-katex's 0.16, then the fix the page gives
    {
      const top = path.join(ctx.site, 'node_modules', 'katex', 'package.json');
      const nested = path.join(ctx.site, 'node_modules', 'rehype-katex', 'node_modules', 'katex', 'package.json');
      // a site without katex yet, as before Set up's packages: an install by name takes the latest
      ctx.run('npm uninstall --prefix docs katex --no-audit --no-fund', { label: 'npm uninstall katex' });
      ctx.run('npm install --prefix docs katex --no-audit --no-fund', { label: 'npm install katex' });
      ctx.note(`  after npm install katex: katex ${version(top)}, rehype-katex's ${version(nested)}`);
      ctx.expect(/^0\.(1[7-9]|[2-9]\d)/.test(version(top) ?? '') && version(nested)?.startsWith('0.16.'),
        `npm install katex gave ${version(top)}, rehype-katex ${version(nested)}`);
      const r = await ctx.follow(page, { sections: ['katex-version'] });
      ctx.expect(r.ok && version(top)?.startsWith('0.16.') && !version(nested), `after the fix: katex ${version(top)}`
        + `, rehype-katex's own ${version(nested)}`);
    }

    // ---- generating: from the top folder, as the page's commands run, unless a check needs another folder
    {
      // no Fortran read: a mistyped folder, a folder read from docs/, a folder of other files; then a file named
      const z1 = ctx.run(`${fdf} dump --summary scr`, { label: 'dump a mistyped folder' });
      const z2 = ctx.run(`${fdf} dump --summary src`, { cwd: ctx.site, label: 'dump from docs/' });
      const fy = ctx.scratch('fypp-only');
      fs.writeFileSync(path.join(fy, 'a.fypp'), '#:set N = 3\nmodule m\nend module m\n');
      fs.writeFileSync(path.join(fy, 'b.inc'), 'integer :: x\n');
      fs.writeFileSync(path.join(fy, 'c.h'), '#define X 1\n');
      const z3 = ctx.run(`${fdf} dump --summary "${fy}"`, { label: 'dump a folder of .fypp, .inc and .h' });
      const z4 = ctx.run(`${fdf} generate scr -o "${out}/empty"`, { label: 'generate a mistyped folder' });
      for (const [what, r, warning] of [['a mistyped folder', z1, 'no such file or folder'],
        ['from docs/', z2, 'no such file or folder'], ['.fypp, .inc and .h', z3, 'no Fortran file in this folder']]) {
        ctx.expect(r.code === 0 && r.out.includes('0 files, 0 lines, 0 entities') && r.out.includes(warning),
          `dump of ${what}: no "0 files", or no "${warning}"`);
      }
      ctx.expect(z4.code === 0 && z4.out.includes('from 0 sources'), 'a mistyped folder: no "from 0 sources"');
      const inc = ctx.run(`${fdf} dump --summary "${fy}/b.inc"`, { label: 'dump a .inc file named' });
      ctx.expect(inc.code === 0 && inc.out.includes('1 file, '), 'a .inc file named is not read');

      // fypp: a .fypp file named, without fypp.command; a program no PATH has; a command that fails
      const named = ctx.run(`${fdf} generate "${fy}/a.fypp" -o "${out}/fypp"`, { label: 'generate a named .fypp' });
      ctx.expect(named.code === 0 && named.out.includes('[fypp]'), 'a named .fypp file gave no fypp warning');
      const missing = ctx.run(`${fdf} dump --summary --fypp fumadocs-fortran-no-such-fypp "${fy}"`,
        { allowFail: true, label: 'a fypp command no PATH has' });
      ctx.expect(missing.code === 2 && ENTRIES['preprocessor-missing'].pattern.test(missing.out),
        `a fypp command no PATH has: exit ${missing.code}, or no "cannot start … (fypp.command): not found"`);
      const failed = ctx.run(`${fdf} generate "${fy}/a.fypp" --fypp false -o "${out}/fypp-failed"`,
        { label: 'false as the fypp command' });
      ctx.expect(failed.code === 0 && failed.out.includes('false exited with status 1 [fypp-failed]'),
        'false as the fypp command gave no fypp-failed warning');

      const wrong = ctx.run(`${fdf} generate src/modern_ford.F90 --form fixed -o "${out}/form"`,
        { label: 'free form read as fixed' });
      const unclosed = (wrong.out.match(/\[unclosed\]/g) ?? []).length;
      ctx.note(`  free form read as fixed form: ${unclosed} [unclosed] warnings`);
      ctx.expect(unclosed > 5, 'free-form code read as fixed form gave few [unclosed] warnings');
      const right = ctx.run(`${fdf} generate src/modern_ford.F90 -o "${out}/form"`, { label: 'its own form' });
      ctx.expect(!right.out.includes('[unclosed]'), 'the file in its own form still gives [unclosed]');
      for (const n of ['132', '0']) {
        const r = ctx.run(`${fdf} generate src/tridiag.f --fixed-length ${n} -o "${out}/len${n}"`,
          { label: `--fixed-length ${n}` });
        ctx.expect(r.code === 0, `--fixed-length ${n} failed`);
      }

      // a Fortran include and an #include of a file in an include folder: not found, then found with -I
      const inc2 = ctx.scratch('includes');
      fs.mkdirSync(path.join(inc2, '.git'));
      fs.mkdirSync(path.join(inc2, 'src'));
      fs.mkdirSync(path.join(inc2, 'include'));
      fs.writeFileSync(path.join(inc2, 'src', 'uses.F90'), "module uses_m\n  implicit none\n  include 'consts.inc'\n"
        + '#include "macros.h"\nend module uses_m\n');
      fs.writeFileSync(path.join(inc2, 'include', 'consts.inc'), 'integer, parameter :: n = 3\n');
      fs.writeFileSync(path.join(inc2, 'include', 'macros.h'), '#define X 1\n');
      const i1 = ctx.run(`${fdf} generate src -o "${out}/includes"`, { cwd: inc2, label: 'includes without -I' });
      ctx.expect((i1.out.match(/include file not found: \S+ \[include-missing\]/g) ?? []).length === 2,
        'an include and an #include of a file in an include folder: not two include-missing warnings');
      const i2 = ctx.run(`${fdf} generate src -I include -o "${out}/includes"`,
        { cwd: inc2, label: 'with -I include' });
      ctx.expect(!i2.out.includes('[include-missing]'), 'with -I include, a file is still not found');

      // a link to a private procedure: unresolved, shown as code; with the private entities shown, a link
      const lnk = ctx.scratch('links');
      fs.writeFileSync(path.join(lnk, 'links.f90'), LINKS);
      const l1 = ctx.run(`${fdf} generate "${lnk}/links.f90" -o "${out}/links"`,
        { label: 'a link to a private entity' });
      const linked = () => fs.readFileSync(path.join(out, 'links', 'links_m.mdx'), 'utf8');
      ctx.expect(l1.code === 0 && /\[\[hidden\]\] links to nothing: no hidden in the project/.test(l1.out)
        && linked().includes('See `hidden` and [`shown`]('), 'a link to a private entity: no warning, or not code');
      const l2 = ctx.run(`${fdf} generate "${lnk}/links.f90" -o "${out}/links" --display public,protected,private`,
        { label: 'the same, with the private entities shown' });
      ctx.expect(l2.code === 0 && !l2.out.includes('[link-unresolved]') && linked().includes('See [`hidden`]('),
        'with the private entities shown, the link still does not resolve');

      // from docs/ with ../src: in a copy with no config file (a .git of its own stops the search for one), the pages
      // name ../src; from its top folder with src, src; with the project's config file, if it has one, src
      const repoFlag = '--repo https://github.com/OWNER/REPOSITORY';
      const bare = ctx.scratch('no-config');
      fs.mkdirSync(path.join(bare, '.git'));
      fs.mkdirSync(path.join(bare, 'docs'));
      fs.cpSync(path.join(ctx.project, 'src'), path.join(bare, 'src'), { recursive: true });
      ctx.run(`${fdf} generate ../src -o "${out}/dd" ${repoFlag}`, { cwd: path.join(bare, 'docs'),
        label: 'generate ../src from docs/, with no config file' });
      const dd = fs.readFileSync(path.join(out, 'dd', 'solver_kernels.mdx'), 'utf8');
      ctx.expect(dd.includes('file="../src/') && dd.includes('/blob/main/../src/'), 'from docs/, no ../src/ there');
      ctx.run(`${fdf} generate src -o "${out}/top" ${repoFlag}`,
        { cwd: bare, label: 'generate src from the top folder' });
      const top = fs.readFileSync(path.join(out, 'top', 'solver_kernels.mdx'), 'utf8');
      ctx.expect(top.includes('file="src/') && top.includes('/blob/main/src/'), 'from the top folder, no src/ there');
      if (ctx.exists('fumadocs-fortran.config.mjs') || ctx.exists('fumadocs-fortran.config.js')) {
        ctx.run(`${fdf} generate ../src -o "${out}/dd-config" ${repoFlag}`, { cwd: ctx.site,
          label: 'generate ../src from docs/, with the config file' });
        const ddc = fs.readFileSync(path.join(out, 'dd-config', 'solver_kernels.mdx'), 'utf8');
        ctx.expect(ddc.includes('file="src/'), 'from docs/ with the config file, the pages do not name src/');
      }

      fs.cpSync(path.join(ctx.site, 'content', 'docs', 'api'), path.join(out, 'api'), { recursive: true });
      fs.writeFileSync(path.join(out, 'api', 'notes.mdx'), '---\ntitle: Notes\n---\n\nWritten by hand.\n');
      ctx.run(`${fdf} generate src -o "${out}/api"`, { label: 'generate over a page written by hand' });
      const meta = JSON.parse(fs.readFileSync(path.join(out, 'api', 'meta.json'), 'utf8'));
      ctx.expect(fs.existsSync(path.join(out, 'api', 'notes.mdx')) && !meta.pages.includes('notes'),
        'the page written by hand is gone, or in the sidebar');

      ctx.run(`${fdf} generate src -o "${out}/reference"`, { label: 'generate into reference/, the default URL' });
      const ref = fs.readFileSync(path.join(out, 'reference', 'demo.mdx'), 'utf8');
      ctx.expect(ref.includes('](/docs/api/'), 'with the default --base-url, the links do not start /docs/api/');
      ctx.run(`${fdf} generate src -o "${out}/reference" --base-url /docs/reference`, { label: 'with --base-url' });
      const ref2 = fs.readFileSync(path.join(out, 'reference', 'demo.mdx'), 'utf8');
      ctx.expect(ref2.includes('](/docs/reference/') && !ref2.includes('](/docs/api/'), '--base-url left the links');

      // the page budget's note: a budget of 2 KB, which pages of one entity pass
      const split = ctx.run(`${fdf} generate src -o "${out}/split" --split 2k`, { label: 'a page budget of 2 KB' });
      ctx.expect(split.code === 0 && ENTRIES['page-over-budget'].pattern.test(split.out)
        && split.out.includes('info:'), 'a page budget of 2 KB gave no page-over-budget note');

      // check's drift: a page edited and one deleted; then generate, after which check passes
      const drift = `src -o "${out}/drift"`;
      ctx.run(`${fdf} generate ${drift}`, { label: 'a reference for check' });
      const d0 = ctx.run(`${fdf} check ${drift}`, { allowFail: true, label: 'check the reference as written' });
      if (d0.out.includes('prebuild mode')) {
        ctx.note('  check\'s drift is not checked: the config file sets prebuild mode');
      } else {
        ctx.expect(d0.code === 0, `check on the reference as written: exit ${d0.code}`);
        fs.appendFileSync(path.join(out, 'drift', 'demo.mdx'), '\nEdited by hand.\n');
        fs.rmSync(path.join(out, 'drift', 'gtsv.mdx'));
        const d1 = ctx.run(`${fdf} check ${drift}`, { allowFail: true, label: 'check after an edit and a deletion' });
        ctx.expect(d1.code === 1 && d1.out.includes('2 files differ from what generate would write'),
          `check after an edit and a deletion: exit ${d1.code}, or no "2 files differ"`);
        ctx.run(`${fdf} generate ${drift}`, { label: 'generate again' });
        const d2 = ctx.run(`${fdf} check ${drift}`, { allowFail: true, label: 'check after generate' });
        ctx.expect(d2.code === 0, `check after generate: exit ${d2.code}`);
      }

      // --watch with FUMADOCS_FORTRAN_WATCH=poll, stopped after 15 s: the command itself (exec, so that the time
      // limit's SIGTERM reaches it), which exits 0 on it
      const bin = path.join(ctx.site, 'node_modules', '.bin', 'fumadocs-fortran');
      const w = ctx.run(`exec "${bin}" generate src -o "${out}/watch" --watch`, {
        env: { FUMADOCS_FORTRAN_WATCH: 'poll' }, timeout: 15_000, allowFail: true, label: 'generate --watch, polling',
      });
      ctx.expect(w.out.includes('watching for changes, polling every 500 ms'),
        'with FUMADOCS_FORTRAN_WATCH=poll, --watch does not say it polls');
    }

    // ---- a TanStack Start site whose vite.config.ts has the entry's block without its marked line: init prints that
    // line, and with it finds nothing to add to the file
    {
      const mark = ' // [!code ++]';
      const lines = page.blocks.find((b) => b.sections.includes('empty-page'))?.body.split('\n') ?? [];
      const added = lines.filter((l) => l.endsWith(mark)).map((l) => l.replace(mark, '').trim());
      ctx.expect(added.length === 1, `#empty-page marks ${added.length} lines, not one`);
      const init = (name, config) => {
        const dir = ctx.scratch(name);
        const site = path.join(dir, 'docs');
        fs.cpSync(path.join(ctx.project, 'src'), path.join(dir, 'src'), { recursive: true });
        fs.mkdirSync(site);
        fs.writeFileSync(path.join(site, 'package.json'),
          '{ "dependencies": { "@tanstack/react-start": "^1.170.0", "fumadocs-mdx": "^16.1.0" } }\n');
        fs.writeFileSync(path.join(site, 'vite.config.ts'),
          `export default defineConfig({ plugins: [\n${config.join('\n')}\n] });\n`);
        return ctx.run(`${fdf} init --root ..`, { cwd: site, label: `init, ${name}` }).out;
      };
      const without = init('tanstack-start', lines.filter((l) => !l.endsWith(mark)));
      ctx.expect(without.split('\n').some((l) => l.startsWith('  + ') && l.slice(4).trim() === added[0]),
        `init on a TanStack Start site does not print ${added[0]}`);
      const withIt = init('tanstack-start-filter', lines.map((l) => l.replace(mark, '')));
      ctx.expect(withIt.includes('vite.config.ts has its edits already'), 'with the filter, init still prints an edit');
    }

    // ---- building: the sidebar's meta.json, a file from above the site, the search route
    {
      const meta = 'docs/content/docs/meta.json';
      ctx.write(meta, '{ "pages": ["index"] }\n');
      const b1 = ctx.build({ label: 'a meta.json without the folder' });
      // the page as drawn, without the payload's scripts, which hold the tree of every page
      const drawn = () => (ctx.outHtml('/docs') ?? '').replace(/<script\b[\s\S]*?<\/script>/g, '');
      const without = ctx.count(drawn(), 'apiReference');
      ctx.write(meta, '{ "pages": ["index", "api"] }\n');
      const b2 = ctx.build({ label: 'a meta.json with the folder' });
      const withIt = ctx.count(drawn(), 'apiReference');
      fs.rmSync(path.join(ctx.project, meta));
      ctx.expect(b1.code === 0 && b2.code === 0 && without === 0 && withIt > 0,
        `"API reference" in the first page's sidebar: ${without} without the folder in meta.json, ${withIt} with it`);

      // the setting as the entry writes it
      const root = /`(turbopack: [^`]+)`/.exec(page.text)?.[1];
      ctx.write('notes.md', 'Notes of the project.\n');
      ctx.write('docs/content/docs/notes.mdx', '---\ntitle: Notes\n---\n\n<include>../../../notes.md</include>\n');
      const o1 = ctx.build({ label: 'a page that includes a file from above the site', allowFail: true });
      const undo = ctx.seed('docs/next.config.mjs', (t) => `import path from 'node:path';\n${
        t.replace('const config = {', `const config = {\n  ${root},`)}`);
      const o2 = ctx.build({ label: 'the same page, with Turbopack\'s root' });
      ctx.expect(o1.code !== 0 && ENTRIES['outside-root'].pattern.test(o1.out),
        'a file from above the site did not stop the build');
      ctx.expect(o2.code === 0 && (ctx.outHtml('/docs/notes') ?? '').includes('Notes of the project.'),
        `with ${root}, the page lacks the file from above the site`);
      undo();
      for (const f of ['notes.md', 'docs/content/docs/notes.mdx']) fs.rmSync(path.join(ctx.project, f));

      // the template's route, whose path the message gives
      ctx.seed('docs/app/api/search/route.ts', (t) => t.replace('export const revalidate = false;\n', '')
        .replace('staticGET: GET', 'GET'));
      const b3 = ctx.build({ label: 'a search route that is not static', allowFail: true });
      ctx.expect(b3.code !== 0 && /Failed to collect configuration for \/api\/search\b(?!\.json)/.test(b3.out),
        'a search route that is not static did not stop the build with the route\'s path, /api/search');
    }

    // ---- every message heading against the logs
    const logs = allLogs(ctx.logs);
    const plain = (t) => t.replace(/`/g, '');
    const logText = plain(logs.text);
    for (const [id, e] of Object.entries(ENTRIES)) {
      if (!e.message) continue;
      if (e.outside) {
        ctx.note(`  #${id}: printed in ${e.outside}`);
        continue;
      }
      if (e.from && !logs.phases.has(e.from)) {
        ctx.note(`  #${id}: not checked, as ${e.from} did not run`);
        continue;
      }
      const parts = e.pattern ? [] : plain(heading(id)).split(', ');
      for (const w of [...parts, ...(e.words ?? [])]) {
        ctx.expect(logText.includes(plain(w)), `#${id}: "${w}" is in no log of this run`);
      }
      if (e.pattern) ctx.expect(e.pattern.test(logText), `#${id}: no log of this run matches ${e.pattern}`);
    }

    // ---- the Docker route, as the page writes it: detached, the development server for the shell, a free port
    const block = page.blocks.find((b) => b.lang === 'bash' && b.sections.includes('without-nodejs'));
    const cmd = block && ctx.commands(block.body)[0];
    if (!ctx.expect(cmd?.startsWith('docker run ') && cmd.includes('-p 127.0.0.1:3000:3000'),
      'the page has no docker run command with port 3000 published on 127.0.0.1')) return;
    if (!ctx.has('docker')) {
      ctx.note('  the Docker route is not run: docker is not on PATH');
      return;
    }
    // the container runs the site's node_modules, which hold Linux builds only when the steps ran on Linux
    if (process.platform !== 'linux') {
      ctx.note(`  the Docker route is not run: the steps ran on ${process.platform}, whose node_modules Linux cannot run`);
      return;
    }
    const port = await freePort();
    const name = `fdf-get-started-${process.pid}`;
    const detached = cmd.replace(' -it ', ` -d --name ${name} --memory 4g `)
      .replace('127.0.0.1:3000:3000', `127.0.0.1:${port}:3000`).replace(/ bash$/, " bash -c 'cd docs && npm run dev'");
    ctx.expect(detached !== cmd && detached.endsWith("'cd docs && npm run dev'"), 'the docker command did not adapt');
    const started = ctx.run(detached, { label: 'the Docker route' });
    if (started.code !== 0) return;
    try {
      let status = 0;
      let html = '';
      for (let i = 0; i < 240 && status !== 200; i++) {
        try {
          const r = await fetch(`http://127.0.0.1:${port}/docs/api/`);
          status = r.status;
          html = await r.text();
        } catch {
          await new Promise((ok) => setTimeout(ok, 500));
        }
      }
      ctx.note(`  ${ctx.checkPage('docker', '/docs/api', status, html)}`);
      ctx.run(`docker logs ${name}`, { label: 'the Docker route\'s output', allowFail: true });
    } finally {
      ctx.run(`docker rm -f ${name}`, { label: 'the Docker route stopped', allowFail: true });
    }
  },
};
