import { docsLlms, source } from '@/lib/source';

export const revalidate = false;

// every page's Markdown, but for the pages of the showcases' references (those whose front matter has fortran.kind),
// so that the file stays the documentation, whatever the size of the references the site shows
export async function GET() {
  const pages = source.getPages().filter((page) => !page.data.fortran?.kind);
  return new Response((await Promise.all(pages.map((page) => docsLlms.page(page)))).join('\n\n'));
}
