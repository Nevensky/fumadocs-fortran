# fumadocs-fortran documentation

The documentation site of [fumadocs-fortran](../README.md), built with [Fumadocs](https://fumadocs.dev) on Next.js.
It uses the package from this repository (`"fumadocs-fortran": "file:.."`), so the pages show the code beside them.
The contributor guide, [CONTRIBUTING.md](CONTRIBUTING.md), has the tests, the house style, the checks, which page
documents which code and the release routine.

## Develop

The machine needs Docker, not Node.js. From the repository's top folder, `scripts/docs.sh` runs the site in a
`node:24-bookworm` container, with `node_modules` in a Docker volume, and runs `npm install` when `package.json` or
the lock file has changed. The development server reloads as you edit, at http://localhost:3000/docs:

```bash
scripts/docs.sh dev
```

It runs the dev script of `package.json`, `next dev --disable-source-maps`, as `npm run dev` does: with source maps,
the server runs out of memory on the Showcase's large pages.

`scripts/docs.sh build` writes the static export into `docs/out`, and `scripts/docs.sh stop` ends a server it started.
With Node.js at a version that
[Get started](https://nevensky.github.io/fumadocs-fortran/docs/get-started/#before-you-begin) gives, `npm install`
and `npm run dev` work in this folder too. After a change to the `exports` of the package's `package.json`, restart
the development server: Node.js reads that file once a process.

## Generated files

Edit their sources, not these files:

| Path | Written by | In Git |
| --- | --- | --- |
| `content/docs/showcase/modern/`, `content/docs/showcase/sources.mdx` | `scripts/gen-showcase.mjs`, from `examples/modern` | yes; CI fails when they differ from what it writes |
| `content/docs/showcase/meta.json`, `snippets/showcase/list.mdx` | `scripts/gen-showcase.mjs`, from what it generated | yes ([Change the Showcase](CONTRIBUTING.md#change-the-showcase)) |
| `content/docs/showcase/lapack/`, `json-fortran/`, `stdlib/` and `stdlib-guide/` | `scripts/gen-showcase.mjs`, from the corpora of `scripts/fetch-corpus.sh` | no |
| `snippets/doc-comments/*.mdx`, `snippets/generated/` | `scripts/gen-examples.mjs`, from the code | yes; `--check` fails when they differ |
| `snippets/cli/help.txt` | `scripts/check-cli.mjs --write` | yes |
| `public/schema/` | `scripts/copy-schema.mjs`, before each build | no |
| `.source/`, `.next/`, `out/` | fumadocs-mdx and Next.js | no |

`npm run gen` runs both generators.

## The site's code

| File | What it holds |
| --- | --- |
| `lib/source.ts` | the docs collection with `withFortran` (maths, graphs, the showcases as `api`, code-block links) and remarkSteps, the loader with `fortranPlugin`, and Large references' settings |
| `lib/shared.ts` | `statusSentence`, the site's name and links, `siteHref` for the links next/link never sees, and `movedPages` |
| `components/mdx.tsx` | the MDX components: the package's, `Mermaid`, and fumadocs-ui's |
| `app/docs/[[...slug]]/page.tsx` | a docs page: its footer, the redirect of a page that moved, the table of contents' column |
| `app/llms.txt/`, `app/llms-full.txt/`, `app/llms.mdx/` | the llms files and each page's Markdown copy |
| `app/og/`, `app/sitemap.ts`, `app/api/search.json/` | the Open Graph images, the sitemap and the search index |
| `scripts/link-package.mjs` | the `postinstall`, which links the top folder's `node_modules` to this one's, so that the package's imports resolve |

## Build and deploy

`npm run build` first runs `npm run check` and `scripts/copy-schema.mjs` (prebuild), which copies
`schema/ir-1.json` to the path of its `$id`. With `DOCS_EXPORT=1`, the postbuild checks the export with
`scripts/check-links.mjs`, then runs `fumadocs-fortran trim-export` on the routes of `DOCS_TRIM_ROUTES`.

| Variable | What it does |
| --- | --- |
| `DOCS_EXPORT=1` | builds a static export into `out/`, with a trailing slash on each page |
| `NEXT_PUBLIC_BASE_PATH` | serves the site under a path, such as `/fumadocs-fortran` |
| `NEXT_PUBLIC_SITE_URL` | the origin of the absolute URLs, such as `https://nevensky.github.io` |
| `DOCS_CPUS` | the number of workers that build the pages, for a machine whose memory holds fewer than its cores |
| `DOCS_LARGE_REFERENCES=1` | Large references' settings: one Open Graph image and one graph layout for the generated pages, and no sidebar prefetch |
| `DOCS_TRIM_ROUTES` | the routes, comma-separated, whose pages lose their payload files after the build; links into them do not prefetch |

`.github/workflows/docs.yml` fetches the showcases' corpora and generates them, builds the export, and checks that it
holds at most 950,000,000 bytes, which fits GitHub Pages. It then deploys it. The repository needs one setting:
Settings, Pages, Build and deployment, Source: GitHub Actions.
