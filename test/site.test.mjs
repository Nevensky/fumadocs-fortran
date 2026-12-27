// The docs site: the checks its build runs first (docs/package.json's check script), what its pages say about the
// package against the package, its stylesheet and the generated pages, the width of the docs' prose, and the IR's
// schema, which the build then copies to where its $id points (docs/scripts/copy-schema.mjs), then its own
// code (docs/lib/shared.ts, and the components as docs/components/mdx.tsx registers them): the links next/link
// never sees, those of hover cards, source headers, graph nodes and the llms files, get what it gives the others,
// the base path the site is served under and, in the static export, a page's trailing slash, so that a link to an
// anchor of the page being read only scrolls; the search index's route, api/search.json, and the path the search
// dialog fetches it from; and the search records of its pages, deep dives (Accordion) included, compiled in docs/, where
// the site builds and withFortran's folders are. The site's modules are bundled with esbuild, with one React; that part
// needs the site's node_modules (scripts/docs.sh keeps them in a Docker volume) and is skipped without them.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

export default async function ({ ok, eq, here, out }) {
  const repo = path.join(here, '..');
  const docs = path.join(repo, 'docs');
  const read = (p) => fs.readFileSync(path.join(repo, p), 'utf8');

  // ---- the docs checks, which need no packages: the site's build runs them as its prebuild (npm run check), and so
  // does this test, with node: check-docs (the pages against the code and the house rules), gen-examples --check (Doc
  // comments' examples), check-cli (Command line), check-api (JavaScript API) and check-readme (the README and the
  // contributor guide)
  const checks = (JSON.parse(read('docs/package.json')).scripts?.check ?? '').split('&&')
    .map((c) => c.trim().split(/\s+/));
  eq(checks.map(([node, script]) => `${node} ${script}`), ['check-docs', 'gen-examples', 'check-cli', 'check-api',
    'check-readme'].map((n) => `node scripts/${n}.mjs`), "the site's check script runs the five docs checks");
  for (const [, script, ...args] of checks) {
    const r = spawnSync(process.execPath, [script, ...args], { cwd: docs, encoding: 'utf8' });
    const said = `${r.stdout}${r.stderr}`.trim().split('\n');
    ok(r.status === 0, `docs/${[script, ...args].join(' ')} passes: ${said.slice(-15).join('\n')}`);
  }

  // ---- the guides' test, which runs before a deployment and not on a pull request, has a check for each entry of
  // Troubleshooting, and none for an entry that the page lacks
  {
    const { ENTRIES } = await import(pathToFileURL(path.join(docs, 'scripts/phases/troubleshooting.mjs')).href);
    const entries = read('docs/content/docs/guides/troubleshooting.mdx').matchAll(/^### .*\[#([\w-]+)\]$/gm);
    eq(Object.keys(ENTRIES).sort(), [...entries].map((m) => m[1]).sort(),
      "docs/scripts/phases/troubleshooting.mjs has a check for each entry of Troubleshooting");
  }

  // ---- a command that updates the package names @latest. Without it, npm keeps to what package.json asks for: a range
  // such as ^0.9.1, which ends before 0.10.0, or a GitHub spec. The guides' test cannot tell, as it installs a tarball
  for (const rel of ['docs/content/docs/guides/site-setup.mdx', 'CHANGELOG.md']) {
    const updates = read(rel).split('\n').filter((l) => /^\s*npm install\b.*\sfumadocs-fortran\b/.test(l));
    ok(updates.length > 0 && updates.every((l) => /\sfumadocs-fortran@latest(\s|$)/.test(l)),
      `${rel} updates the package to npm's latest: ${updates.join('; ')}`);
  }

  // ---- the dev server: docs/package.json's dev script starts next dev without source maps, which the Showcase's
  // large pages need, and scripts/docs.sh dev runs that script rather than a next dev of its own
  ok(/\bnext dev\b.*--disable-source-maps/.test(JSON.parse(read('docs/package.json')).scripts?.dev ?? ''),
    "docs/package.json's dev script runs next dev --disable-source-maps");
  const devCase = /\n {2}dev\)\n([\s\S]*?)\n {4};;/.exec(read('scripts/docs.sh'))?.[1] ?? '';
  ok(/"\$IMAGE" npm run dev -- /.test(devCase) && !/\bnext dev\b/.test(devCase.replace(/^\s*#.*$/gm, '')),
    `scripts/docs.sh dev runs the site's npm run dev, not next dev itself: ${devCase}`);

  // ---- check-docs' rules for the sidebar, the deep dives and the brief, and report-repeats, on a scratch copy of the
  // pages (the rest of the repository linked): a folder of images alone (a FORD project's media) needs no meta entry,
  // where a folder with a page does; a bare <Accordion> fails, as fumadocs-ui's throws at render; a Troubleshooting
  // entry the brief's Failures and fixes lacks fails, and so does a brief's link to an id Troubleshooting lacks; a link
  // to a heading fails when its page has no such id, as github-slugger makes them (a repeat's -1, punctuation dropped)
  // or as an explicit [#id] gives it, on the same page, on another (with a trailing slash) or in an href;
  // report-repeats lists a passage two pages share, and exits 0
  const copy = path.join(out, 'site-docs-copy');
  fs.rmSync(copy, { recursive: true, force: true });
  fs.mkdirSync(path.join(copy, 'docs'), { recursive: true });
  for (const [from, to, skip] of [[repo, copy, 'docs'], [docs, path.join(copy, 'docs'), 'content']]) {
    for (const name of fs.readdirSync(from)) {
      if (name !== skip && name !== '.git') fs.symlinkSync(path.join(from, name), path.join(to, name));
    }
  }
  fs.cpSync(path.join(docs, 'content'), path.join(copy, 'docs', 'content'), { recursive: true });
  const page = (p) => path.join(copy, 'docs/content/docs', p);
  const append = (p, s) => fs.appendFileSync(page(p), s);
  fs.mkdirSync(page('guides/media'));
  fs.writeFileSync(page('guides/media/plot.png'), '');
  fs.mkdirSync(page('guides/extra'));
  fs.writeFileSync(page('guides/extra/page.mdx'), ['---\ntitle: Extra\n---\n\nA page.\n', '## Same name\n',
    '## Same name\n', "## What's in v1.2?\n", '[a](#same-name-1), [b](#whats-in-v12), [c](#missing-here),',
    '[d](/docs/reference/components#fortrancomponents), [e](/docs/reference/components/#nowhere) and',
    '<a href="/docs/get-started#nowhere-too">f</a>; not `[g](#in-code)`.\n', '## media_dir and page_dir\n',
    '## The [Extra][x] page\n', '[h](#media_dir-and-page_dir) and [i](#the-extra-page).\n', '[x]: /docs\n'].join('\n'));
  append('guides/embed.mdx', '\n<Accordion title="x">\n\nHidden.\n\n</Accordion>\n');
  append('guides/troubleshooting.mdx', '\n### A planted entry [#planted]\n\nIts cause. Its fix.\n');
  const brief = fs.readFileSync(page('agents/index.mdx'), 'utf8');
  fs.writeFileSync(page('agents/index.mdx'), brief.replace('\n## Failures and fixes [#failures]\n',
    '\n## Failures and fixes [#failures]\n\nSee [nothing](/docs/guides/troubleshooting#nothing).\n'));
  const planted = 'the planted passage of eleven words runs on two pages here';
  append('guides/site-setup.mdx', `\nAt the end, ${planted}.\n`);
  append('guides/generate.mdx', `\nOnce more, ${planted}.\n`);
  const run = (script, ...args) => spawnSync(process.execPath, [path.join(docs, 'scripts', script), ...args, copy],
    { encoding: 'utf8' });
  const checked = run('check-docs.mjs');
  const problems = checked.stdout.split('\n').filter((l) => l.startsWith('docs/'));
  const wanted = [
    /^docs\/content\/docs\/guides\/meta\.json: extra is in docs\/content\/docs\/guides and no meta file lists it/,
    /^docs\/content\/docs\/guides\/embed\.mdx:\d+: <Accordion> outside <Accordions>/,
    /^docs\/content\/docs\/guides\/troubleshooting\.mdx:\d+: the entry #planted has no row in the brief's Failures/,
    /^docs\/content\/docs\/agents\/index\.mdx:\d+: #nothing is no heading of docs\/content\/docs\/guides\/troubleshoot/,
    /^docs\/content\/docs\/guides\/extra\/page\.mdx:13: #missing-here is no heading of docs\/content\/docs\/guides\//,
    /^docs\/content\/docs\/guides\/extra\/page\.mdx:14: #nowhere is no heading of docs\/content\/docs\/reference\/co/,
    /^docs\/content\/docs\/guides\/extra\/page\.mdx:15: #nowhere-too is no heading of docs\/content\/docs\/get-st/,
  ];
  ok(checked.status === 1 && problems.length === wanted.length && wanted.every((w) => problems.some((p) => w.test(p))),
    "check-docs on a copy finds the unlisted folder with a page, the bare Accordion, the brief's missing row and its "
    + 'link to no entry, and three links to no heading, and passes the folder of images and the links to a repeated, '
    + `a punctuated, a snake_case, a reference-linked and an explicit id: ${problems.join('\n')}`);
  const repeats = run('report-repeats.mjs', '--json');
  let passages = [];
  try {
    passages = JSON.parse(repeats.stdout).passages;
  } catch {
    // reported below
  }
  ok(repeats.status === 0 && passages.some((p) => p.text.toLowerCase().includes(planted)
    && [p.a.file, p.b.file].sort().join() === ['docs/content/docs/guides/generate.mdx',
      'docs/content/docs/guides/site-setup.mdx'].join()),
  `report-repeats exits 0 and lists the passage planted on Set up your site and Generate: ${repeats.stderr}`);

  // ---- check-readme on CHANGELOG.md's links to the site, which the Changelog page includes: on a copy of the
  // repository whose CHANGELOG links a page without its trailing slash, before an anchor and alone, and an anchor the
  // page lacks, each is a problem; a link with its slash, and a link off the site, are not
  {
    const { checkReadme } = await import(pathToFileURL(path.join(docs, 'scripts', 'check-readme.mjs')).href);
    const root = path.join(out, 'site-changelog-copy');
    fs.rmSync(root, { recursive: true, force: true });
    fs.mkdirSync(root, { recursive: true });
    for (const name of fs.readdirSync(repo)) {
      if (name !== 'CHANGELOG.md' && name !== '.git') fs.symlinkSync(path.join(repo, name), path.join(root, name));
    }
    const site = 'https://nevensky.github.io/fumadocs-fortran/docs';
    fs.writeFileSync(path.join(root, 'CHANGELOG.md'), ['# Changelog', '',
      `See [a](${site}/reference/cli#exit-codes-and-messages), [b](${site}/reference/cli),`,
      `[c](${site}/reference/cli/#nowhere), [d](${site}/reference/cli/#exit-codes-and-messages) and`,
      '[e](https://semver.org/).', ''].join('\n'));
    const found = checkReadme(root).filter((p) => p.startsWith('CHANGELOG.md'));
    const wanted = [/^CHANGELOG\.md:3: .*cli#exit-codes-and-messages lacks the trailing slash/,
      /^CHANGELOG\.md:3: .*cli lacks the trailing slash/, /^CHANGELOG\.md:4: .*#nowhere$/];
    ok(found.length === wanted.length && wanted.every((w) => found.some((p) => w.test(p))),
      'check-readme finds the CHANGELOG\'s two links without their trailing slash and its link to no anchor, and '
      + `passes the link with its slash and the one off the site: ${found.join('\n')}`);
  }

  // ---- check-links on an llms file's links to the site's origin, on a small export under a base path: another
  // project's pages there are left alone, where a link without the base path, to a page or a folder of the export, and
  // one to a page the export lacks are each a problem
  {
    const root = path.join(out, 'site-links-export');
    fs.rmSync(root, { recursive: true, force: true });
    fs.mkdirSync(path.join(root, 'docs'), { recursive: true });
    for (const file of ['index.html', 'docs/index.html', 'about.html']) fs.writeFileSync(path.join(root, file), '');
    const origin = 'https://owner.github.io';
    const good = ['/my-docs/', '/my-docs/docs/', '/other-docs/', '/other-docs', '/other/docs/page#anchor', '/my-docs-2/'];
    const bad = [['/docs/', 'without the base path'], ['/docs/page/#a', 'without the base path'],
      ['/about', 'without the base path'], ['/', 'without the base path'], ['/my-docs/docs/page/', 'to nothing']];
    const listed = `- \`\`\`md\n  [in code](${origin}/docs/)\n  \`\`\`\n1. ~~~md\n   [in code](${origin}/docs/)\n   ~~~\n`;
    fs.writeFileSync(path.join(root, 'llms.txt'),
      listed + [...good, ...bad.map(([href]) => href)].map((href) => `- [a](${origin}${href})`).join('\n'));
    const r = spawnSync(process.execPath, [path.join(docs, 'scripts', 'check-links.mjs'), root, '/my-docs', origin],
      { encoding: 'utf8' });
    const said = `${r.stdout}${r.stderr}`.split('\n').filter((l) => l.startsWith('absolute Markdown link'));
    eq(said.sort(), bad.map(([href, what]) => `absolute Markdown link (llms) ${what}: ${href}  [llms.txt]`).sort(),
      "check-links finds an llms file's links that lost the base path or lead to no page, and no other project's, nor "
        + 'those of a code sample in a list');
  }

  // ---- check-links on the page actions' Markdown URL where two of the scripts that Next.js writes a page's payload
  // into share it: a cut inside the URL, or inside the prop's name, is no problem, and a URL to another page's copy
  // still is one
  {
    const root = path.join(out, 'site-actions-export');
    fs.rmSync(root, { recursive: true, force: true });
    const write = (file, text) => {
      fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
      fs.writeFileSync(path.join(root, file), text);
    };
    write('index.html', '');
    write('_next/static/chunks/a.js', '{get url(){return u("/fumadocs-ui/dist/layouts/shared/page-actions.js")},'
      + 'env:{BASE_URL:"/my-docs/"}}');
    const prop = (page) => `null,{"markdownUrl":"/llms.mdx/docs/${page}/content.md"}`;
    const scripts = (chunks) => chunks
      .map((chunk) => `<script>self.__next_f.push(${JSON.stringify([1, chunk])})</script>`).join('');
    const pages = { whole: 'whole', url: 'url', name: 'name', other: 'whole' };
    for (const [page, copy] of Object.entries(pages)) {
      const text = prop(copy);
      const at = page === 'whole' ? text.length : page === 'name' ? 10 : text.indexOf(`/${copy}/`) + 3;
      write(`docs/${page}/index.html`, `<body>${scripts([text.slice(0, at), text.slice(at)])}</body>`);
      write(`llms.mdx/docs/${page}/content.md`, '');
    }
    const r = spawnSync(process.execPath, [path.join(docs, 'scripts', 'check-links.mjs'), root, '/my-docs'],
      { encoding: 'utf8' });
    const said = `${r.stdout}${r.stderr}`.split('\n').filter((l) => l.startsWith('page actions'));
    eq(said, ["page actions' Markdown URL to another page's copy (/my-docs/llms.mdx/docs/other/content.md or "
      + '/my-docs/llms.mdx/docs/other.md expected): /my-docs/llms.mdx/docs/whole/content.md  [docs/other/index.html]'],
    "check-links reads a page action's Markdown URL that two scripts of the payload share");
  }

  // a section of a page: its heading's line (an explicit [#id] after it, and a step's number before it, are left out
  // of the match) and what follows, up to the next heading as deep or deeper
  const sectionOf = (text, heading) => {
    const lines = text.split('\n');
    const at = lines.findIndex((l) => l.replace(/\s*\[#[^\]]+\]\s*$/, '').replace(/^(#+\s+)\d+\.\s+/, '$1')
      === heading);
    if (at < 0) return '';
    const depth = /^#+/.exec(heading)[0].length;
    const end = lines.findIndex((l, i) => i > at && new RegExp(`^#{1,${depth}}\\s`).test(l));
    return lines.slice(at, end < 0 ? lines.length : end).join('\n');
  };

  // ---- the Components page
  const comp = read('docs/content/docs/reference/components.mdx');
  const section = (heading) => {
    const i = comp.indexOf(`\n${heading}\n`);
    const ends = ['\n## ', '\n### '].map((h) => comp.indexOf(h, i + 1)).filter((j) => j > i);
    return i < 0 ? '' : comp.slice(i, Math.min(...ends, comp.length));
  };
  // what the page draws: its text without the code blocks, whose MDX is only shown
  const unfenced = (s) => s.replace(/^(`{3,})[^\n]*\n[\s\S]*?\n\1[ \t]*$/gm, '');
  const refSection = section('## FortranRef');
  // every FortranRef of the section outside its code blocks is in an expression: the three examples, the last a
  // sentence that starts with text
  const live = unfenced(refSection);
  const refsIn = (s) => (s.match(/<FortranRef\b/g) ?? []).length;
  const examples = [...live.matchAll(/\{<>([\s\S]*?)<\/>\}/g)].map((m) => m[1]).filter(refsIn);
  ok(refSection && !refSection.includes('<Tabs') && examples.length === 3
    && examples.reduce((n, e) => n + refsIn(e), 0) === refsIn(live),
  'the live FortranRef examples stand outside Tabs, whose box clips a card, as expressions, which search leaves out');
  // so does the live strip of FortranVariants, whose cards Tabs clip where the browser lacks anchor positioning
  const variantsSection = section('## FortranVariants and FortranVariant');
  ok(variantsSection && !variantsSection.includes('<Tabs') && /<FortranVariants>/.test(unfenced(variantsSection)),
    'the live FortranVariants strip stands outside Tabs, whose box clips its cards');
  // the Mermaid component that Add maths and graphs registers is the package's, which shows a diagram Pele cannot parse
  // as its code (test/fumadocs.test.mjs)
  const setUp = sectionOf(read('docs/content/docs/guides/site-setup.mdx'), '## Draw the graphs');
  ok(/import \{ Mermaid \} from 'fumadocs-fortran\/mermaid';/.test(setUp),
    "Add maths and graphs' Draw the graphs registers the Mermaid component of fumadocs-fortran/mermaid");
  // the site's diagrams take their colours from style.css, as any site's do: its own CSS sets no Pele variable
  ok(!/--pele-[\w-]+\s*:/.test(read('docs/app/global.css')), "the site's global.css leaves Pele's variables to style.css");
  ok(!/title: \{\s*type: 'string',\s*required: true/.test(section('### Props of FortranGraph')),
    "FortranGraph's title is optional");
  // a link without the base path leaves the site; one without the slash reloads the page it is on
  const publish = read('docs/content/docs/guides/github-pages.mdx');
  const based = sectionOf(publish, "## Keep the reference's links on the site");
  ok(/off the site/.test(based) && /redirect/.test(based),
    "Publish on GitHub Pages' section on the components' links says what a link lacking the base path does, and what "
    + 'one lacking the slash does');
  // the Styling table against style.css: a kind's variable is said to colour graph nodes when, and only when, it does
  const css = fs.readFileSync(path.join(repo, 'style.css'), 'utf8');
  const nodeRule = /\.pele \.pele-node\.fdf\w+ \{ --fdf-c: var\((--fdf-[\w-]+)\); \}/g;
  const nodeVars = new Set([...css.matchAll(nodeRule)].map((m) => m[1]));
  const rows = [...comp.matchAll(/^\| (`--fdf-[^|]*) \| ([^|]*) \|$/gm)]
    .map((m) => ({ vars: [...m[1].matchAll(/`(--fdf-[\w-]+)`/g)].map((v) => v[1]), graphs: /\bgraph/.test(m[2]) }));
  const said = new Set(rows.filter((r) => r.graphs).flatMap((r) => r.vars));
  eq([...nodeVars].filter((v) => !said.has(v)), [], 'the Styling table names every variable that colours graph nodes');
  eq([...said].filter((v) => v.startsWith('--fdf-k-') && !nodeVars.has(v)), [],
    'the Styling table says no kind variable colours graph nodes that does not');

  // ---- the Meanings section against style.css: the terms it lists, the rule it shows, and what it quotes
  const meanings = section('## Meanings');
  // the terms of the stylesheet's meanings, :where([data-term='…'], …) { --fdf-mean: … }
  const meaningRule = /:where\(((?:\[data-term='[^']+'\](?:\[data-arg\])?(?:,\s*)?)+)\)\s*\{\s*--fdf-mean:/g;
  const terms = new Set([...css.matchAll(meaningRule)]
    .flatMap((m) => [...m[1].matchAll(/\[data-term='([^']+)'\]/g)].map((t) => t[1])));
  const listed = new Set([...meanings.matchAll(/`([a-z][\w-]*)`/g)].map((m) => m[1]));
  const unlisted = [...terms].filter((t) => !listed.has(t));
  ok(terms.size > 0 && !unlisted.length,
    `the Meanings section names every term style.css has a meaning for: ${unlisted}`);
  const hdf5 = /```css title="app\/global.css"\n(\[data-term='hdf5'\] \{[\s\S]*?\n\})\n```/.exec(comp)?.[1];
  ok(!!hdf5 && read('docs/app/global.css').includes(hdf5) && /<FortranBadge kind="hdf5"/.test(unfenced(comp)),
    "the HDF5 meaning the page shows is the site's own, for a badge the page draws");
  // a quote follows its pill, with no other code between them: the stylesheet's own words, its strings run together
  const flat = meanings.replace(/\s+/g, ' ');
  const quote = (pill) => new RegExp(`\`${pill.replace(/[()*]/g, '\\$&')}\`[^\`"]*"([^"]*)"`).exec(flat)?.[1]
    .replace(/\\(.)/g, '$1');
  const meaning = (term) => {
    const m = new RegExp(`:where\\(\\[data-term='${term}'\\]\\) \\{\\s*--fdf-mean: ((?:"[^"]*"\\s*)+);`).exec(css);
    return m && [...m[1].matchAll(/"([^"]*)"/g)].map((s) => s[1]).join('');
  };
  const quoted = [quote('allocatable'), quote('character(*)')];
  const meant = [meaning('allocatable'), meaning('assumed-length')];
  ok(meant.every(Boolean) && quoted.every((q, i) => q === meant[i]),
    `the Meanings section quotes style.css's meanings of allocatable and of the * of character(*): ${quoted}`);
  const preview = /<Tab value="Preview">\s*<FortranArgs>([\s\S]*?)<\/FortranArgs>/
    .exec(section('## FortranArgs and FortranArg'))?.[1] ?? '';
  ok(/attrs="[^"]*\ballocatable\b/.test(preview) && preview.includes('dims="(lda,*)"')
    && preview.includes('type="character(*)"'),
  'the FortranArg preview has the allocatable, (lda,*) and character(*) whose meanings the Meanings section quotes');
  // its type parameters' rows, drawn and shown as MDX, as the generator writes them: the type with kind or len, and a
  // default as the one attribute
  const paramRow = new RegExp('<FortranArg name="(\\w+)" type="([^"]*)"(?: attrs="([^"]*)")? '
    + 'decl="integer, (kind|len) :: (\\w+)(?: = (\\w+))?"(?: /)?>', 'g');
  const params = [...comp.matchAll(paramRow)];
  ok(params.some((m) => m[4] === 'kind' && m[6]) && params.every((m) => m[1] === m[5] && m[2] === `integer, ${m[4]}`
    && (m[3] ?? '') === (m[6] ? `default ${m[6]}` : '')),
  "the Components page shows its type parameters' rows as the generator writes them");

  // ---- the home page's sample, against the generated entry of the same procedure
  const home = read('docs/app/(home)/page.tsx');
  const sk = read('docs/content/docs/showcase/modern/solver_kernels.mdx');
  const at0 = sk.indexOf('### norm2_parallel');
  const generated = at0 < 0 ? '' : sk.slice(at0, sk.indexOf('\n### ', at0 + 1));
  ok(generated.includes('<FortranArgs'), 'the Showcase has the entry of norm2_parallel');
  eq([...generated.matchAll(/columns="[^"]*"|decl="[^"]*"/g)].map((m) => m[0]).filter((a) => !home.includes(a)), [],
    "the home page's sample has the generated columns and declarations");
  ok(/name="nrm"[^>]*\sresult\s/.test(home), "the sample's result row is a result");
  ok(/refs=\{dp\}/.test(home) && home.includes("title: 'dp ⇒ real64'"), "the sample's dp has its hover card");
  // its cards are the generated ones: those of the rows, MPI_Comm's from the registry among them, each row's in the
  // object its refs name, whose notes the sample writes with the line it reads from the file, and that of the Calls
  // line
  const file = /^const FILE = '([^']+)';$/m.exec(home)?.[1] ?? '';
  const noted = (r, text) => {
    const at = r.note ? r.note.lastIndexOf(` ${file}:`) : -1;
    return !r.note || (!!file && at > 0 && /^\d+$/.test(r.note.slice(at + file.length + 2))
      && text.includes(`\`${r.note.slice(0, at)} \${FILE}:`));
  };
  const cards = [...generated.matchAll(/<FortranArg name="(\w+)"[^>]* refs=\{(\{.*?\})\}(?: \/)?>/g)]
    .flatMap((m) => Object.entries(JSON.parse(m[2])).map(([n, r]) => [m[1], n, r]));
  const uncarded = cards.filter(([row, n, r]) => {
    const v = new RegExp(`name="${row}"[^>]*\\srefs=\\{(\\w+)\\}`).exec(home)?.[1];
    const text = v && new RegExp(`\\n  const ${v}: Record<string, FortranRefTarget> = \\{(\\n[\\s\\S]*?)\\n  \\};`)
      .exec(home)?.[1];
    return !text?.includes(`\n    ${n}: {`) || !noted(r, text)
      || !['href', 'title', 'detail'].every((k) => text.includes(`${k}: '${r[k]}'`));
  }).map(([row, n]) => `${row}: ${n}`);
  ok(cards.some(([, n]) => n === 'MPI_Comm') && !uncarded.length,
    `the home page's sample has the cards of the generated rows, MPI_Comm's among them: ${uncarded}`);
  // the card's note, the registry's hints, since task 3.3 (B3)
  const call = /\*\*Calls:\*\* <FortranRef href="([^"]+)" title="([^"]+)" detail="([^"]+)"(?: note="([^"]+)")?>/.exec(generated);
  ok(!!call && [`href="${call[1]}"`, `title="${call[2]}"`, `detail="${call[3]}"`, ...(call[4] ? [`note="${call[4]}"`] : [])]
    .every((a) => home.includes(a)), "the home page's Calls line has the generated library card of MPI_Allreduce");
  const calls = '<FortranGraph title="Call graph" collapsed>';
  ok(generated.includes(calls) && home.includes(calls), 'the sample has the call graph, collapsed, as the generated entry');
  ok(/<FortranSource[^>]*>\s*\{code\}\s*<\/FortranSource>/.test(home),
    'the sample has a source block that opens to the code');
  const lit = ['...noTimeLimit,', "lang: 'f90',",
    'transformers: [transformerFortranSyntax(), transformerFortranDirectives()],'].join('\n    ');
  ok(home.includes(lit), "its code has the directives' colours and marks, whichever highlighter fumadocs has");
  const intro = read('docs/content/docs/index.mdx');
  ok(['hover card', 'graphs', 'block that opens', 'table of contents'].every((w) => intro.includes(w)),
    "the Introduction's list of what a page holds names the rows' cards, the graphs, the source and the kind letters");

  // ---- the prose of the docs keeps to 120 characters a line: the hand-written pages (the Showcase's reference and its
  // sources page are generated, its index is not), the READMEs, the contributor guide and CHANGELOG, outside code
  // blocks, JSX lines, Markdown tables and TypeTable props, whose descriptions are a string each. PLAN.md is left out:
  // some of its lines, older than this check, are longer.
  const longLines = (name) => {
    const out = [];
    let fence = '';
    let props = false;
    read(name).split('\n').forEach((line, i) => {
      const t = line.trim();
      const open = /^(`{3,}|~{3,})/.exec(t)?.[1];
      if (fence) {
        if (open && open[0] === fence[0] && open.length >= fence.length && t === open) fence = '';
        return;
      }
      if (open) {
        fence = open;
        return;
      }
      if (/^<TypeTable\b/.test(t)) props = true;
      if (props) {
        if (t === '/>') props = false;
        return;
      }
      if (!/^[<{|]/.test(t) && line.length > 120) out.push(`${name}:${i + 1} (${line.length})`);
    });
    return out;
  };
  // the generated pages, as docs/lib/source.ts's isGenerated has them
  const generatedPage = (p) => p.startsWith('docs/content/docs/showcase/')
    && p !== 'docs/content/docs/showcase/index.mdx';
  const mdx = (dir) => fs.readdirSync(path.join(repo, dir), { withFileTypes: true }).flatMap((d) => {
    const p = `${dir}/${d.name}`;
    if (d.isDirectory()) return mdx(p);
    return p.endsWith('.mdx') && !generatedPage(p) ? [p] : [];
  });
  const prose = [...mdx('docs/content/docs'), 'README.md', 'CHANGELOG.md', 'docs/README.md', 'docs/CONTRIBUTING.md'];
  const long = prose.flatMap(longLines);
  ok(['reference/components.mdx', 'showcase/index.mdx'].every((p) => prose.includes(`docs/content/docs/${p}`))
    && !prose.some(generatedPage) && !long.length, `the prose of the docs keeps to 120 characters a line: ${long}`);
  // fumadocs-mdx 16 leaves the mdxOptions in a collection's call out of the site's server code, not a constant with them
  eq(prose.flatMap((p) => (read(p).match(/^(?:const|let) \w+ = (?:applyMdxPreset|withFortran)\(.*/gm) ?? [])
    .map((line) => `${p}: ${line}`)), [], 'no example has a constant for the MDX options');

  // ---- the search index, which the search dialog fetches whole on its first search: exported as api/search.json,
  // which a server that compresses by type (nginx, serve) sends as application/json, compressed, where api/search, the
  // name in Fumadocs' templates, has no extension and goes uncompressed; and fetched by the dialog under the base path
  const routes = fs.readdirSync(path.join(docs, 'app', 'api'), { recursive: true })
    .map((p) => p.split(path.sep).join('/')).filter((p) => /(^|\/)route\.[jt]sx?$/.test(p)).sort();
  eq(routes, ['search.json/route.ts'], "the site's routes under app/api: the search index's alone, named search.json");
  ok(read('docs/components/search.tsx').includes('useStaticSearch({ from: `${basePath}/api/search.json` })'),
    'the search dialog fetches the index from ${basePath}/api/search.json');

  // ---- the IR's schema at its $id: the build, once the checks pass (prebuild), copies schema/ir-1.json into the site's
  // public folder at the path its $id has under the site's address, the package's homepage, which the static export
  // serves; git ignores the copy. A schema whose $id lies elsewhere stops the build.
  ok(JSON.parse(read('docs/package.json')).scripts?.prebuild === 'npm run check && node scripts/copy-schema.mjs',
    "the site's prebuild runs the checks, then copy-schema");
  ok(read('docs/.gitignore').split('\n').includes('/public/schema/'), 'git ignores the copies, docs/public/schema/');
  const { copySchemas } = await import(pathToFileURL(path.join(docs, 'scripts/copy-schema.mjs')).href);
  const homepage = JSON.parse(read('package.json')).homepage;
  const pub = path.join(out, 'site-public');
  let copies;
  try {
    copies = copySchemas({ dir: pub });
  } catch (e) {
    copies = e.message;
  }
  eq(copies, [{ file: 'ir-1.json', path: 'schema/ir-1.json', id: JSON.parse(read('schema/ir-1.json')).$id }],
    'copy-schema copies schema/ir-1.json to public/schema/ir-1.json');
  ok(new URL('schema/ir-1.json', homepage).href === 'https://nevensky.github.io/fumadocs-fortran/schema/ir-1.json'
    && fs.readFileSync(path.join(pub, 'schema', 'ir-1.json'), 'utf8') === read('schema/ir-1.json'),
  "the copy is the schema, byte for byte, where the site's address puts its $id");
  const elsewhere = path.join(out, 'site-schemas');
  fs.mkdirSync(elsewhere, { recursive: true });
  fs.writeFileSync(path.join(elsewhere, 'x.json'), JSON.stringify({ $id: 'https://example.org/schema/x.json' }));
  let refused = '';
  try {
    copySchemas({ from: elsewhere, dir: path.join(out, 'site-public-x') });
  } catch (e) {
    refused = e.message;
  }
  eq(refused, `x.json: its $id, https://example.org/schema/x.json, is not a file under the site's address, ${homepage}`,
    "copy-schema refuses a schema whose $id is not under the site's address");

  // the packages that the checks below need are the site's own: without one, they are skipped
  const { dependencies, devDependencies } = JSON.parse(read('docs/package.json'));
  eq(['esbuild', 'pele', 'react', 'react-dom'].filter((p) => !{ ...dependencies, ...devDependencies }[p]), [],
    "the site's package.json names each package that the checks of its code need");
  const need = createRequire(path.join(docs, 'package.json'));
  let esbuild;
  try {
    esbuild = need('esbuild');
    for (const p of ['react', 'react-dom/server', 'pele/package.json']) need.resolve(p);
  } catch {
    console.log("site checks skipped: the docs site's node_modules are not installed");
    return;
  }

  // the modules under test, as the site imports them; React and react-dom from the site, once
  const dir = path.join(out, 'site-check');
  fs.mkdirSync(dir, { recursive: true });
  const entry = path.join(dir, 'entry.tsx');
  const at = (p) => JSON.stringify(path.join(docs, p));
  fs.writeFileSync(entry, [
    "import { createElement as h } from 'react';",
    "import { renderToStaticMarkup } from 'react-dom/server';",
    `import { siteHref, siteLinks } from ${at('lib/shared.ts')};`,
    "import { createFortranComponents } from 'fumadocs-fortran/react';",
    "import { Mermaid } from 'fumadocs-fortran/mermaid';",
    'export { siteHref, siteLinks };',
    // as components/mdx.tsx registers them
    'const all = { ...createFortranComponents({ href: siteHref }),',
    '  Mermaid: (props) => h(Mermaid, { ...props, href: siteHref, narrow: 320 }) };',
    'export const html = (name, props, ...children) => renderToStaticMarkup(h(all[name], props, ...children));',
  ].join('\n'));
  const site = {
    name: 'site',
    setup(b) {
      // the package from this repository, whatever docs/node_modules links to
      b.onResolve({ filter: /^fumadocs-fortran\/react$/ }, () => ({ path: path.join(repo, 'react/index.js') }));
      b.onResolve({ filter: /^fumadocs-fortran\/mermaid$/ }, () => ({ path: path.join(repo, 'react/mermaid.js') }));
      b.onResolve({ filter: /^(react(-dom)?(\/.*)?|pele)$/ }, (a) => ({ path: need.resolve(a.path) }));
      // Next's own stand-in, which a bundle outside Next lacks
      b.onResolve({ filter: /^server-only$/ }, () => ({ path: 'server-only', namespace: 'empty' }));
      b.onLoad({ filter: /.*/, namespace: 'empty' }, () => ({ contents: '' }));
    },
  };
  const bundle = path.join(dir, 'site.mjs');
  await esbuild.build({
    entryPoints: [entry], outfile: bundle, bundle: true, format: 'esm', platform: 'node', jsx: 'automatic',
    logLevel: 'silent', plugins: [site],
    // CommonJS inside an ES module bundle: React's require() calls need one
    banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
  });
  // shared.ts reads the environment as it loads: one copy of the bundle per environment
  const load = async (env, tag) => {
    const keep = { ...process.env };
    Object.assign(process.env, env);
    for (const [k, v] of Object.entries(env)) if (v === undefined) delete process.env[k];
    try {
      return await import(`${pathToFileURL(bundle).href}?${tag}`);
    } finally {
      for (const k of Object.keys(env)) {
        if (keep[k] === undefined) delete process.env[k];
        else process.env[k] = keep[k];
      }
    }
  };
  const ex = await load({ DOCS_EXPORT: '1', NEXT_PUBLIC_BASE_PATH: '/fdf' }, 'export');
  const dev = await load({ DOCS_EXPORT: undefined, NEXT_PUBLIC_BASE_PATH: undefined }, 'dev');

  // ---- siteHref
  eq(['/docs/m#a', '/docs/m', '/docs/m/', '/docs/m?x=1#a', '/', '/og/docs/image.png', '/llms.mdx/docs/content.md']
    .map((x) => ex.siteHref(x)), ['/fdf/docs/m/#a', '/fdf/docs/m/', '/fdf/docs/m/', '/fdf/docs/m/?x=1#a', '/fdf/',
    '/fdf/og/docs/image.png', '/fdf/llms.mdx/docs/content.md'],
  "siteHref: the base path, and in the export a page's trailing slash before its # or ?, as next/link writes them");
  const others = ['https://gcc.gnu.org/x.html#y', '//host/docs/m', '#a', 'docs/m', '', undefined];
  eq(others.map((x) => ex.siteHref(x)), others, 'siteHref: other links stay as they are');
  eq(dev.siteHref('/docs/m#a'), '/docs/m#a', 'siteHref: the dev server has neither base path nor trailing slash');

  // ---- the components' links
  const hrefs = (s) => [...s.matchAll(/<a\b[^>]*?\shref="([^"]*)"/g)].map((m) => m[1].replace(/&amp;/g, '&'));
  const DP = { href: '/docs/m#dp', title: 'integer, parameter :: dp = kind(1d0)' };
  const GCC = { href: 'https://gcc.gnu.org/onlinedocs/gfortran/ISO_005fFORTRAN_005fENV.html', title: 'real64' };
  eq(hrefs(ex.html('FortranArg', { name: 'x', type: 'real(dp)', refs: { dp: DP } })),
    ['/fdf/docs/m/#dp', '/fdf/docs/m/#dp'],
    'a hover card in a row (the cell and its narrow copy) links to the page with its trailing slash');
  eq(hrefs(ex.html('FortranArg', { name: 'x', type: 'real(dp)', refs: JSON.stringify({ dp: DP }) })),
    ['/fdf/docs/m/#dp', '/fdf/docs/m/#dp'], 'refs given as JSON text get the same links');
  eq(hrefs(ex.html('FortranArg', { name: 'x', type: 'real(rk)', refs: { rk: GCC } })), [GCC.href, GCC.href],
    'a hover card that links off the site keeps its link');
  ok(!ex.html('FortranArg', { name: 'x', type: 'real(dp)', refs: '{not json' }).includes('fdf-ref'),
    'refs that are not JSON give no hover cards, as without the site');
  eq(hrefs(ex.html('FortranRef', { href: '/docs/m#solve', title: 'subroutine solve' }, 'solve')),
    ['/fdf/docs/m/#solve'], 'FortranRef in a page links with the trailing slash');
  eq(hrefs(ex.html('FortranSource', { file: 'a.f90', line: 3, href: '/src/a.f90#L3' })), ['/fdf/src/a.f90#L3'],
    'a source link to a file on the site gets the base path and no slash');
  eq(hrefs(dev.html('FortranArg', { name: 'x', type: 'real(dp)', refs: { dp: DP } })), ['/docs/m#dp', '/docs/m#dp'],
    'on the dev server a hover card links as generated');
  const chart = ['flowchart LR', '  n1("solve")', '  n2("helper")', '  n1 --> n2', '  click n1 href "/docs/m#solve"',
    '  click n2 href "/docs/other"'].join('\n');
  const graph = hrefs(ex.html('Mermaid', { chart }));
  ok(graph.length >= 2 && graph.every((x) => x === '/fdf/docs/m/#solve' || x === '/fdf/docs/other/'),
    `a graph node links to the page with its trailing slash: ${JSON.stringify(graph)}`);
  ok(ex.html('Mermaid', { chart: 'sequenceDiagram\n  A->>B: hello\n  B-->>' }).includes('sequenceDiagram'),
    'a diagram Pele cannot draw is shown as its code');
  // the shape's words the Meanings section quotes are the components' own
  const lda = /data-term="shape" data-arg="([^"]*)"/
    .exec(ex.html('FortranArg', { name: 'a', type: 'real(dp)', dims: '(lda,*)' }))?.[1];
  ok(!!lda && quote('(lda,*)') === lda, `the Meanings section quotes the components' words for (lda,*): ${lda}`);

  // ---- the llms files and the Markdown copies
  const md = [
    'See [`solve`](/docs/m#solve) and [Pele](https://github.com/obsidianmd/pele).',
    '<Card title="Showcase" href="/docs/showcase/modern">',
    '  click n1 href "/docs/m#solve"',
    '<FortranArg name="x" refs={{"dp":{"href":"/docs/m#dp","title":"t"}}} />',
    "refs={{ dp: { href: '/docs/m#dp', title: 't' } }}",
    '<FortranSource file="a.f90" line={3} href="https://github.com/o/r/blob/main/a.f90#L3" />',
    '<TypeTable type={{"href":{"type":"string"}}} />',
  ].join('\n');
  eq(ex.siteLinks(md).split('\n'), [
    'See [`solve`](/fdf/docs/m/#solve) and [Pele](https://github.com/obsidianmd/pele).',
    '<Card title="Showcase" href="/fdf/docs/showcase/modern/">',
    '  click n1 href "/fdf/docs/m/#solve"',
    '<FortranArg name="x" refs={{"dp":{"href":"/fdf/docs/m/#dp","title":"t"}}} />',
    "refs={{ dp: { href: '/fdf/docs/m/#dp', title: 't' } }}",
    '<FortranSource file="a.f90" line={3} href="https://github.com/o/r/blob/main/a.f90#L3" />',
    '<TypeTable type={{"href":{"type":"string"}}} />',
  ], 'siteLinks: Markdown links, href attributes, graph click lines and refs get the base path and the slash');
  eq(dev.siteLinks(md), md, 'siteLinks: on the dev server the Markdown is left as it is');

  // Code blocks are samples (the Components page shows the MDX the generator writes): their links stay as written. A
  // graph's own ```mermaid block, at any indentation, is the graph, whose click lines link; one inside a sample is not.
  const samples = [
    'See [`solve`](/docs/m#solve).',
    '```mdx',
    '<FortranRef href="/docs/m#solve" title="t">solve</FortranRef> and [x](/docs/x)',
    '```',
    '````mdx',
    '<FortranGraph title="Call graph" collapsed>',
    '```mermaid',
    '  click n2 href "/docs/m#dense"',
    '```',
    '</FortranGraph>',
    '````',
    '<FortranGraph title="Call graph">',
    '',
    '```mermaid',
    '  click n1 href "/docs/m#solve"',
    '```',
    '',
    '</FortranGraph>',
    '- a row\'s doc with its own diagram:',
    '',
    '  ~~~mermaid',
    '  click n3 href "/docs/other"',
    '  ~~~',
    'Inline ```code``` is no fence: [y](/docs/y).',
    '<Card title="Showcase" href="/docs/showcase/modern">',
    'A sample in inline code, `[z](/docs/z)`, keeps its link, and [y](/docs/y) does not.',
    '1. ```mdx',
    '   [z](/docs/z)',
    '   ```',
    '2. [y](/docs/y)',
  ];
  // the two lines whose links are a sample's (so are those to z: their replace finds nothing)
  const keep = new Set([2, 7]);
  const want = samples.map((l, i) => (keep.has(i) ? l : l
    .replace('(/docs/m#solve)', '(/fdf/docs/m/#solve)').replace('"/docs/m#solve"', '"/fdf/docs/m/#solve"')
    .replace('"/docs/other"', '"/fdf/docs/other/"').replace('(/docs/y)', '(/fdf/docs/y/)')
    .replace('"/docs/showcase/modern"', '"/fdf/docs/showcase/modern/"')));
  eq(ex.siteLinks(samples.join('\n')).split('\n'), want,
    "siteLinks: code samples keep their links, and the graphs' own mermaid blocks and the text around them do not");

  // ---- the search records of the pages, compiled with the site's MDX options and read as the static index
  // (app/api/search.json/route.ts) reads them. fumadocs keeps a component's element in the records as an HTML tag with
  // its attributes; the site keeps the text of the Fortran components alone (an argument's docs, the names on a Calls
  // line), so that search shows no markup and the index is smaller. The records are otherwise fumadocs' own.
  const { loadSite } = await import(pathToFileURL(path.join(repo, 'scripts/search/records.mjs')).href);
  // in docs/, as the site builds there: withFortran resolves its api folders (the showcases' references, for the pages'
  // <auto-fortran> and [[links]] and their code blocks' links) against the working folder, when lib/source.ts runs, at
  // the bundle's import, and when a page is compiled
  const cwd = process.cwd();
  process.chdir(docs);
  try {
  const search = await loadSite({ docs, out: path.join(dir, 'records') });
  // a page with Markdown images: fumadocs leaves them out of its records, as the site's build does with this
  // paragraph, and the records are read although the images are not where the build would find them
  let pictured;
  try {
    pictured = (await search.records('## Figures\n\nA graph ![graph](/graph.png) and the same ![graph](./graph.png).\n',
      'site')).contents.map((r) => r.content);
  } catch (e) {
    pictured = String(e.message).slice(0, 120);
  }
  eq(pictured, ['A graph  and the same .'], 'the search records of a page with Markdown images, without the images');
  const pagesIn = (d) => fs.readdirSync(path.join(repo, d), { withFileTypes: true })
    .flatMap((e) => (e.isDirectory() ? pagesIn(`${d}/${e.name}`) : e.name.endsWith('.mdx') ? [`${d}/${e.name}`] : []));
  // a Fortran component's tag as fumadocs writes it into a record (its text attributes, in quotes with " escaped), or
  // a code span, whose text is the page's own, such as the Components page's `<FortranArg>`
  const tagOrCode = /(?<!`)(`+)(?!`)[\s\S]*?(?<!`)\1(?!`)|<\/?Fortran[A-Z]\w*(?:\s+[\w-]+(?:="[^"]*")?)*\s*\/?>/g;
  const cutTags = (s) => s.replace(tagOrCode, (m, code) => (code ? m : ''));
  const tags = (sd) => [...sd.headings, ...sd.contents].filter((r) => cutTags(r.content) !== r.content);
  const norm = (rs, cut) => rs.map((r) => ({ ...r, content: (cut ? cutTags(r.content) : r.content)
    .replace(/\s+/g, ' ').trim() })).filter((r) => r.content);
  const tagged = [];
  const changed = [];
  let fumadocsTags = 0;
  let solver;
  for (const page of pagesIn('docs/content/docs')) {
    const text = read(page);
    const own = await search.records(text, 'site');
    const defaults = await search.records(text, 'defaults');
    if (page.endsWith('/solver_kernels.mdx')) solver = own;
    tagged.push(...tags(own).map((r) => `${page}: ${r.content.slice(0, 80)}`));
    fumadocsTags += tags(defaults).length;
    // fumadocs' records with the Fortran tags taken out, and those it leaves empty dropped
    const same = ['headings', 'contents'].every((k) => JSON.stringify(norm(own[k], false))
      === JSON.stringify(norm(defaults[k], true)));
    if (!same) changed.push(page);
  }
  ok(fumadocsTags > 0 && !tagged.length,
    `the search records hold no tag of a Fortran component, which fumadocs' own options keep: ${tagged.slice(0, 3)}`);
  eq(changed, [], "the search records are fumadocs' own, less the Fortran components' tags");
  // norm2_parallel's entry (generated, above): its heading, its Calls line with the name and without the card, and its
  // arguments' docs
  const callsLine = /^\*\*Calls:\*\* .*$/m.exec(generated)?.[0] ?? '';
  const callsText = callsLine.replace(/<FortranRef\b(?:\s+\w+(?:="[^"]*")?)*\s*>([\s\S]*?)<\/FortranRef>/g, '$1');
  const argDocs = [...generated.matchAll(/^<FortranArg\b[^\n]*[^/]>\n\n([\s\S]*?)\n\n<\/FortranArg>$/gm)]
    .map((m) => m[1]);
  const under = solver?.contents.filter((r) => r.heading === 'norm2_parallel').map((r) => r.content) ?? [];
  ok(!!solver?.headings.some((h) => h.id === 'norm2_parallel') && callsLine.includes('<FortranRef')
    && under.includes(callsText) && callsText.includes('`MPI_Allreduce`') && argDocs.length > 0
    && argDocs.every((d) => under.includes(d)),
  "norm2_parallel's records keep its heading, the MPI_Allreduce of its Calls line without the card, and its arguments'"
    + ` docs: ${JSON.stringify(under)}`);
  // a deep dive, a collapsed Accordion (DOCS-PLAN §4.4), stays searchable: its text reaches the records
  const deep = await search.records('## Large codes\n\n<Accordion title="Deep dive: memory">\n\nThe build of a large '
    + 'reference takes memory in proportion to its largest page.\n\n</Accordion>\n', 'site');
  ok(deep.contents.some((r) => r.content.includes('takes memory in proportion to its largest page')),
    `a deep dive's text (Accordion) reaches the search records: ${JSON.stringify(deep.contents)}`);
  } finally {
    process.chdir(cwd);
  }
}
