import { largeReferences, source, trimmedRoutes } from '@/lib/source';
import { DocsLayout } from 'fumadocs-ui/layouts/docs';
import { SiteFooter } from '@/components/credits';
import { docsOptions } from '@/lib/layout.shared';

// Large references' settings, and a build that trims routes: the sidebar's links load a page when they are clicked,
// rather than prefetching the pages in view, which for a large reference are many megabytes, and for a trimmed route
// files that are gone (lib/source.ts)
const sidebar = largeReferences || trimmedRoutes.length > 0 ? { sidebar: { prefetch: false } } : {};

// The footer comes after the layout, outside its <main>, so that it is the page's footer landmark; fumadocs-ui's
// layout begins with its own skip link, to the page's content.
export default function Layout({ children }: LayoutProps<'/docs'>) {
  return (
    <>
      <DocsLayout tree={source.getPageTree()} {...docsOptions()} {...sidebar}>
        {children}
      </DocsLayout>
      <SiteFooter />
    </>
  );
}
