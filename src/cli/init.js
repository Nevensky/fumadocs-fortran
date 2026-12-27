// init (SPEC §2.4, §1.4): writes fumadocs-fortran.config.mjs into the project's top folder from what it finds there
// (fpm.toml and its [extra.ford], a FORD project file, the sources, their forms and the cpp names they test) and in the
// Fumadocs site (its folder, packages and MDX configuration), and adds the cache folder to the top folder's
// .gitignore. It prints the edits Get started makes to the site, and edits none of the site's TypeScript. In prebuild
// mode it also git-ignores the output folder in the site (and the folder of FORD's page_dir pages), and adds prebuild
// and predev scripts that generate the reference to the site's package.json (or prints them, when it cannot).
//
// Exit 0: the config written; 2: a config file is there (without --force), no site is found, a usage or setup error.

import fs from 'node:fs';
import path from 'node:path';
import { UsageError, and } from './args.js';
import { processIO, say } from './report.js';
import { CONFIG_FILES } from '../config/index.js';
import { OutputError } from '../emit/generate.js';
import { toPosix } from '../source/files.js';
import { FUMADOCS_CORE_MIN, LARGE_LINES, compareVersions, findSite, readProject } from '../init/detect.js';
import {
  CACHE_ENTRY, CONFIG_FILE, addIgnore, addScripts, configText, dirsText, fordReport, makePlan, number, shellWord,
  shownPath, summaryLines, writeFile,
} from '../init/write.js';
import { docsName, siteEdits } from '../init/edits.js';

/** The documentation site's address, for the guides init names. */
const HOMEPAGE = JSON.parse(fs.readFileSync(new URL('../../package.json', import.meta.url), 'utf8')).homepage
  ?? 'https://nevensky.github.io/fumadocs-fortran/';
const guide = (slug) => `${HOMEPAGE.replace(/\/?$/, '/')}docs/${slug}`;

const WIDTH = 120;

/** A line of prose wrapped at WIDTH columns, its later lines indented under its first's text. */
function wrapped(text, indent = '', hang = `${indent}  `) {
  const lines = [];
  let cur = indent;
  for (const word of String(text).split(' ').filter(Boolean)) {
    const lead = lines.length ? hang : indent;
    if (cur.length > lead.length && cur.length + 1 + word.length > WIDTH) {
      lines.push(cur);
      cur = `${hang}${word}`;
    } else cur = cur.length > lead.length ? `${cur} ${word}` : `${cur}${word}`;
  }
  lines.push(cur);
  return lines.join('\n');
}

const isDir = (p) => {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
};

const isFile = (p) => {
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
};

/** The command a site's script runs to generate the reference: from the top folder, where the config file is. */
function generateCommand(siteDir, root) {
  const up = toPosix(path.relative(siteDir, root));
  return up ? `cd ${shellWord(up)} && fumadocs-fortran generate` : 'fumadocs-fortran generate';
}

const init = {
  name: 'init',
  summary: 'write a fumadocs-fortran.config.mjs for this project and its Fumadocs site, and print the edits the site '
    + 'needs',
  usage: 'init',
  options: [
    {
      flag: '--root', value: 'DIR',
      summary: "the project's top folder, which the config file goes into (default: the working folder)",
    },
    {
      flag: '--site', value: 'DIR',
      summary: "the Fumadocs site's folder, whose package.json depends on fumadocs-mdx (default: the top folder's docs, "
        + 'else the working folder)',
    },
    {
      flag: '--from-ford', value: 'FILE',
      summary: "name this FORD project file in the config, and print the settings it ignores and where the reference "
        + "differs from FORD's",
    },
    {
      flag: '--mode', value: 'commit|prebuild', choices: ['commit', 'prebuild'],
      summary: 'commit (default): the generated pages are committed; prebuild: the site generates them before each '
        + 'build and dev run, git ignores them, and init adds the scripts that do it to its package.json',
    },
    { flag: '--force', summary: 'replace a config file that is there' },
  ],
  notes: [
    'init finds the sources (src_dir of a FORD project file or of fpm.toml\'s [extra.ford], fpm\'s source-dir, src, '
      + 'else the top folder), their forms and the cpp names their #if, #ifdef, #ifndef and #elif test: the HPC '
      + 'guards among them (_OPENMP, _OPENACC, USE_MPI, MPI, __MPI, HAVE_MPI, __CUDA, USE_CUDA, _CUDA, USE_GPU) go '
      + 'into cpp.macros, the others into a comment with their counts. output.dir goes into the site\'s content folder. '
      + 'init adds .fumadocs-fortran-cache/ to the top folder\'s .gitignore, and prints the edits Get started makes to '
      + 'the site: it edits none of its TypeScript.',
  ],
  /**
   * Exit 0: the config written; 2: a config file there without --force, no site found, a usage or setup error.
   * @param {Record<string, unknown> & { _: string[] }} flags
   * @param {{ cwd: string, stdout: { write(s: string): unknown }, stderr: { write(s: string): unknown } }} [io]
   */
  async run(flags, io = processIO()) {
    if (flags._.length) {
      throw new UsageError(`init takes no paths, not ${flags._.join(' ')}: --root names the top folder`);
    }
    const cwd = io.cwd;
    const shown = (p) => shownPath(p, cwd) || '.';
    const root = path.resolve(cwd, String(flags.root ?? '.'));
    if (!isDir(root)) throw new UsageError(`--root ${flags.root}: no such folder`);
    const existing = CONFIG_FILES.map((n) => path.join(root, n)).filter(isFile);
    if (existing.length && !flags.force) {
      throw new UsageError(`${shown(existing[0])} is there already: --force replaces it`);
    }
    const found = findSite({ cwd, root, site: flags.site });
    if (!found) {
      throw new UsageError(`no Fumadocs site found: neither ${shown(path.join(root, 'docs'))} nor the working folder `
        + 'has a package.json that depends on fumadocs-mdx; --site names the site\'s folder');
    }
    if (!found.site) throw new UsageError(`--site ${flags.site}: no package.json there that depends on fumadocs-mdx`);
    const site = found.site;
    const mode = flags.mode === 'prebuild' ? 'prebuild' : 'commit';
    const project = await readProject({ cwd, root, ford: flags.fromFord });
    const ford = flags.fromFord === undefined ? undefined : path.resolve(cwd, String(flags.fromFord));
    const plan = makePlan({ project, site, root, mode, ford });

    // the config file, then the .gitignore files and the site's scripts
    const file = path.join(root, CONFIG_FILE);
    writeFile(file, configText(plan));
    const replaced = existing.filter((f) => f !== file);
    for (const f of replaced) {
      try {
        fs.rmSync(f);
      } catch (e) {
        throw new OutputError(f, e);
      }
    }
    const cache = addIgnore(path.join(root, '.gitignore'), CACHE_ENTRY,
      "fumadocs-fortran's cache: the modules.json of external projects");
    let prebuild = null;
    if (mode === 'prebuild') {
      // the generated folders, which the site writes before each build: the reference, and FORD's page_dir pages
      const ignore = (abs, what) => {
        const inSite = path.relative(site.dir, abs);
        const under = inSite && !inSite.startsWith('..') && !path.isAbsolute(inSite);
        const ignoreFile = path.join(under ? site.dir : root, '.gitignore');
        const entry = `/${toPosix(under ? inSite : path.relative(root, abs))}/`;
        const ignored = addIgnore(ignoreFile, entry, `${what}, which the site generates before each build `
          + '(fumadocs-fortran, prebuild mode)');
        return { abs, ignoreFile, entry, ignored };
      };
      const ignores = [ignore(plan.output.abs, 'the API reference')];
      if (plan.pages) ignores.push(ignore(plan.pages.abs, "FORD's pages"));
      const command = generateCommand(site.dir, root);
      const pkg = path.join(site.dir, 'package.json');
      const scripts = addScripts(pkg, { prebuild: command, predev: command });
      prebuild = { ignores, command, pkg, scripts };
    }

    // what init wrote
    const out = (s = '') => io.stdout.write(`${s}\n`);
    const said = existing.includes(file) ? ', in place of the one there' : '';
    const deleted = replaced.length ? `; deleted ${and(replaced.map(shown))}, which it replaces` : '';
    out(`wrote ${shown(file)}${said}${deleted}`);
    for (const line of summaryLines(plan)) out(wrapped(line, '  ', '    '));
    for (const x of project.config.ignored) {
      if (x.file !== project.config.files.fpm || x.key.startsWith('extra.ford.')) continue;
      out(wrapped(`fpm.toml: ${x.key} is not read: ${x.reason}`, '  ', '    '));
    }
    out(cache === 'added' ? `added ${CACHE_ENTRY} to ${shown(path.join(root, '.gitignore'))}`
      : `${shown(path.join(root, '.gitignore'))} ignores ${CACHE_ENTRY} already`);
    if (prebuild) printPrebuild(out, prebuild, shown);
    if (!project.sources.length) {
      const top = root === path.resolve(cwd) ? 'the working folder' : shown(root);
      say(io, `warning: no Fortran source found in ${dirsText(plan.sources.dirs)}; if ${top} is not the project's top `
        + 'folder, --root names it');
    }
    if (plan.output.taken) {
      say(io, `warning: ${shown(plan.output.abs)} holds files the generator did not write: give output.dir another `
        + 'folder before generating, as generate would write its pages in among them');
    }

    // FORD's settings
    const fordText = fordReport(project, cwd);
    if (fordText) {
      out('');
      out(`${fordText.label}: ${number(fordText.keys)} FORD ${fordText.keys === 1 ? 'setting' : 'settings'}, `
        + `${number(fordText.ignored.length)} of them ignored${fordText.ignored.length ? ':' : ''}`);
      for (const x of fordText.ignored) out(wrapped(`${x.key}: ${x.reason}`, '  ', '    '));
      out("where the reference differs from FORD's:");
      for (const d of fordText.differences) out(wrapped(d, '  ', '    '));
    } else for (const w of project.config.warnings) say(io, `warning: ${w}`);

    // the site, and the edits Get started makes to it
    const { math, graphs, languages } = plan.output;
    printSite(io, out, site, { math, graphs, languages }, shown);
    const edits = siteEdits(site, { math, graphs });
    const todo = edits.filter((e) => !e.done);
    out('');
    if (!todo.length) out('the site has the edits Get started makes');
    else {
      out(wrapped(`the edits Get started makes to the site (${guide('get-started')}), which init does not make:`));
      for (const e of todo) {
        out('');
        const note = e.missing ? ` (${e.file ? 'the site has no such file: ' : ''}the lines of Fumadocs' template)` : '';
        out(`${e.file ? `${shown(path.join(site.dir, e.file))}: ` : ''}${e.about}${note}`);
        for (const l of e.lines) {
          out(l.op === 'note' ? wrapped(l.text, '  ', '    ') : l.op === '@' ? `  @@ ${l.text}` : `  ${l.op} ${l.text}`);
        }
      }
      const done = edits.filter((e) => e.done).map((e) => shown(path.join(site.dir, e.file)));
      if (done.length) out(`\n${and(done)} ${done.length === 1 ? 'has its edits' : 'have their edits'} already`);
    }

    // a large reference
    if (plan.large) {
      out('');
      out(wrapped(`large reference: ${number(plan.large)} lines of sources, over ${number(LARGE_LINES)}; Large `
        + `references (${guide('guides/large-references')}) gives:`));
      out(wrapped(`output.source 'link'${graphs ? " and output.graphs 'units'" : ''}, commented out in ${CONFIG_FILE}: `
        + 'smaller pages and a faster build', '  ', '    '));
      if (mode !== 'prebuild') {
        out(wrapped('init --mode prebuild: the site generates the reference before each build, rather than commit it',
          '  ', '    '));
      }
      out(wrapped("in the site: the search index as api/search.json, the sidebar without prefetching, Mermaid's narrow "
        + 'layout outside the reference, one Open Graph image for the generated pages, and fumadocs-fortran '
        + 'trim-export after a static export over 1 GB', '  ', '    '));
    }

    // next
    out('');
    printNext(out, { site, root, cwd, mode, prebuild, shown });
    return 0;
  },
};

export default init;

/** What prebuild mode changed in the site, or what to change by hand. */
function printPrebuild(out, p, shown) {
  for (const x of p.ignores) {
    const ignoreFile = shown(x.ignoreFile);
    out(x.ignored === 'added' ? `added ${x.entry} to ${ignoreFile}` : `${ignoreFile} ignores ${x.entry} already`);
  }
  const pkg = shown(p.pkg);
  const s = p.scripts;
  // a command stays on a line of its own, whole, to be copied
  if (s.error) {
    out(`${pkg} is not edited, as ${s.error}: add the scripts prebuild and predev, which run:`);
    out(`  ${p.command}`);
    return;
  }
  if (s.added.length) {
    out(`added the ${s.added.length === 1 ? 'script' : 'scripts'} ${and(s.added)} to ${pkg}, which run:`);
    out(`  ${p.command}`);
  }
  if (s.present.length) {
    out(`${pkg}: ${and(s.present)} ${s.present.length === 1 ? 'runs' : 'run'} fumadocs-fortran already`);
  }
  for (const k of s.kept) {
    out(wrapped(`${pkg}: its ${k.name} script is left as it is (${k.current}); have it run the generator first:`, '',
      '  '));
    out(`  ${p.command}`);
  }
  const there = p.ignores.map((x) => x.abs).filter((d) => fs.existsSync(d)).map(shown);
  if (there.length) {
    out(there.length === 1 ? `${there[0]} is there; if git tracks it, stop tracking it:`
      : `${and(there)} are there; if git tracks them, stop tracking them:`);
    for (const d of there) out(`  git rm -r --cached ${shellWord(d)}`);
  }
}

/** The site: its folder, versions, MDX configuration, and what its packages let the pages show. */
function printSite(io, out, site, { math, graphs, languages }, shown) {
  const dir = shown(site.dir);
  const versions = ['fumadocs-core', 'fumadocs-mdx'].filter((n) => site.packages[n])
    .map((n) => `${n} ${site.packages[n].version ?? site.packages[n].spec}`);
  const mdx = site.api === 'macro' ? `the docs collection in ${site.mdxFile} (fumadocs-mdx/macro)`
    : site.api === 'config' ? `the docs collection in ${site.mdxFile}` : 'no docs collection found';
  out('');
  out(wrapped(`site: ${dir}${versions.length ? `, ${versions.join(', ')}` : ''}; ${mdx}`, '', '  '));
  const has = (n) => Object.hasOwn(site.packages, n);
  out(wrapped(math ? `maths: remark-math and rehype-katex${has('katex') ? ', and katex for its stylesheet'
    : "; katex is no dependency of the site's: add katex@0.16 for its stylesheet"}`
    : `maths: no remark-math and rehype-katex, so the config shows maths as code; Add maths and graphs adds them `
      + `(${guide('guides/site-setup')})`, '  ', '    '));
  out(wrapped(graphs ? 'graphs: pele'
    : 'graphs: no pele, so the config leaves the graphs out; Add maths and graphs adds it', '  ', '    '));
  if (languages.includes('feynman')) {
    const drawn = docsName(site, 'remarkFeynman');
    out(wrapped(`diagrams: fumadocs-feynman, so the config keeps the doc comments' feynman blocks${drawn ? ''
      : '; give withFortran its remarkFeynman in remarkPlugins, and add its Feynman to the components, or a page with '
        + 'one stops the build'}`, '  ', '    '));
  }
  const core = site.packages['fumadocs-core'];
  if (!core) say(io, `warning: ${dir} depends on no fumadocs-core`);
  else if (core.version && compareVersions(core.version, FUMADOCS_CORE_MIN) < 0) {
    say(io, `warning: ${dir} has fumadocs-core ${core.version}, older than ${FUMADOCS_CORE_MIN}, the oldest the `
      + 'generated pages are checked with: update fumadocs-core and fumadocs-ui');
  }
  if (site.satteri) {
    say(io, `warning: Sätteri compiles the docs collection in ${shown(path.join(site.dir, site.mdxFile))}, and runs `
      + "no remark or rehype plugin, so withFortran does nothing there: leave out compiler: 'satteri'");
  }
  if (!site.told.contentDir) {
    say(io, `warning: init cannot tell the docs' folder from ${shown(path.join(site.dir, site.mdxFile
      ?? site.loaderFile))}: check output.dir`);
  }
  if (!site.told.docsRoute) {
    say(io, `warning: init cannot tell the docs' route from ${shown(path.join(site.dir, site.loaderFile))}: check `
      + 'output.baseUrl');
  }
  if (!site.api && !site.loaderFile) {
    say(io, `warning: ${dir} has no source.config.ts and no lib/source.ts: the edits name the template's files`);
  }
}

/** The next commands: install the package in the site, then generate the reference (or run the site, in prebuild). */
function printNext(out, { site, root, cwd, mode, prebuild, shown }) {
  const where = shown(site.dir);
  const prefix = path.resolve(cwd) === site.dir ? '' : ` --prefix ${shellWord(where)}`;
  const steps = [];
  if (!site.packages['fumadocs-fortran']) steps.push(`npm install${prefix} fumadocs-fortran`);
  const command = generateCommand(site.dir, root);
  if (mode === 'prebuild' && prebuild && !prebuild.scripts.error && !prebuild.scripts.kept.length) {
    steps.push(`npm run${prefix} dev`);
    out('next, run the site, which generates the reference first (predev):');
  } else {
    if (site.scripts.reference !== command) {
      steps.push(`npm pkg set${prefix} scripts.reference=${shellWord(command)}`);
    }
    steps.push(`npm run${prefix} reference`);
    out(mode === 'prebuild' ? 'next, generate the reference:'
      : 'next, generate the reference with a script of the site, and commit it with the site:');
  }
  for (const s of steps) out(`  ${s}`);
}
