import { docsLlms, isGenerated, source } from '@/lib/source';
import { movedTo } from '@/lib/shared';

export const revalidate = false;

// the Markdown of every page written by hand: not the generated ones (lib/source.ts's isGenerated: the showcases'
// references, their overviews and HPC pages included, and the sources page), so that the file stays the documentation,
// whatever the size of the references the site shows, nor those that moved (lib/shared.ts's movedPages), whose text is
// at their new address
export async function GET() {
  const pages = source.getPages().filter((page) => !isGenerated(page) && !movedTo(page.slugs));
  return new Response((await Promise.all(pages.map((page) => docsLlms.page(page)))).join('\n\n'));
}
