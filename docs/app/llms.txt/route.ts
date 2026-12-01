import { docsLlms } from '@/lib/source';
import { absoluteUrl } from '@/lib/shared';

export const revalidate = false;

// llms.txt (https://llmstxt.org): the title and summary of content/docs/meta.json, then the pages in sidebar order,
// each linked to its Markdown copy, with a section for each sidebar separator (fumadocs writes a separator as a bold
// list item), and a showcase as one line, its overview's (lib/source.ts); then the Optional section, which an agent
// may skip: the documentation in one file.
export async function GET() {
  const index = (await docsLlms.index()).replace(/^- \*\*(.+)\*\*$/gm, '## $1\n');
  const optional = '## Optional\n\n'
    + `- [All pages](${absoluteUrl('/llms-full.txt')}): every page of these docs in one Markdown file, without the `
    + "pages of the showcases' references\n";
  return new Response(`${index.trimEnd()}\n\n${optional}`);
}
