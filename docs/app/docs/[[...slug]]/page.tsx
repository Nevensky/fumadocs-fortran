import { isGenerated, isTrimmed, largeReferences, source } from '@/lib/source';
import {
  DocsBody,
  DocsDescription,
  DocsPage,
  DocsTitle,
  MarkdownCopyButton,
  ViewOptionsPopover,
} from 'fumadocs-ui/layouts/docs/page';
import { findNeighbour } from 'fumadocs-core/page-tree';
import { notFound } from 'next/navigation';
import { getMDXComponents, SiteLink } from '@/components/mdx';
import { PageFooter } from '@/components/page-footer';
import { TrimmedFooter } from '@/components/trimmed-footer';
import type { Metadata } from 'next';
import { createRelativeLink } from 'fumadocs-ui/mdx';
import {
  absoluteUrl,
  clampText,
  editUrl,
  getPageImageUrl,
  getPageMarkdownUrl,
  gitConfig,
  githubUrl,
  movedPages,
  movedTo,
  openGraphBase,
  reportUrl,
  siteHref,
} from '@/lib/shared';

export default async function Page(props: PageProps<'/docs/[[...slug]]'>) {
  const params = await props.params;
  // a page that moved (movedPages in lib/shared.ts) redirects to its new address (Moved, below)
  const moved = movedTo(params.slug);
  if (moved) return <Moved to={siteHref(moved)} />;
  const page = source.getPage(params.slug);
  if (!page) notFound();

  const MDX = page.data.body;
  const markdownUrl = getPageMarkdownUrl(page).url;
  // the Showcase's references and sources are generated, so their files on GitHub are not ones to edit (their source
  // links point at the Fortran instead), and their last commit dates the generator's run; the Showcase's index is
  // written by hand
  const generated = isGenerated(page);
  // Large references' settings: a generated page's Mermaid graphs have one layout, without the narrow one for phones
  const narrow = !(largeReferences && generated);
  // a page of a trimmed route (lib/source.ts's trimmedRoutes), whose neighbours have no payload files left
  const trimmed = isTrimmed(page.url);

  // the table of contents' column from the first paint: fumadocs-ui gives the layout that column (from xl) by a class
  // of its TOC, which a :has() rule on #nd-docs-layout keys on, and DocsPage renders the TOC after the article, 350 to
  // 520 KB into the HTML of the longest pages, so a paint before it lays the article out without the column and then
  // moves it (a layout shift of up to 0.44). This hidden element carries the TOC's class ahead of DocsPage. A full
  // page shows no TOC and gets no column; a page without headings gets fumadocs-ui's placeholder, with the same class;
  // below xl the class does nothing. check-docs.mjs holds it to fumadocs-ui's. fumadocs-ui 17.0.7 gives an article with
  // data-reserve-toc the column itself, so the element is for the releases before it.
  return (
    <>
      {!page.data.full && <div hidden className="xl:layout:[--fd-toc-width:268px]" />}
      <DocsPage
        // generated API pages mark each entry with its kind (t type, s subroutine, f function, …): fortranPlugin in
        // lib/source.ts gives their tables of contents the letters
        toc={page.data.toc}
        full={page.data.full}
        // fumadocs-ui's breadcrumb prefetches the pages it links, and a trimmed route's have no payload files left
        // (lib/source.ts's trimmedRoutes), so a page under one has none; its footer's Previous and Next, which
        // fumadocs-ui's footer prefetches too, are TrimmedFooter's links, which do not
        breadcrumb={{ enabled: !trimmed }}
        slots={trimmed ? { footer: TrimmedFooter } : undefined}
        footer={{
          items: trimmed ? findNeighbour(source.getPageTree(), page.url) : undefined,
          children: (
            <PageFooter
              edit={generated ? undefined : editUrl(page.path)}
              lastModified={generated ? undefined : page.data.lastModified}
              report={reportUrl(`Docs: ${page.data.title}`, absoluteUrl(page.url))}
            />
          ),
        }}
      >
        <DocsTitle>{page.data.title}</DocsTitle>
        <DocsDescription className="mb-0">{page.data.description}</DocsDescription>
        <div className="flex flex-row gap-2 items-center border-b pb-6">
          <MarkdownCopyButton markdownUrl={markdownUrl} />
          <ViewOptionsPopover
            markdownUrl={markdownUrl}
            githubUrl={
              generated
                ? undefined
                : `${githubUrl}/blob/${gitConfig.branch}/docs/content/docs/${encodeURI(page.path)}`
            }
          />
        </div>
        <DocsBody>
          <MDX
            components={getMDXComponents(
              {
                // this allows you to link to other pages with relative file paths; SiteLink does not prefetch a page
                // of a trimmed route
                a: createRelativeLink(source, page, SiteLink),
              },
              { narrow },
            )}
          />
        </DocsBody>
      </DocsPage>
    </>
  );
}

/**
 * A moved page's old address: a page whose meta refresh sends the reader to the new one at once, with JavaScript or
 * without (React hoists the element into the head), and a link to it. check-links.mjs checks it in the export, where
 * Next's permanentRedirect() writes no meta refresh, only its error page.
 */
function Moved({ to }: { to: string }) {
  return (
    <DocsPage>
      <meta httpEquiv="refresh" content={`0;url=${to}`} />
      <DocsTitle>This page moved</DocsTitle>
      <DocsBody>
        <p>
          It is now at <a href={to}>{to}</a>.
        </p>
      </DocsBody>
    </DocsPage>
  );
}

export async function generateStaticParams() {
  // the pages, and the old slugs of those that moved, each once: an old slug is a redirect even while its file is there
  const pages = source.generateParams().filter((p) => !movedTo(p.slug));
  return [...pages, ...Object.keys(movedPages).map((key) => ({ slug: key.split('/') }))];
}

export async function generateMetadata(props: PageProps<'/docs/[[...slug]]'>): Promise<Metadata> {
  const params = await props.params;
  // a moved page's redirect, which search engines need not index
  if (movedTo(params.slug)) return { robots: { index: false } };
  const page = source.getPage(params.slug);
  if (!page) notFound();

  // the page's address as the site links it (the base path, the export's slash); metadataBase gives it its origin
  const url = siteHref(page.url);
  // Large references' settings: generated pages share the site's Open Graph image, as the og route draws none for them
  const image = largeReferences && isGenerated(page) ? siteHref('/og/image.png') : getPageImageUrl(page).url;
  return {
    title: page.data.title,
    // a generated page's description is its doc summary, of up to 300 characters; search engines show about 160
    description: clampText(page.data.description, 160),
    alternates: { canonical: url },
    openGraph: {
      ...openGraphBase,
      type: 'article',
      url,
      title: page.data.title,
      description: clampText(page.data.description),
      images: image,
    },
  };
}
