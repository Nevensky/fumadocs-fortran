import { docsLlms, source } from '@/lib/source';
import { movedTo } from '@/lib/shared';

export const revalidate = false;

// every page's Markdown, but for the pages of the showcases' references (those whose front matter has fortran.kind),
// so that the file stays the documentation, whatever the size of the references the site shows, and those that moved
// (lib/shared.ts's movedPages), whose text is at their new address
export async function GET() {
  const pages = source.getPages().filter((page) => !page.data.fortran?.kind && !movedTo(page.slugs));
  return new Response((await Promise.all(pages.map((page) => docsLlms.page(page)))).join('\n\n'));
}
