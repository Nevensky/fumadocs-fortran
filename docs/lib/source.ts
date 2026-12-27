import { llms, loader } from 'fumadocs-core/source';
import { lucideIconsPlugin } from 'fumadocs-core/source/lucide-icons';
import { absoluteUrl, docsRoute, getPageMarkdownUrl, siteHref, siteLinks } from './shared';
import { defineDocs } from 'fumadocs-mdx/macro';
import { applyMdxPreset } from 'fumadocs-mdx/config';
import { metaSchema, pageSchema } from 'fumadocs-core/source/schema';
import { remarkSteps } from 'fumadocs-core/mdx-plugins';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import { fortranPageSchema, withFortran } from 'fumadocs-fortran/mdx';
import { fortranPlugin } from 'fumadocs-fortran/source';
import type * as PageTree from 'fumadocs-core/page-tree';

type MdNode = { type: string; depth?: number; children?: MdNode[] };

/**
 * Drops the headings of depth 1: those of the files a page includes whole, CHANGELOG.md and docs/CONTRIBUTING.md,
 * whose title the page's own stands for (a page writes none of its own). It runs after remarkInclude and before the
 * table of contents and the search records are made, so neither holds them.
 */
function remarkDropTitles() {
  const drop = (node: MdNode) => {
    if (!node.children) return;
    node.children = node.children.filter((child) => !(child.type === 'heading' && child.depth === 1));
    node.children.forEach(drop);
  };
  return (tree: unknown) => drop(tree as MdNode);
}

/**
 * The showcases' references, the folders docs/scripts/gen-showcase.mjs writes, relative to docs/, where the site
 * builds: the site's own pages link their entities ([[name]]) and embed their sections (<auto-fortran entity="…" />),
 * from the first folder that has the entity, and their Fortran code blocks link the entities' names (codeLinks). One
 * that is not generated (LAPACK, json-fortran and stdlib need their corpora) costs nothing: a link to one of its
 * entities then shows as code, its names in a code block stay plain, and an embed of one fails the build.
 */
const showcases = ['modern', 'lapack', 'json-fortran', 'stdlib'].map((name) => `content/docs/showcase/${name}`);

const docs = defineDocs({
  dir: 'content/docs',
  docs: {
    // keep the fumadocs defaults (a collection-level mdxOptions replaces them, applyMdxPreset keeps them) and add
    // fumadocs-fortran's (withFortran): the Fortran grammars in the code blocks, the components' text rather than their
    // tags in the search records, $…$ and $$…$$ maths, set by KaTeX before the code blocks with the package's macros,
    // ```mermaid diagrams, remarkFortran (first among fumadocs' remark plugins) with the showcases' references (api):
    // [[links]], |aliases|, {!file!} and <auto-fortran> in the site's own pages, and links in the site's own Fortran
    // code blocks (codeLinks): the showcases' names, then the routines of BLAS, LAPACK, ScaLAPACK, MPI, OpenMP and
    // OpenACC at their default pages; and the site's own: the included files' titles dropped, and steps. remarkSteps
    // makes the headings written `## 1. Title [#id]` a list of numbered steps, and drops the number from the heading;
    // the explicit id is needed, as these plugins run after remarkHeading, which would otherwise slug the heading with
    // its number (1-title). An mdx block's tags take their colours from Shiki's tsx grammar, which is loaded with the
    // first tsx block of a build process: loaded up front, it gives every build the same colours.
    mdxOptions: applyMdxPreset(
      withFortran({
        math: { remarkMath, rehypeKatex },
        graphs: true,
        api: showcases,
        codeLinks: true,
        remarkPlugins: [remarkDropTitles, remarkSteps],
        rehypeCodeOptions: { langs: ['tsx'] },
      }),
    ),
    // generated API pages say what each heading is (fortran.toc), for the kind letters in the table of contents
    schema: fortranPageSchema(pageSchema),
    postprocess: {
      includeProcessedMarkdown: true,
    },
    // every page's content loaded up front, so that page.data has its body and toc: fumadocs-mdx 15's default, where
    // 16 loads them as a page renders, with page.data.load(); the canary builds this site with both
    async: false,
    // page.data.lastModified: the date of the last commit that changed the page, from git log (undefined where the
    // folder is no Git checkout, as in a container that mounts a worktree), for the Last updated line and the sitemap
    lastModified: true,
  },
  meta: {
    schema: metaSchema,
  },
});

// See https://fumadocs.dev/docs/headless/source-api for more info
// fortranPlugin: the kind letters of the generated pages, in their tables of contents and in the sidebar, and runs of
// more than 40 pages grouped into folders, not the plugin's 60: the open folder's links are in every page's HTML, and
// with 40 the weekly LAPACK build's largest sidebar is 78,043 bytes, within its budget of 80,000 (90,507 with 60)
export const source = loader({
  baseUrl: docsRoute,
  source: docs.toFumadocsSource(),
  plugins: [lucideIconsPlugin(), fortranPlugin({ sidebar: { group: 40 } })],
});

/**
 * Whether a page is generated: every page under showcase/ but the Showcase's own, which docs/scripts/gen-showcase.mjs
 * writes (each showcase's reference, and the sources page of examples/modern). Its file on GitHub is no page to edit,
 * and its last commit dates the generator's run, not the page.
 */
export function isGenerated(page: { path: string }): boolean {
  return page.path.startsWith('showcase/') && page.path !== 'showcase/index.mdx';
}

/** Whether a page is a showcase's overview: the index page of a folder of showcase/. */
function isShowcaseOverview(page: { path: string } | undefined): boolean {
  return page !== undefined && /^showcase\/[^/]+\/index\.mdx$/.test(page.path);
}

// Large references' settings (guides/large-references), each off unless its environment variable is set, so that the
// live site has none of them; the weekly scale build sets them for its large showcase (docs/scripts/gen-showcase.mjs
// --weekly prints them).

/**
 * DOCS_LARGE_REFERENCES=1: the generated pages share the site's Open Graph image, /og/image.png, and the og route draws
 * none of their own; their Mermaid graphs have one layout, without the narrow one for phones; and the sidebar does not
 * prefetch the pages its links lead to.
 */
export const largeReferences = process.env.DOCS_LARGE_REFERENCES === '1';

/**
 * DOCS_TRIM_ROUTES, comma-separated (such as /docs/showcase/stdlib, without the base path): the routes whose pages the
 * postbuild strips of their payload files (fumadocs-fortran trim-export, docs/package.json), so that a click into one
 * loads the page whole. Links into them do not prefetch, which would fetch the files that are gone (SiteLink and the
 * Card of components/mdx.tsx), and nor does the sidebar.
 */
export const trimmedRoutes = (process.env.DOCS_TRIM_ROUTES ?? '')
  .split(',')
  .map((route) => route.trim().replace(/\/+$/, ''))
  .filter(Boolean)
  .map((route) => (route.startsWith('/') ? route : `/${route}`));

/** Whether a link leads to a page of a trimmed route: a path on the site, before its ? or #, at or under one. */
export function isTrimmed(href: string | undefined): boolean {
  if (!trimmedRoutes.length || !href?.startsWith('/') || href.startsWith('//')) return false;
  const path = href.replace(/[?#].*$/, '').replace(/\/+$/, '');
  return trimmedRoutes.some((route) => path === route || path.startsWith(`${route}/`));
}

/**
 * The page tree with each showcase's folder replaced by its overview page, for llms.txt: a line a showcase rather than
 * a line a page, as a reference of stdlib's size has thousands. A generated folder lists its overview among its pages
 * (meta.json's "index"), so it is looked for there too.
 */
function showcasesAsPages(tree: PageTree.Root): PageTree.Root {
  const overview = (folder: PageTree.Folder) => [folder.index, ...folder.children].find(
    (node): node is PageTree.Item => node?.type === 'page' && isShowcaseOverview(source.getNodePage(node)),
  );
  const collapse = (node: PageTree.Node): PageTree.Node => {
    if (node.type !== 'folder') return node;
    return overview(node) ?? { ...node, children: node.children.map(collapse) };
  };
  return { ...tree, children: tree.children.map(collapse) };
}

// The llms files and the Markdown copies of the pages hold plain links, which next/link never sees, so they get here
// what it would give them: the base path the site is served under (GitHub Pages) and, in the static export, a page's
// trailing slash. In each page's heading, and in its links (siteLinks): Markdown links, href attributes, the click
// lines of graph nodes and the hover cards of argument rows, but not those of code samples. llms.txt, which an agent
// reads on its own, links each page's Markdown copy with an absolute URL; its title and summary are those of
// content/docs/meta.json.
/**
 * A page's Markdown without the headings of depth 1 outside its code blocks: those of the files it includes, which
 * remarkDropTitles leaves out of its HTML, and which its Markdown copy carries as written.
 */
function withoutTitles(markdown: string): string {
  let fence = '';
  return markdown
    .split('\n')
    .filter((line) => {
      const f = /^\s*(`{3,}|~{3,})\s*(\S*)/.exec(line);
      if (fence) {
        if (f && f[1][0] === fence[0] && f[1].length >= fence.length && !f[2]) fence = '';
        return true;
      }
      if (f && !(f[1][0] === '`' && line.slice(line.indexOf(f[1]) + f[1].length).includes('`'))) fence = f[1];
      return fence || !/^# /.test(line);
    })
    .join('\n');
}

// llms.txt's index (docsLlms.index()) reads the page tree with a line a showcase (showcasesAsPages); the pages and
// their Markdown are the source's
export const docsLlms = llms((): typeof source => ({
  ...source,
  getPageTree: (locale?: string) => showcasesAsPages(source.getPageTree(locale)),
}), {
  renderUrl: (item, { lang }) => {
    const page = source.getNodePage(item, lang);
    return absoluteUrl(page ? getPageMarkdownUrl(page).url : item.url);
  },
  renderPage: async (page) => `# ${page.data.title} (${siteHref(page.url)})

${siteLinks(withoutTitles(await page.data.getText('processed')))}`,
});
