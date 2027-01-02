# Changelog

All notable changes to fumadocs-fortran are listed here, in a section for each release. The project follows
[semantic versioning](https://semver.org/): before 1.0.0, any release can change the generated pages, the options and
the components' props, so pin the version you use. The model that `dump` prints is IR 1.x from 0.9.0 on, which a later
1.x only extends.

## Unreleased

Generated pages change where a comment or a page of FORD's has what an entry below names: after the update, run your
reference script again and commit what it writes.

### Fixed

- **Search on Fumadocs 17.0.10 and later.** In the search records of a site's own pages, a `[[link]]` is its name, as on
  the page. With these versions of Fumadocs, 0.10.0 gave its address too: ``[`solve`](/docs/api/linalg#solve)``.
- **`{!file!}` below a list or a quote.** The include ends the list and puts the file after it, also on the line right
  below an item. It stopped the build with `Could not parse expression with acorn`, and in a `.md` page it stayed as
  text. Indented as the item's text is, it belongs to the item.
- **Links to a heading of FORD's pages.** `generate` checks the links that doc comments, the overview's introduction and
  the pages of `page_dir` have to another page. One to a heading that the page lacks leads to the page, where it kept
  an anchor that names nothing. A `link-unresolved` warning names it at its line, and a comment's link to a page that is
  not there too. A run with `--strict` fails on them.
- **The ids of headings with a formula or an image.** On a page of FORD's, `## The $x^2$ norm` has the id `the-x2-norm`,
  and an image adds nothing, as in FORD, so that links to these headings hold. The ids had a number in the place of
  each.
- **FORD comments with a formula such as `$\theta = \arg G$`.** They are read as FORD's, as are those that show a
  Doxygen command in code. The command made the whole comment Doxygen's: its `[[links]]` stayed as written, and
  `@endnote` was text.
- **Links with brackets or parentheses in the address.** `[the paper](<https://example.com/a paper.pdf>)` leads there,
  in a FORD comment and on FORD's pages, and so do an image and a link reference with such an address. It led to an
  address with the brackets, or with a link of its own in it. In `https://en.wikipedia.org/wiki/Norm_\(mathematics\)`,
  the word in parentheses was a formula. In Doxygen's style, a Markdown link was text when its address stood in angle
  brackets or had parentheses, as Wikipedia's do.
- **An argument whose diagram shows its source.** At the search level `arguments`, the record of such an argument has
  its text. It had the first line of the code block that the plugin made, such as fumadocs-feynman's for a diagram
  with `source`.

## 0.10.0 (2026-12-27)

Builds on Fumadocs 17 as well as on 16, from 16.18.4 on, so a site can stay on 16. There, update the package alone, in
the site's folder:

```bash
npm install fumadocs-fortran@latest
```

Without `@latest`, which the guides lacked, npm keeps to the range in `package.json`, and `^0.9.1` ends before 0.10.0.
The generated pages change: after the update, run your reference script again and commit what it writes, on 16 too.
Where no page of a reference changes, its manifest does, which records the version.

### Upgrading to Fumadocs 17

0.9.1 and older stop the build of a site on 17 at every page with a code block:
`WebAssembly.Module.exports(): Argument 0 must be a WebAssembly.Module`.

To take a site from 16 to 17, install the four packages together, in the site's folder. `fumadocs-mdx` 16 needs Node.js
22.15 or a later 22 release, or 23.5 or later.

```bash
npm install fumadocs-fortran@latest fumadocs-core@latest fumadocs-ui@latest fumadocs-mdx@latest
```

npm also installs `fumadocs-core` 17 alone, with no more than a warning, and the site then does not build.

The generated pages are the same for Fumadocs 16 and 17, as are the package's imports, components and stylesheet.

A site made with the Get started of 0.9.1 needs no other change. Another may:

- **The docs page.** Where `app/docs/[[...slug]]/page.tsx` reads `page.data.body` and `page.data.toc`, as in older
  sites, the build stops with `Property 'toc' does not exist`. Take both from
  `const { body: MDX, toc } = await page.data.load();`.
- **`fumadocs-ui`.** Fumadocs 17 has it on Base UI, so the command drops the alias `npm:@fumadocs/base-ui` that 16's
  templates give it. To stay on Radix UI, install `fumadocs-ui@npm:@fumadocs/radix-ui@latest` in its place.
- **The site's own `rehypeCodeOptions`.** Fumadocs 17 highlights with Highlights in place of Shiki. Take out `langs`,
  `lazy` and `engine`, and give `themes` the names of themes: a TextMate theme leaves the code without colours.
- **Collections in `source.config.ts`.** `fumadocs-mdx` 16 has them in `lib/source.ts`. Move `defineDocs` there,
  imported from `fumadocs-mdx/macro`, as
  [Get started](https://nevensky.github.io/fumadocs-fortran/docs/get-started/#source) has it. Take the command
  `fumadocs-mdx`, which 16 no longer has, out of the scripts in `package.json`, `postinstall` first, or `npm ci` fails.
  The alias of the `.source` folder in `tsconfig.json` goes too.
- **`codeLinks` with a very large reference.** The build takes more memory than on 16: with all of stdlib, 16 GB are too
  few. Leave `codeLinks` out there, as
  [Large references](https://nevensky.github.io/fumadocs-fortran/docs/guides/large-references/#memory) says.
- **Another Fumadocs site in the same npm workspace.** npm gives both one copy of fumadocs-fortran, which reads one
  `fumadocs-core`. Take both to 17 together, or the build of one of them stops.

Fumadocs' guides to [Fumadocs 17](https://www.fumadocs.dev/docs/next/upgrade/v17) and
[Fumadocs MDX 16](https://www.fumadocs.dev/docs/next/upgrade/mdx) have the rest, for a site with styles, layouts or a
search dialog of its own, and say what no build reports.

### Added

- **Fumadocs 17.** Code blocks build on Fumadocs 17, which highlights with
  [Highlights](https://diffs.com/docs#highlights) in place of Shiki. There Fumadocs' own lexers colour Fortran, and the
  package adds directives, `!$` lines and fypp. The options of `grammars`, the notations, the tints and the links of
  code blocks work as on 16. Ordinary code looks different: types, array names and punctuation have colours of their
  own, and dummy arguments have none.
  [Highlighting](https://nevensky.github.io/fumadocs-fortran/docs/reference/highlighting/) says what each of the two
  gives and how a site on 17 keeps the colours of 16. The code blocks of a site on 16 look as before.
- **Code blocks that a plugin of the site draws.**
  [`output.languages`](https://nevensky.github.io/fumadocs-fortran/docs/reference/cli/#languages), or
  `--languages feynman`, names the languages of code blocks that a remark plugin of the site draws, such as the
  `feynman` blocks of [fumadocs-feynman](https://nevensky.github.io/fumadocs-feynman/). Doc comments, the overview's
  introduction and FORD's pages keep them, on the generated pages and where `<auto-fortran>` embeds an entry. Every
  other language that Fumadocs' highlighter lacks still becomes `text`, as a site does not build with it. `init` writes
  the key for a site with fumadocs-feynman.

### Fixed

- **The server bundle with Fumadocs MDX 16.** Fumadocs MDX 16 validates front matter in the site's own server bundle,
  and `fortranPageSchema` brought the MDX plugins and the grammars into it. It brings the schema alone: the server code
  of a site made with `create-fumadocs-app` 16.3.37 is 2.8 MB, not 8.2 MB.
- **A later Fumadocs without a plugin that `withFortran` uses.** The site builds without what that plugin is for, and
  its graphs are drawn all the same. One that was missing stopped every page. So did a `fumadocs-core` without the
  module `mdx-plugins/stringifier`, which `remarkFortran` asks for.
- **Vite's dev server on Fumadocs MDX 16.** In a React Router site, the browser loads `lib/source.ts` too, and with it
  the MDX plugins that `fumadocs-fortran/mdx` imports. So it does in any site on Vite whose `tsconfig.json` sets
  `verbatimModuleSyntax`. The dev server stopped every docs page there:
  `Module "node:url" has been externalized for browser compatibility`. The browser gets the module without them.
- **Graphs on React Router and TanStack Start.** There the browser renders a page again, and measures a graph's labels
  with its own fonts, a fraction of a pixel off. In the dev server, React no longer reports that for each page with a
  graph: `A tree hydrated but some attributes of the server rendered HTML didn't match the client properties`.
- **The letters of a page made for `props`.** From Fumadocs 16.19 on, `getPage(slugs, { props })` makes the page's data
  again. Its table of contents had lost the letters that `fortranPlugin` gives each entry. A table that comes to
  `fortranToc` a second time no longer gets a second letter either.
- **A page whose include, embed or reference was missing.** Next.js keeps compiled pages between builds, and `next dev`
  while it runs. A page compiled before the file was there kept its text without the include, its name without a link or
  its error, until the page itself changed. It is compiled again once the file is there, as are the links of
  `codeLinks`.
- **Output into a closed pipe.** `generate | head -1` or `generate | grep -q …` ended at times with Node.js's
  `write EPIPE` and exit 1, although the pages were written. The command goes on to its end, and `generate --watch`
  stops when its reader has gone.
- **`check --render` with pnpm or Yarn.** It finds `@mdx-js/mdx` and `remark-gfm` also through `fumadocs-mdx` and
  `fumadocs-core`, which depend on them. It exited with 2 where the site's own `package.json` does not name them: with
  Yarn's Plug'n'Play, and with pnpm when run without pnpm's launcher.
- **A page listed twice in the sidebar.** `fortranPlugin` puts a run of more than 60 generated pages into range folders.
  A page of such a run was listed there and in the folder that claims it too, whose `meta.json` gives it as `pagesIndex`
  or among its `pages`. It is in that folder alone, as Fumadocs has it. Runs are cut in the finished sidebar, so those
  of two folders that a `meta.json` puts side by side, as `...a` and `...b`, are one run.
- **`codeLinks` in a linked package.** Fumadocs MDX 16's loader for Node.js, its Rolldown plugin and Next.js on Bun
  bundle the options of a site, together with a package that is linked into it. Code blocks then lost their links to
  library routines without a word. They have them there too, and a registry that cannot be loaded gives a warning.
- **Two copies of `fumadocs-core`.** The package can have another copy than the site, as where it is linked into the
  site. `withFortran` then finds Fumadocs' plugins by their names. With `api`, or a function for `remarkPlugins`, the
  search levels had no effect, and with `math` the site's own rehype plugins ran before `rehypeCode`.
- **A function for `remarkPlugins` type-checks.** In a strict project, TypeScript refused
  `withFortran({ remarkPlugins: (defaults) => [myPlugin, ...defaults] })`, and `next build` stopped with it. `defaults`
  is now typed, alone and beside `api`, `math` and the other options, and so it is for `rehypePlugins`.
- **Other options of `applyMdxPreset` type-check.** In a strict project, `withFortran` refused `preset: 'minimal'`,
  `format: 'mdx'` and `remarkImageOptions: false`. It also refused functions whose parameters have no types, such as a
  plugin written in the list, `remarkPlugins: [() => (tree) => { … }]`, a `filterElement` or a transformer's hook.
  `applyMdxPreset` takes them all, and so does `withFortran`.
- **A schema that refuses other keys.** A strict schema, such as `pageSchema.strict()`, refused the field `fortran`, and
  the build stopped at every generated page. `fortranPageSchema` asks such a schema for the rest of the front matter.
- **Conditions in a list of plugins.** With `api`, or with `math` for `rehypePlugins`, an entry that is false, as in
  `remarkPlugins: [draft && myPlugin]`, stopped the site's build. `withFortran` leaves it out, as `applyMdxPreset` does.
- **`math` beside a function for `rehypePlugins`.** The function gets Fumadocs' own list, and KaTeX goes before
  `rehypeCode` in what it makes. It got a list that began with KaTeX, so one that takes `rehypeCode` off the start, as
  shadcn/ui's does, removed KaTeX instead. One that took `rehypeCode` out as the second plugin, with
  `plugins.splice(1, 1)`, takes out `rehypeToc` instead: use `plugins.shift()`.
- **`init` on a site that has MDX options.** Where the docs collection sets `mdxOptions: applyMdxPreset({ … })`, or
  `defineConfig` sets `mdxOptions: { … }`, as fumadocs-feynman's `init` writes them, `init` prints those lines with
  their options given to `withFortran`. It printed a second `mdxOptions`, which would have replaced the first. For
  options in another form it prints a note alone. It says where the docs still lack fumadocs-feynman's plugin.
- **`init` on a site with other collections.** The edits it prints and the `output` it writes are those of the docs,
  also where a blog's collection and loader come first. The docs collection is the one that the site's `loader` reads,
  or else the one named `docs` for `content/docs`. It can be in `lib/source.ts` beside a `source.config.ts` that has a
  blog's, or only sets options for all collections, or in a module that `lib/source.ts` imports it from, such as
  `lib/collections.ts`. Where `init` finds none, the heading of those edits and a warning say so. A `schema` with other
  options on its line is wrapped alone, and one that goes on over more lines gets a note. A new one comes with the
  import of `pageSchema`.
- **`init` on a site whose `loader` gets its source first.** `init` reads the site's route in `loader(source, { … })`,
  as recent Fumadocs templates write it. There it took the route for `/docs`, whatever `baseUrl` said. A `baseUrl` that
  the file imports has the value that its own module gives it. It had that of any file beside it with a constant of the
  same name.
- **`init` on a site that computes its options.** `init` took the first part of a route or a folder for the whole, as in
  `baseUrl: '/docs' + version`. Where `loader` gets its options from a function or from several objects, it could print
  those of another loader. It reads those of the file's constants and functions, and of several objects the last that
  sets an option counts, as in JavaScript. Where the files do not tell the route or the folder, as with a function that
  returns one of two objects, a warning says so. Where they do not tell the `loader`'s plugins, or the docs collection's
  schema or MDX options, a note stands in place of the lines.
- **`init` on a site that Sätteri compiles.** `init` warns that `withFortran` does nothing for a docs collection with
  `compiler: 'satteri'`. It printed its edits without a word of that, and the build stopped at the first page with
  maths.
- **`init` on a site that gets maths and graphs later.** Run again after
  [Add maths and graphs](https://nevensky.github.io/fumadocs-fortran/docs/guides/site-setup/#packages) installed their
  packages, `init` wrote a config with both. It said that `lib/source.ts` had its edits, although `withFortran()` there
  lacked `math` and `graphs`, so the site's build stopped. It prints that line with the options that the call lacks, and
  their imports. An option that the call sets, or that the site's own plugins stand for, is left alone. Where the file
  does not tell the call's options, a note says so.
- **`init` on a React Router, TanStack Start or Waku site.** `init` finds the loader, the components, the stylesheet and
  the root module, which imports KaTeX's stylesheet, where Fumadocs' templates for these have them. It warned that a
  React Router site has no `lib/source.ts`, and named `app/global.css` and `app/layout.tsx` for all three. It finds the
  root layout of a Next.js site with languages, `app/[lang]/layout.tsx`, as well: it named `app/layout.tsx` there, and a
  file with the one line that it gave stops the build.
- **Empty pages on TanStack Start.** Its prerendering takes each link to an entry for a page of its own, and writes the
  file of the entry's page again. A large page ended up empty or cut, in most builds and without a message. `init`
  prints the filter that `vite.config.ts` needs, and
  [Troubleshooting](https://nevensky.github.io/fumadocs-fortran/docs/guides/troubleshooting/#empty-page) shows it.
- **A `remarkFortran` in a function for `remarkPlugins`.** `withFortran` moves it to the front and gives it the `api`,
  as it does one in a list. A plugin that the function put before it missed the code blocks that `{!file!}` and
  `<auto-fortran>` bring in, and the build stopped at a language that only that plugin draws. A plugin that writes
  `[[links]]` or `<auto-fortran>` elements has to run before `remarkFortran`: put it in front of what `withFortran`
  makes, as [`remarkFortran`](https://nevensky.github.io/fumadocs-fortran/docs/reference/javascript/#remarkfortran)
  shows.
- **Code that lost its colours in some builds.** Shiki stops highlighting a line after 500 ms, which a busy machine
  reaches: the rest of the line lost its colours, in one theme or in both, on other lines in each build. `withFortran`
  and `fortranRehypeCode` turn that limit off, unless the site's `rehypeCodeOptions` set `tokenizeTimeLimit`. On
  Node.js 23 to 25, Fortran in upper case lost its colours late in a long build too. V8 no longer matches both cases
  there where an expression asks for them with `(?i:…)`, as Shiki's JavaScript engine does for a grammar's `(?i)`. The
  grammars name both cases instead.
- **fypp in a unit's name.** In a code block on Fumadocs 16, all lines of `module m_${k}$` had the colour of plain text,
  and so had those of a program or submodule. They have their own.
- **Code blocks with Windows' line ends.** A comment line that holds a notation alone, such as `! [!code ++]`, marked
  itself and stayed in the block as an empty comment. It goes, and the line after it has the mark, as with other line
  ends.
- **Wide formulas and long names on a phone.** A formula wider than the screen was cut off, on the generated pages and
  on a site's own. It scrolls in its place. A long name in a heading made the page scroll sideways, and it breaks. The
  rules are in `fumadocs-fortran/style.css`. A site's own rule for `.katex-display` wins over them, unless it is in a
  cascade layer, as Tailwind's classes are.
- **Formulas on a right-to-left page.** KaTeX sets the parts of a formula in the page's direction, so that `x = y + z`
  read `z + y = x`. The stylesheet has every formula read left to right.
- **Titled code blocks in doc comments.** A fenced block with words after its language, such as
  ```` ```fortran title="solve.f90" ````, is a code block with that title in Doxygen's and LAPACK's style too. Its
  fences and lines were text, and what stood between it and the next block was code. FORD's form with the words in
  braces, ```` ```{.fortran title="solve.f90"} ````, keeps its title, and words after braces that name no language no
  longer stop the site's build. `{python}` and `python{1,3}` name Python in every style. A command such as `\param` in
  the middle of a fenced line stays there.
- **Languages that only Shiki has.** A doc comment's code block in one of them becomes `text`, since a site on Fumadocs
  17 does not build with it: `closure-templates`, `fsl`, `jison`, `jssm`, `logo`, `nar`, `narrat`, `polar`, `rel`,
  `soy`, `tasl`, `wenyan` and `文言`. For a site on 16,
  [`output.languages`](https://nevensky.github.io/fumadocs-fortran/docs/reference/cli/#languages) keeps one of them,
  with its colours. A block in `fortran-fixed` becomes `f77`, with its own, where it became `text`.
- **Included files with capitals in their extension.** `<include>./solver.F90</include>` names its code block after the
  file. Fumadocs 16 has no language `F90`, and 17 no `FYPP`, so the site's build stopped. `withFortran` writes the
  language of each Fortran block in lower case, that of a ```` ```F90 ```` fence too.
- **Summaries without code.** A code block, `\verbatim` included, ends a `\brief`, whose summary, on the overview and in
  a page's description, held the block's lines. In FORD's style, the summary of a comment that opens with a block is its
  first text. It was the block, where that has `~~~` marks, or the half after a blank line in it. A module's page then
  lacked a `~~~` block, or showed all that follows as code. With `output.math: 'code'`, the word "latex" stood before a
  display formula in a summary. A `\details` begins a paragraph, also after the text of a `\pre` or a `\par`.
- **Summaries cut too early.** A summary goes on after `i.e.`, "Dr.", "Eq. 3", `.and.` or a `.TRUE.` within a sentence,
  and after a full stop in a link, in code or in emphasis, where it stopped. What stands before a comment's first text
  is passed over: a list or a rule, and in FORD's style a note, a table and a README's badges too. It was the summary,
  or ran into it, and a module's page repeated its summary below such a rule. A list, a table or a quote right below the
  text ends a summary, also after a `\brief`. A comment that is a list alone has its first item for summary, and one
  laid out as a man page what stands after `NAME`. A paragraph may begin with a tag such as `<b>`.
- **Headings in doc comments.** A heading is a bold paragraph of its own, where it ran into the text above and below it.
  An underline makes a heading of a line that stands alone, no longer of a whole paragraph above it. An HTML heading
  alone on its line, such as `<h2>Method</h2>`, is a heading in every style, where its tags showed as text. In FORD's,
  so is `##Method`, with no blank after its marks. A heading in a list item stays in the item. Lines indented as code
  right below a heading, a rule or a block of code are code.
- **HTML in doc comments.** In FORD's style, three or more `<li>` items or `<tr>` rows without end tags, each on its
  line, stopped `generate` and `check` with a TypeError. An indented table, or a list in a list, showed its tags as text
  or as code. Bold around an HTML list, or text beside a `<p>` in a `<div>`, made a page that did not compile. So did
  stars in two elements, as in `<tt>real*8</tt> and <tt>real*4</tt>`, and an element over two paragraphs of a quote. In
  Doxygen's, so did a table with a blank line or `\code` between its rows, or with `\code` in a cell, while `<td>\code`,
  `<li><pre>` and the tags of `x<sup>*</sup> and y<sup>*</sup>` showed as text. What stands between two rows goes into
  the cell before it, as in Doxygen. A `~` is text in FORD's style, as FORD has no strikethrough.
- **Lists in Doxygen's comments.** The code, `\verbatim` and HTML between numbered steps stay in their step, and the
  steps count on, where each read "1.". The items of `-#` are numbered, and ran together before. Nested items are
  nested, and an item may begin with a bold word. A `.` alone on its line ends a list, and `***` or `---` is a rule:
  both showed as text. `\pre`, `\post` and `\invariant` keep their label before a list or a code block, and `\tparam`
  and `\exception` keep the lists and the code in them.
- **Commands in Doxygen's comments.** Several `\retval` are a list, where they ran together. The lines below `\author`,
  `\copyright`, `\date`, `\since` and `\version` belong to the command, and went into the summary or the text. So do the
  names below a `\see`, which links a `\ref`, an `<a href>` and `[text](https://…)`, too. Such a Markdown link works in
  the text as well. A block of code and commands such as `\retval`, `\todo` and `\author` may start in the middle of a
  line. `\param [in] n` is read, as is a name on the line below. `\ref name "title"` shows the title, `\%` and `\#` are
  the character alone, and the marks of a group, `@{` and `@}`, show nothing.
- **Notes in FORD's comments.** The text after `@endnote` on its line follows the note, and a whole
  `@note … @endnote` on one line is a note. A note with no end marker ends at the next marker, too, and one in another
  is a callout in it. One that is indented in a list item stays in the item with what follows it, which was shown as
  code.
- **Links to FORD's pages.** In a doc comment, a link to `../page/specs/solver.html`, as FORD's output needs it, leads
  to the converted page, as `|page|/specs/solver.html` does. It led nowhere. A link whose address goes over a line's end
  is a link, as in FORD, and an HTML tag that does so is a tag. Both showed as text. The id that an author gives a
  heading, as in `## Solver {#solve}`, is its anchor on a converted page, where it showed in the title.
- **Code that did not show as code.** A fenced block may open on the line of its list item's marker, as in
  ```` - ```fortran ````. Its marks showed as text, and what followed could be read as code, also by `check --render`
  and by `<auto-fortran>`. Preprocessor lines at the margin no longer end the block of an item. In FORD's style, code
  two columns in below `1. First:`, and the text below that code, belong to the step. They ended the list, and the text
  ran into the next steps. A fence that nothing closes ends with its list item there, a code span may go over a line's
  end, and a `|` in one stays in its table cell. In Doxygen's, a span may have two backticks or more, a star in one ends
  no emphasis, and `` `a' `` is a quoted word. `<tt>a</tt><tt>b</tt>` is code twice there, where it was one span with
  backticks in it. A backtick that opens no code breaks no `[[link]]` or maths beside it. A `[[link]]` in indented code
  or in a `<pre>` block stays as written. What follows `</pre>` on its line is read as a line of its own, where an
  `@endnote` showed as text. After `~~~ Title ~~~`, which is text, all of a comment in FORD's style showed as code.

### Documentation

- **Guides for the templates of Fumadocs 16 and 17.** The edits of Get started, Add maths and graphs and Publish on
  GitHub Pages fit the files of `create-fumadocs-app` 16.3.37, whose sites have Fumadocs 17, as well as those of
  16.3.19. The site's address goes into the docs pages' metadata, not into the root layout's, which the later template
  has already. Large references names the releases of `fumadocs-ui` that need its hidden element.
- **Examples in the form that Fumadocs' templates have.** The JavaScript API page defines the docs collection with
  `fumadocs-mdx/macro`, the one way in `fumadocs-mdx` 16, and calls `loader` with the source first. It names the older
  forms, and where they still work.
- **Images in a static export.** Publish on GitHub Pages sets `images: { unoptimized: true }` in `next.config.mjs`, and
  Move from FORD or Doxygen asks for it. On the site that Get started makes, `next dev` answered 500 at a page with an
  image, such as the logo of a FORD project, and the built page lacked the image. A site that has followed the guides
  needs the line.
- **Files from above the site.** Troubleshooting has the message with which Next.js stops at a page that includes one,
  and the setting with which it reads the file.
- **A documentation site on Fumadocs 17.** Its code blocks and its generated pages have the colours that a site on 17
  gets. A weekly run builds the site on 16.18.4 too.

## 0.9.1 (2026-12-11)

Corrects the links that library cards have to Intel oneMKL and to GCC's libgomp manual; the rest of the package is as in
0.9.0. The links are part of the generated pages: after the update, run your reference script again and commit what it
writes. Where a reference links neither site, only its manifest changes, which records the version.

### Fixed

- **Links to oneMKL and libgomp.** Cards that link Intel oneMKL's pages (`lapack` or `scalapack` set to `mkl` in
  `hpc.links`, or code that uses MKL's modules) or GCC's libgomp manual (`openmp` or `openacc` set to `libgomp`) could
  lead to a page that does not exist. 363 routines of BLAS, LAPACK and ScaLAPACK now link the oneMKL page that describes
  them, such as `nrm2` for `scnrm2`, `la-gbrcond` for `dla_gbrcond` and `orcsd-uncsd` for `dorcsd`. The 228 that oneMKL
  has no page for, and the 79 OpenMP and OpenACC routines and environment variables that libgomp's manual lacks, link
  their default page instead.

### Documentation

- **Fumadocs MDX 16.** Get started makes its site with `create-fumadocs-app` 16.3.19, whose template has Fumadocs
  16.20.4, Fumadocs MDX 16.1.1 and Next.js 16.5.0. Its page template reads the table of contents and the content from
  `await page.data.load()`, as Fumadocs MDX 16 loads a page's content when it renders. The package needed no change:
  0.9.0 works with both. The guides' steps fit older sites too, and Large references says where a line differs.
- **Troubleshooting.** The stale types of a renamed search route stop the build with Next.js 16.4 and older only, and
  npm's warning about esbuild comes with Fumadocs MDX 15 only.

## 0.9.0 (2026-12-03)

The whole scope planned for 1.0: references the size of stdlib and all of LAPACK within a static site's budgets, a
command line with a configuration file and the commands that check, explain and set up a reference, FORD's projects
read as they are, links into the reference from a site's own pages and code blocks, the hpc page, and the model frozen
as IR 1.0 with its JSON Schema. 1.0.0 follows with no change to the code once the Fumadocs canary has been green for
four weeks and no nightly run has lost a file. The first release on npm since 0.0.0, which held the name.

### Upgrading from 0.1

0.1.0 was never published: it, and main before 0.9.0, installed from GitHub. 0.9.0 installs from npm. In your site's
folder, replace the GitHub spec in its `package.json`:

```bash
npm install fumadocs-fortran@latest
```

Then run your reference script again, and commit what it writes: the pages change with the cards, tables and anchors
below, and the manifest `.fumadocs-fortran.json` now records the version that wrote it. What else an upgrade meets:

- **Command line.** With no command, the help is printed and the exit code is 2, not 1. An option belongs to its
  command: `dump --title X` or `generate --summary`, which 0.1.0 ignored, now exit 2 with `--title is an option of
  generate and check, not of dump`. `--fixed-length` takes 0, 72 or 132, `--display` public, protected and private,
  and `-D` a name; `dump --summary` takes no `-o`. After its count line, `generate` prints a line when pages split and
  one for the search level. The count line counts the manifest among the files, and ends with the configuration's
  warnings, as in `; 2 diagnostics and 1 configuration warning`. A path that does not exist, or a folder with no
  Fortran, gives a `no-sources` warning, and `--strict` makes a warning exit 1. See
  [Command line](https://nevensky.github.io/fumadocs-fortran/docs/reference/cli/#exit-codes-and-messages).
- **fpm.toml and config files.** An `fpm.toml` in the root is read: with no paths, `generate` reads its library's
  `source-dir`, else `src`, rather than the whole folder, and takes the title, description, cpp macros and badges from
  it. A `fumadocs-fortran.config.mjs` is found from the working folder up to the repository's root. Give paths, or
  `sources.dirs`, to read other folders. See
  [Configuration](https://nevensky.github.io/fumadocs-fortran/docs/reference/configuration/#layers).
- **Split pages.** A page over 256 KiB of MDX becomes a folder: its index page keeps the page's URL and lists every
  entity, and the entities move to parts, at `…/<page>/<part>#<anchor>`. An old link to `…/<page>#<anchor>` lands on
  the entity's row of the index. `--split none`, or `output.split: false`, keeps every page whole. See
  [Split pages](https://nevensky.github.io/fumadocs-fortran/docs/reference/generated-files/#split-pages).
- **Cards and tables.** In each table, a kind or type has its hover card in its first row only; later rows link it.
  The interface bodies of a generic that differ only in types and shapes are written once, as one table whose rows
  list the types and shapes. See
  [Entries](https://nevensky.github.io/fumadocs-fortran/docs/reference/generated-files/#entries).
- **The hpc page.** Where the code uses OpenMP, OpenACC, CUDA Fortran, MPI, BLAS, LAPACK, ScaLAPACK or coarrays,
  `hpc.mdx` follows the overview. A module named `hpc` moves to `module-hpc`, as one named `index` moves to
  `module-index`. `output.hpcPage: false` leaves the page out. See
  [Page names](https://nevensky.github.io/fumadocs-fortran/docs/reference/generated-files/#page-names).
- **Same-named units.** Of the units of one kind that share a name, the first in the sources keeps its URL, and the
  others move from `-program`, `-program_2` (or `-module`, `-module_2`) to their folder's, as `driver-bench`; external
  procedures of one name on one page move from `#name-2` to `#name-<folder>`, and the parts of a split page of them
  from `-2-subroutine` to the folder's, as `helper/helper-b`. See
  [Page names](https://nevensky.github.io/fumadocs-fortran/docs/reference/generated-files/#page-names).
- **Search and sidebar.** `output.search` is `auto`: a reference whose full index would pass 8 MB is indexed with
  fewer records; `--search full` keeps every record. `fortranPlugin` groups a run of more than 60 generated pages
  into range folders; `fortranPlugin({ sidebar: { group: 0 } })` keeps the run whole. See
  [Large references](https://nevensky.github.io/fumadocs-fortran/docs/guides/large-references/#defaults).
- **Components.** The pages use three new components, `FortranIndex`, `FortranVariants` and `FortranVariant`. A
  site that spreads `fortranComponents` has them; one that lists the components by hand must add them, or the build
  stops with MDX's "Expected component `FortranIndex` to be defined".
- **Fumadocs.** fumadocs-core and fumadocs-ui 16.18.4, with fumadocs-mdx 15.5.3, are the oldest checked, and the search
  levels need them. The optional peer `fumadocs-core` is `>=16.18.4`, so npm refuses a site with an older one
  (`ERESOLVE`), and `init` warns below it.
- **The model.** `dump` writes `irVersion` `1.0`, not `1.0-draft`, with `generator` and the cpp `options`; a type
  parameter is a `TypeParam`. `readIR` and `generate --from-ir` read 0.1's models too. See
  [The model as JSON](https://nevensky.github.io/fumadocs-fortran/docs/agents/api/#ir-versions).
- **Documentation.** The pages were reorganised; the old addresses redirect to the new ones.

### Added and changed

- **Scale.** A page over `output.split` (256 KiB of MDX by default; `--split SIZE|none`) is split into an index page
  and packed parts, keeping every anchor; a part of one entity over the budget, and an index over it, are reported as
  `page-over-budget`. A kind card is written once per table, and a generic's bodies that differ only in types and
  shapes once per argument list. `--graphs units` leaves out the call graphs of procedures and generics. Search has
  three levels, `full`, `arguments` (documented arguments, a record each) and `entities`, set per page in the front
  matter and applied by `withFortran`; `auto` takes the richest whose index stays within 8 MB. A reference of stdlib's
  size stays over 8 MB at every level (21.41 MB at `entities`; all of LAPACK, 17.10 MB): `generate` takes `entities`
  and says so, `search: entities (24 MB of index projected; no level is within 8 MB)`. `fortranPlugin` lists a split
  page as a folder of its parts, and folds runs of more than 60 pages into range folders. `trim-export` deletes
  Next.js's payload files from a static export's reference pages, which keeps stdlib's export under GitHub Pages'
  1 GB. On stdlib, stdlib_stats_descriptive's page goes from 822,842 bytes of MDX to 187,857, and the whole reference's
  MDX shrinks by 5.62% with the split's index pages, 9.41% without the split. The weekly builds' trimmed exports are
  575,275,138 bytes for stdlib and 601,400,486 for all of LAPACK. Lighthouse's desktop performance score on stdlib's
  largest page is 98, against 7 before the split.
- **Command line.** Six commands, each with its own options and help (`fumadocs-fortran <command> --help`):
  - `generate` gains `--description`, `--default-open`, `--split`, `--search`, `--source-max-lines`, `--clean`,
    `--watch` (writes again on each change to the sources, includes, config, FORD file or fpm.toml), and `--from-ir
    FILE` (the pages from a model `dump` wrote, with no source read);
  - `dump --explain FILE:LINE` says which entity a doc comment documents, by which rule, or why it documents none;
  - `check` compares the generated files with what the sources give (exit 1 on drift), and `--render` compiles and
    renders each page with the site's MDX and React;
  - `doctor` reports how much of the code is documented, the doc comments attached to nothing with their reasons, the
    links, aliases and files not used, and the names defined in several files (`--json` for all of it);
  - `init` writes `fumadocs-fortran.config.mjs` for a project and its Fumadocs site from what it finds (fpm.toml, a
    FORD file with `--from-ford`, the sources, their cpp macros), and prints the edits the site needs; `--mode
    prebuild` has the site generate the pages before each build instead of committing them. When the settings give
    the repository's address and no `repo.rev`, `init` sets `repo.rev` to the default branch of git's remote origin,
    never the branch checked out; without one, the links use `main`, and a comment in the config says `rev` may need
    setting;
  - `trim-export OUT [--route PATH]… [--dry-run]`.

  `dump`, `generate`, `check` and `doctor` read `--config`, `--ford`, `--root`, `--cpp`, `--fypp` and `--strict` (exit
  1 on a warning).
- **Configuration.** `fumadocs-fortran.config.mjs` (`defineConfig`, `loadConfig`) with its layers: the command line,
  the config file, `[extra.fumadocs-fortran]` and `[extra.ford]` in fpm.toml or a FORD project file, fpm.toml's own
  facts, and the defaults. FORD 7.0.13's settings are read as FORD reads them, and those that do not apply are named
  as ignored, with the reason. json-fortran's reference builds from its unchanged `ford.md`.
- **Preprocessors.** `fypp.command` and `cpp.command` run fypp, or the build's own cpp, on the files that need them,
  in parallel; entities, doc comments and source blocks point at the original lines. `!$` lines are code in every file
  of a run when `cpp.macros` defines `_OPENMP` or `cpp.command` does: the last `-D_OPENMP` or `-U_OPENMP` of its
  arguments decides, and without either, the last of `-fopenmp`, `-qopenmp`, `-fiopenmp` or `-mp` and `-fno-openmp`,
  `-qno-openmp`, `-fno-iopenmp` or `-nomp`. A command whose output has no line markers gets a `preprocessor-markers`
  warning.
- **FORD's projects.** `[[links]]` in every form FORD reads, with its kinds and synonyms; `|alias|`; `page_dir`'s
  pages converted to MDX, with their media copied, and their headings given FORD's ids, a repeated one `_1`, `_2`, so
  that FORD's own links to them resolve; `external` and `extra_mods`, taking only http and https addresses; and
  `modules.json` written for other references with `output.siteUrl` and `output.public`. A link to an external
  project's name whose address is not http or https says `NAME in PROJECT has no http(s) address`.
- **Same-named units.** Where several files define a name, as LAPACK's `SRC/VARIANTS` or a program per folder do, the
  Calls line, the call graph, Uses, Used by and `[[links]]` take the copy nearest the file that names it, and a call
  to a name the caller cannot see is not linked. Each such name gets a `duplicate-name` info
  note, which no run fails on, `--strict` included, and doctor's "Names defined in several files" section. A separate
  module procedure of a module takes that module's interface body, in its arguments, doc and access. Units of one kind
  that share a name are labelled `name · folder` (with the file when two share a folder, the file's name at the
  project's root, then a counter) in their titles, the sidebar, search, the overview's cards and graph, the hpc page,
  Uses, Used by, Calls, Submodule of and the graphs; the first in the sources keeps its URL and the others take their
  folder's (`driver-bench`), as do the anchors of external procedures of one name on one page.
- **The site's own pages.** `fumadocs-fortran/remark`'s `remarkFortran` (also `withFortran({ api })`) reads the
  manifest's inventory of each reference, and gives a site's pages `[[links]]`, aliases, `{!file!}` includes and
  `<auto-fortran>` embeds of an entry. `withFortran({ codeLinks: true })`, with `transformerFortranLinks()` from
  `fumadocs-fortran/shiki`, links the project's names and the registry's routines in a site's Fortran code blocks.
- **HPC.** The hpc page lists, per directive family, the constructs and who uses them, the MPI, BLAS, LAPACK and
  ScaLAPACK routines called (LAPACK's with their precision families) and their callers, the HPC modules used and the
  coarray users. Unit pages say which units use them. A library card carries the registry's hints (workspace query,
  leading dimension, INFO, descriptors, collective, nonblocking) as a note, in our own words; `include 'mpif.h'` is
  marked deprecated; `hpc.wrappers` gives a project's wrapper procedures their library's badge. A page of LAPACK
  routines opens with a strip of the routine's precisions (`FortranVariants`).
- **Pages.** Source links percent-encode each folder and the file's name, and `repo.rev` and `repo.root`, so a path
  or branch with a space or a `#` links correctly on GitHub; a `%XX` already in `repo.rev` or `repo.root` is kept.
  Maths on a table row keeps its bars inside the cell, as `\vert` and `\Vert`. An unnamed block data unit is titled
  block data. A page or folder renamed in case only takes its new name, on a disk that ignores case too.
- **The model.** IR 1.0, frozen: `schema/ir-1.json` (JSON Schema 2020-12, exported as
  `fumadocs-fortran/schema/ir-1.json` and served at its `$id`), `readIR`, and `generate({ ir })`. A 1.x only adds
  optional fields; a reader takes any 1.x and refuses another major version. `test/fixtures/ir/modern-1.0.json` is
  the model of `examples/modern` as 0.9.0 writes it, which every later version must read and render.
- **JavaScript API.** `buildOutputs`, `readIR`, `defineConfig` and `loadConfig` from the main entry; the
  `fumadocs-fortran/remark` entry; the components `FortranIndex`, `FortranVariants` and `FortranVariant`;
  `withFortran`'s `search`, `api` and `codeLinks`; `fortranPlugin`'s `sidebar: { group }`. `ExternalProject` has an
  optional `refused` list.
- **Checks.** A nightly workflow generates and checks with `check --render` nine whole codebases (LAPACK, ScaLAPACK,
  json-fortran, Quantum ESPRESSO's PW, Wannier90, stdlib from fpm and from its fypp sources, fpm, miniWeather),
  validates each model against the schema and compares its counts with a committed baseline; 40 labelled doc blocks
  from five codes say which entity each documents, and all 40 attach as labelled. A weekly job builds all of LAPACK
  and stdlib as static sites within their budgets; a weekly canary builds the site against Fumadocs' oldest supported
  and latest releases; a weekly job checks the external links of the showcases and the registry.
- **Documentation.** Rewritten: Get started now leads with `init`, and there are guides for embedding entries,
  preprocessing, large references and publishing. Large references' Develop with less memory runs
  `next dev --disable-source-maps` for pages of many source blocks, and says that Turbopack's loader workers, one per
  CPU, need memory beyond the server's heap. The references cover every command, key, component and generated file.
  For AI agents is a brief, with Complete rules; old addresses redirect. The Showcase adds LAPACK's gesv, syev and heev
  and gemm groups and json-fortran from its FORD file. On the site, a page of a trimmed route has no breadcrumb, and
  its footer's Previous and Next links do not prefetch.

## 0.1.0 (2026-11-30)

The first release: a Fortran parser in plain JavaScript; a doc-comment engine for FORD, Doxygen and LAPACK comments; the
MDX pages that `fumadocs-fortran generate` writes, with the React components and the stylesheet they use; the HPC
registry behind their library cards and graph colours; Shiki grammars for Fortran code blocks; and the MDX options,
loader plugin and Mermaid component with which a Fumadocs site takes them in.

The 0.0.0 that npm lists, published on 23 November 2026 to hold the package's name, has no section here.

- **Parser.** A statement-level Fortran parser in plain JavaScript, with no dependencies:
  - free and fixed form, decided from the extension or, for `.F` and `.fpp`, from the text; continuation lines,
    `;`, DEC tab format, Hollerith constants, keywords run together in fixed form (`implicitnone`, `endsubroutine`);
  - a C preprocessor for Fortran: conditionals evaluated with the configured macros, every entity keeping its
    condition stack, object-like and function-like macros (with `#`, `##` and the traditional `/**/` paste),
    `#include`, line markers, and an option to keep every branch;
  - Fortran `include` lines, resolved from the including file's folder and then the include directories;
  - OpenMP, OpenACC, CUDA Fortran and vendor directives, with continuation lines; `!$` lines count as code only when
    `_OPENMP` is defined or every branch is kept;
  - modules, submodules, programs, block data, external, module, internal and separate module procedures, interface
    blocks of every kind, derived types with components, type parameters, bindings, generics and finalisers, enums,
    module variables and parameters, `use` with `only` and renames, access, common blocks and namelists; a module
    whose name starts with `procedure` (`module procedures_m`) is a module, not a `module procedure` statement;
  - for every dummy argument: type, kind, length, intent, `optional`, `value`, dimensions, codimensions and the cpp
    condition it sits under; implicit typing where nothing is declared; a length written after the name, which is
    the entity's own, in its type as Fortran would write it (`character*(*)` for `character :: a*(*)`, and
    `character(len=20)` for `character(len=10) :: d*20`, a kind kept); the comma that may end a length after a star
    when no `::` follows (`CHARACTER*8, A`, `CHARACTER*(*), B`); and a `::` inside a string or brackets, as in
    `bind(c, name='a::b')`, which does not end the attributes;
  - calls, those through a procedure pointer the caller declares marked `local`, references to other procedures,
    each spelt as the source first writes it, and coarray use in executable code;
  - doc comments attached in FORD and Doxygen style (`!!`, `!>`, `!<`, `!*` and `!|`, and in fixed form `C>` and
    `C<` with a `C`, `c` or `*` in column 1), kept raw for the doc-comment engine;
  - fypp sources are not read: a folder is searched for the Fortran extensions only, which `.fypp` is not, and a
    `.fypp` file given by name, or a file in fypp syntax, is skipped with a warning to run fypp first and give
    fumadocs-fortran the Fortran it writes.
- **Intermediate model.** Entities under stable IDs such as `module:solver_kernels/type:dense_matrix`, files, and
  coded diagnostics with file and line.
- **Command line.** `fumadocs-fortran dump` prints the model as JSON, or writes it into the file `-o` names, or prints
  counts per file with `--summary`; `fumadocs-fortran generate` writes the API reference into the content folder `-o`
  names. Both take `-D`, `-I`, `--all-branches`, `--form`, `--fixed-length` and `--exclude`; generate also takes
  `--base-url`, `--title`, `--display`, `--repo`, `--rev`, `--math`, `--source`, `--graphs`, `--library-cards` and
  `--links`; `--help` lists them all, and `--version` prints the version. `--repo` links each entity to its lines in
  GitHub's form (`URL/blob/REV/FILE#L10-L20`). A mistake on the command line ends with a message and exit code 2, such
  as `unknown command NAME; the commands are dump and generate` for an unknown command; diagnostics are warnings, which
  leave the exit code 0. The counts take the singular for one: `1 file`, `1 source`, `1 line`, `1 entity`,
  `1 diagnostic`.
- **Doc comments.** The engine reads each entity's comments in the style they were written in: FORD (Markdown, metadata
  lines, `@note`…`@endnote`, `[[links]]`, `\( \)` maths and `{!file!}` includes, which `generate` reads only from under
  the folder it runs in), Doxygen (`\brief`, `\param[in]`, `\return`, `\note`, `\see`, `\verbatim`, `\f$` maths) or
  LAPACK (argument docs in `\verbatim` blocks, intents from `\param[in]` for F77 code that declares none). Doxygen and
  LAPACK text is escaped as plain text, so `B(LDB,*)` never turns into emphasis, while an underscore inside a name stays
  as written: Markdown never takes one for emphasis, and search then finds `norm2_parallel` as one word, in a heading as
  in the text.
- **Maths.** LaTeX in doc comments renders with KaTeX, in every notation Fortran codes use: `$…$`, `$$…$$`, `\( \)`,
  `\[ \]`, `\begin{equation}` and the other environments, bare `\begin{array}`-style environments, Doxygen's
  `\f$ \f[ \f{env}{`, and reStructuredText's `:math:` and `.. math::`. Dollars that are not maths (money, shell
  variables, `!$omp`, `$Id$`) stay text. TeX that MathJax accepts and KaTeX does not is rewritten (`eqnarray`,
  `multline`, `_` in `\text{…}`), and `katexMacros` (from `fumadocs-fortran/math`) defines the physics-package and
  other commands KaTeX lacks. `generate --math code` shows maths as code, for a site without remark-math.
- **Pages.** `fumadocs-fortran generate` writes one MDX page per module, submodule, program and block data unit, groups
  external procedures by `\ingroup`, or else by file, and writes an overview page, with a card for each page and a graph
  of the modules, submodules and programs and the HPC libraries they use (none for more than 80 of them), and
  `meta.json` for the sidebar. Each type, interface, procedure, variable and enumeration gets a `###` heading with a
  stable ID, its signature, badges (OpenMP regions, OpenACC, offload, CUDA Fortran, MPI, coarrays, cpp conditions), its
  documentation, its arguments and, with `--repo`, a link to its lines. A manifest makes regeneration delete only stale
  generated files. Units that share a name get the name, then the name and kind, then a number after an underscore
  (`miniweather`, `miniweather-program`, `miniweather-program_2`, …), and a slug that holds its kind takes the number
  alone (`module-index_2`, `blockdata_2`). No page's URL ends in `-` and a number, the form Fumadocs' search gives the
  IDs of a page's records, so that no page shares its ID with another page's record, which would stop a site's search
  index from building. A group of external procedures named so, as a file `fft-2.f90` makes one, takes its kind
  (`fft-2-procedures`).
- **Tables, cards and source.** Arguments, results, components, type parameters, type-bound procedures and
  enumerators are tables in the manner of Fumadocs' `TypeTable`, with only the columns some row fills (name, type,
  shape, intent, attributes); a row opens to its documentation, its declaration as Fortran, its intent and each
  attribute beside its meaning, its shape in words, a character type's length (assumed, deferred, or as written) and
  the cpp condition it exists under, and prints open. Shapes keep their brackets (`(:,:)`), and a type parameter's
  row reads as its declaration: the type `integer, kind` and one attribute, `default dp`, for
  `integer, kind :: k = dp`. An initial value in the old style of F77 and GNU Fortran is written as the source has
  it, without `::` (`character*8 plain /'hi'/`), or left out where an attribute needs `::`, so that every
  declaration is Fortran. Kind names and derived types link to their definitions with a hover card
  (`FortranRef`): a project's own from its pages, and those of `iso_fortran_env` and `iso_c_binding` with their
  meaning and the `use` statement that renames them (`dp ⇒ real64`). A card sits inside its name, a link or, with
  nowhere to link, a button; it shows on hover and keyboard focus, describes the name to screen readers, and is
  placed against the screen where the browser has CSS anchor positioning. Each procedure's, type's, interface's,
  variable's and enum's source, when it spans 400 lines or fewer, is a block that opens, numbered from its first line
  and read from the files parsed wherever they lie (`--source link` only links). The Fortran in tables and cards reads
  left to right on right-to-left pages. Each page but the overview has `fortran` front matter, with its kind and its
  headings' kinds, from which `fortranPlugin()` (below) gives Fumadocs' sidebar and tables of contents their letters.
- **Meanings.** Every badge, intent, attribute and condition pill, shape, `*` or `:` of a character length, and
  `kind` or `len` of a type parameter's type (`integer, kind`) says what it means in a card on hover, in the look of
  the hover cards: `allocatable`, `pass(self)`, `default dp`, `when USE_MPI`, `(:,:)` ("rank 2, assumed shape"),
  `character(*)` ("Assumed length (len=*): taken from the actual argument"), a badge's kind. The components name the
  term in a `data-term` attribute, and `style.css` holds one meaning per term, so a page of thousands of pills holds
  no meaning twice (a shape's words, the components' own English, aside), and a site adds or rewords one with a CSS
  rule outside any `@layer`. Pills take no keyboard stop and have no native tooltip: a row with an intent, an
  attribute or a type parameter's `kind` or `len` opens, and lists the meanings of its intent, type parameter,
  attributes, shape and length, for the keyboard and screen readers, and on a touch screen a pill in a row that
  opens shows none; a badge's meaning is for the pointer alone. A `FortranBadge`'s `title` is a note in its card,
  under the meaning, which screen readers read with the badge, rather than a native tooltip; the generator leaves
  out a title that would only repeat the label.
- **Graphs.** Units, types and procedures get dependency, inheritance and call graphs as Mermaid blocks
  (`--graphs none` leaves them out; `buildGraphs` exports them), with calls and function references resolved through
  `use`, renames, host association, generics, type-bound procedures and submodules. Routines from outside the project
  are coloured by library, from the registry (below) or a site's `graphs.classify`, and by name for MPI, OpenMP,
  OpenACC, CUDA, the coarray collectives and BLAS. `style.css` gives graphs drawn by Pele, which
  `fumadocs-fortran/mermaid` (below) uses, the theme's colours, their lines and labels included.
- **HPC registry.** `registry/` holds the build-time data of the HPC layer: 4,602 entries, and 533 more of vendor
  data, in 1.21 MB (0.23 MB gzipped). It covers BLAS and LAPACK 3.12.1 (2,265 routines in 584 precision families,
  taken from `\ingroup`, the 155 of BLAS marked as BLAS), ScaLAPACK 2.2.2 with its tools, PBLAS, REDIST and BLACS
  (1,028, with the 18 routines it writes in C for Fortran to call, such as `?lamov`, `pcrot`, `reshape` and
  `PB_topget`), the MPI 5.0 procedures callable from Fortran with their callbacks (463, with MPI 4.1 as an alias)
  and the 12 derived types of `mpi_f08` (`MPI_Comm`, `MPI_Status`, …), OpenMP 6.1, 6.0 and 5.2 (469 directives,
  clauses, routines, environment variables, kinds and constants), OpenACC 3.4 (147), the Fortran intrinsics (218),
  and oneMKL's lapack95 and blas95 names, OpenBLAS and cuBLAS. Entries carry their arguments (name, intent and type;
  an argument that ScaLAPACK's prose heads as input but says is overwritten on exit, such as X and Y of `pcrot`, is
  input and output), summaries (of OpenMP's and OpenACC's items, the most used only), hint tags (LWORK = -1
  workspace queries, leading dimensions, INFO, array descriptors, MPI collectives and nonblocking calls) and what the
  link providers need: Netlib (on `netlib.org`, which answers without a redirect), oneMKL, Open MPI, MPICH, the MPI
  standard, the OpenMP and OpenACC specifications, fortran-lang.org and gfortran. A summary keeps its source's whole
  first sentence up to the 200 characters a card shows, cut at a word beyond that, with Open MPI's reStructuredText
  markup taken off and the slips of the sources corrected, as `registry/SOURCES.md` lists them. The pages look up,
  whatever its case, a procedure of BLAS, LAPACK, ScaLAPACK, MPI, OpenMP or OpenACC, an intrinsic procedure, a
  derived type of `mpi_f08`, or a kind or named constant of `omp_lib`; the vendors' own names, directives, clauses
  and environment variables are not looked up. Where a name has two meanings, a `CALL` names the subroutine:
  ScaLAPACK's `reshape`, not the intrinsic function `RESHAPE`. The registry's reader, `registry/read.mjs`, is
  internal: the package's exports do not include it. `scripts/registry/*.mjs` build the registry in Docker from
  pinned upstream sources (`npm run registry`): every download is checked against its SHA-256, and a `--frozen` build
  from an empty cache reproduces the files byte for byte. `registry/SOURCES.md` lists the sources with their
  versions, licences and URLs, and `registry/NOTICE` their licence texts. Only names, page numbers and fragment IDs
  come from the specifications and the GCC manuals, and from the OpenACC specification whether each routine is a
  subroutine or a function, which its Fortran form says; the OpenMP (kinds included), OpenACC, BLACS, MPI-callback,
  MPI-type and vendor one-liners are our own, as are those of the ScaLAPACK C routines whose comments have none
  (`?lamov`, `reshape`, `sl_gridreshape`). `npm run test:registry` checks the counts, the size, known entries, links,
  sources and notices on every Node version CI runs.
- **The registry in the pages.** The generated pages take hover cards and graph colours from the registry, and a
  project's own names always win over a library's (a procedure, generic interface or variable of the name, shown or
  not, a dummy argument in scope, or a procedure pointer the caller declares):
  - in "Calls:" lines, a library subroutine is a `FortranRef` with its kind (where the registry has one), name and
    library (`subroutine dgesv (LAPACK)`, `subroutine acc_init (OpenACC)`), a summary where the registry has one
    (for every subroutine of BLAS, LAPACK, MPI and the intrinsics, all of ScaLAPACK's but two, and the most used of
    OpenMP and OpenACC) and a link: Netlib for BLAS, LAPACK and ScaLAPACK (Intel oneMKL's pages when the code uses
    MKL's modules), Open MPI 5.0's manual (its development manual for the procedures 5.0 lacks), the OpenMP 5.2
    specification (a later one for the routines 5.2 lacks), the OpenACC 3.4 specification, and fortran-lang.org for
    intrinsic subroutines (gfortran's manual for `random_init` and `split`); a routine with no page, such as
    `tokenize`, has a card without a link. A routine renamed by a use statement is looked up by its own name, and a
    `CALL` of a name the registry has as a function, an OpenACC one included, names some other subroutine, with no
    card, unless the registry also has a subroutine of the name: `call reshape` is ScaLAPACK's, with its card and
    ScaLAPACK's colour in the graphs, while a function reference of `reshape` is the intrinsic;
  - a site chooses other pages with `hpc.links` (`--links lapack=mkl,mpi=mpich`), by library: `lapack` and
    `scalapack` take `netlib` or `mkl`, `mpi` `openmpi`, `mpich` or `standard`, `openmp` `5.2`, `6.0`, `6.1` or
    `libgomp`, `openacc` `spec` or `libgomp`, and `intrinsics` `fortran-lang` or `gfortran`. A name the provider has
    no page for links as by default, and an unknown library or provider is an error. `hpc.cards: false`
    (`--library-cards none`) leaves library names as code, with no card, and the graphs keep their colours;
  - in the tables, the derived types of `mpi_f08` (`type(MPI_Comm)`) and the kinds of `omp_lib`
    (`integer(omp_lock_kind)`) have cards when the declaration's scope uses the module (`use, intrinsic :: omp_lib`
    too), with a link to the MPI standard or the OpenMP specification and the use statement they come from;
    `use mpi` gives none;
  - the call graphs colour LAPACK and ScaLAPACK routines by default (PBLAS, BLACS, the tools and REDIST with
    ScaLAPACK), BLAS first, and draw the function references the registry knows, such as `dlamch`, spelt as the
    source first writes them, as calls are (`DLAMCH` beside `DGEMM` in fixed-form code); a site's `graphs.classify`
    takes the registry's place, and its second argument, `{ subroutine }`, says whether a `CALL` or an interface body
    names the routine as a subroutine. A `CALL` of a name that only an intrinsic function has is drawn as a routine
    from outside the project, and a call through a procedure pointer the caller declares is not drawn. Over a graph's
    40-node cap, the routines from outside the project go first, however many callers they have, the farthest first,
    and then the farthest of the rest.

  The registry is read the first time a page needs it; without it, the names are code with no card, and LAPACK and
  ScaLAPACK grey. CI's package check installs the packed package, looks up a name in each of the six registry files
  the pages read and generates pages, which must have a library card and a ScaLAPACK node, so that a pack without
  one of those files fails.

- **MDX safety.** Doc comments written for FORD or Doxygen cannot break a Fumadocs build or its hydration: HTML tags
  pair or become text, block elements stand as blocks, unknown code-block languages become `text`, `import`/`export`
  at a line start, braces in links, quotes in attributes and Object.prototype names (`constructor`) are handled,
  footnotes stay with their doc, headings have unique anchors, and images a site cannot import show their alt text.
  Doxygen's character references, HTML tags, Markdown, `\pre`, `\post`, `\li`, `\section` and `\cite` render, and
  commands that only steer Doxygen's output are dropped.
- **Shiki grammars.** `fumadocs-fortran/shiki` highlights Fortran code blocks in free and fixed form. Where Shiki's
  own grammars read directives as comments, these highlight OpenMP 6.1 (and the spellings of 5.2 and earlier),
  OpenACC 3.4, CUDA Fortran and compiler directives, and `!$` lines, with their names, clauses and modifiers. They
  also cover fypp, Fortran 2018 and 2023 constructs, doc comments and the column limit of fixed form (72, 132 or
  none), and give nothing an error colour. They carry the ids of Shiki's Fortran grammars (`f90`, `f77`,
  `fortran-free-form` and the rest) as aliases, so every Fortran fence uses them in whichever order the grammars
  load. `fortranRehypeCode()` adds them to Fumadocs' `rehypeCode` with two transformers: one marks directive lines,
  which `style.css` tints in the colours of the badges, and one makes Fumadocs' `[!code …]` notations work in `!`
  comments. `scripts/build-grammars.mjs` builds them from the Fortran grammars of vscode-fortran-support (MIT), as
  tm-grammars 1.32.22 publishes them, checking every upstream rule it patches. `npm run test:shiki` checks scope
  snapshots on both of Shiki's regex engines, load orders in Shiki and through `fumadocs-core` 16.19, the transformers,
  and the cost of the directives and fypp, at most 25% more tokenising time (6% on Shiki's JavaScript engine and 18% on
  Oniguruma on 22 November 2026). The documentation site uses them, and its Highlighting page describes them.
- **JavaScript API.** Each JavaScript entry point has its type declarations. The main entry, for Node.js, exports what
  `types/index.d.ts` declares, `generate`, `extract`, `parseSource` and `buildPages` among them; the stages of the
  pipeline (`preprocess`, `macroTable`, `CondTable`, `readEvents` and `parseEvents`) and the maths helpers of the
  generator are internal. `fumadocs-fortran/react` exports the components, as `fortranComponents` for a site's MDX
  components, with `createFortranComponents` and `fortranToc`; `fumadocs-fortran/style.css` is their stylesheet, plain
  CSS on Fumadocs' colour variables, which needs no Tailwind `@source` line and whose own colours are `--fdf-*` custom
  properties a site can set; and `fumadocs-fortran/math` exports `katexMacros` and `normaliseTex`. The types declare
  `renderDoc`'s options (`RenderDocOptions`: `ns`, `include` and `aliases` among them), `escapeText`'s `links`,
  `safeMarkdown`'s `math` and the `defaultOpen` of the sidebar's `meta.json`, and describe each doc-comment mark as the
  character after a comment's `!`: `docmark: '!'` reads `!!` comments.
- **Fumadocs integration.** A site takes the package as it takes Fumadocs' own integrations, with a few lines in the
  files it has. `fumadocs-fortran/mdx`'s `withFortran()` gives a docs collection's MDX options the Fortran grammars in
  Fumadocs' code blocks and the components' text, rather than their tags, in the search records, and on request maths,
  with the site's remark-math and rehype-katex (KaTeX before the code blocks, with `katexMacros`), and graphs
  (`remarkMdxMermaid`); `fortranPageSchema()` keeps the generated pages' `fortran` front matter on any Standard Schema,
  such as Fumadocs' `pageSchema`. `fumadocs-fortran/source`'s `fortranPlugin()`, a loader plugin, gives the generated
  pages' tables of contents the letters of their entries' kinds, and their sidebar entries the letters of their own,
  with no change to the page template. `fumadocs-fortran/mermaid`'s `Mermaid` component draws ` ```mermaid ` blocks with
  Pele where the page renders, with no script in the browser, in Fumadocs' colours, with a second layout for phones on
  request, and shows a diagram Pele cannot draw as its code; `createFortranComponents({ href })` passes the components'
  links to the site's pages through a function, such as one that adds the base path a site is served under. The package
  needs Node.js 18 or later; `fumadocs-core` 16 or later, `pele` 1.13 or later and React 18 or later are optional peer
  dependencies, which only the entry points that use them need.
- **Documentation.** [The documentation site](https://nevensky.github.io/fumadocs-fortran/) has Get started, which adds
  the reference to a Fumadocs site, and Start a new site, which makes one from Fumadocs' static template, both of which
  a workflow runs as a reader would before every deploy; guides to maths and graphs, generating the reference, moving
  from FORD or Doxygen, publishing on GitHub Pages, large references and troubleshooting; the references, How it works,
  and the Showcase, generated from `examples/modern`. Keeping the components' tags out of the search index, as
  `withFortran` does, made the site's index 24% smaller (18% gzipped) on 22 November 2026, and that of stdlib's pages
  73% smaller (64% gzipped). The guides also say when to turn off the sidebar's prefetch for large references. They name
  the static search route `search.json`, as the site's own route is (`app/api/search.json/route.ts`), so that a server
  that compresses by type, such as nginx or `serve`, sends the index compressed, as GitHub Pages does under either name:
  on 22 November 2026, with nginx and a phone on slow 4G, the site's first result came 3.7 s after the first key, and
  13.1 s with the index uncompressed. Large references gives the page template the table of contents' column from the
  first paint, with a hidden element of the table of contents' class, as the site's docs pages have it: without it, on
  22 November 2026, a long page of the site moved on a desktop screen when its table of contents arrived, a layout shift
  of up to 0.44. The site's build checks the pages against the code first: Command line against the command's help,
  messages, diagnostics and exit codes, JavaScript API against the entry points' exports and types, the examples of Doc
  comments against what `generate()` writes for them, and Components against the components' props and the stylesheet.
- **Parser gate.** `scripts/gate.mjs` checks the parser against oracles that share no code with it: a golden file of the
  attributes of 41 dummy arguments, the signatures documented in Reference-LAPACK (it needs 99% to match; on 30 November
  2026, 2,300 of 2,300 routines did), and a census of program units in gcc's preprocessor output for LAPACK, ScaLAPACK,
  json-fortran, Quantum ESPRESSO, stdlib, Wannier90 and miniWeather (none lost). It fails below 200,000 lines a second;
  on 22 November 2026 it parsed the 2.16 million lines of those codes at 1.09 million lines a second, with the sources
  in memory.
- **FORD as an oracle.** Run on demand on 19 November 2026, FORD 7.0.13 and the parser gave the same type, kind, length,
  intent, `optional`, `value` and dimensions for all 32,728 dummy arguments of LAPACK, json-fortran and Wannier90, apart
  from 24 values that FORD gets wrong, which `scripts/oracle/ford-allow.json` lists with their reasons.
- **Tests.** `npm test` gives each run a scratch folder of its own under `test/out`, removed when every check passes
  and kept, with its path printed, when one fails or the run stops with an error, so that runs side by side do not
  disturb each other.
- **Releases.** A version goes to npm from a tag: pushing a tag such as `v0.1.0` runs `.github/workflows/release.yml`,
  which tests the tagged commit and stages its version by trusted publishing, with no npm token, and npm publishes the
  version once a maintainer approves it with two-factor authentication. Contributing gives the routine.
