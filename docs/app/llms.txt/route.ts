import { docsLlms, source } from '@/lib/source';
import { absoluteUrl } from '@/lib/shared';
import type * as PageTree from 'fumadocs-core/page-tree';

export const revalidate = false;

/** The sidebar's Complete rules: the root's folder of content/docs/agents, the brief for agents and the exact rules. */
function completeRules(tree: PageTree.Root): PageTree.Folder | undefined {
  return tree.children.find((node): node is PageTree.Folder => node.type === 'folder'
    && [node.index, ...node.children].some((child) => child?.type === 'page'
      && source.getNodePage(child)?.path.startsWith('agents/')));
}

// llms.txt (https://llmstxt.org): the title and summary of content/docs/meta.json; first the Complete rules, the brief
// for agents and the pages of exact rules, which the sidebar lists last; then the other pages in sidebar order, those
// before the first separator under Docs, each linked to its Markdown copy, with a section for each sidebar separator
// (fumadocs writes a separator as a bold list item), and a showcase as one line, its overview's (lib/source.ts); then
// the Optional section, which an agent may skip: the documentation in one file.
export async function GET() {
  const lines = (await docsLlms.index()).split('\n');
  const rules = completeRules(source.getPageTree());
  const name = typeof rules?.name === 'string' ? rules.name : 'Complete rules';
  // the folder as the index writes it: its line, then its pages one level in
  const start = rules ? lines.findIndex((l) => l === `- ${name}` || l.startsWith(`- ${name}: `)) : -1;
  if (start >= 0) {
    let end = start + 1;
    while (end < lines.length && /^\s+- /.test(lines[end])) end++;
    const pages = lines.splice(start, end - start).slice(1).map((l) => l.replace(/^ {2}/, ''));
    const first = lines.findIndex((l) => l.startsWith('- '));
    const at = first < 0 ? lines.length : first;
    // the pages before the first separator get a heading of their own, below the Complete rules
    const docs = first >= 0 && !/^- \*\*.+\*\*$/.test(lines[first]) ? ['## Docs', ''] : [];
    lines.splice(at, 0, `## ${name}`, '', ...pages, '', ...docs);
  }
  const index = lines.join('\n').replace(/^- \*\*(.+)\*\*$/gm, '## $1\n').replace(/\n{3,}/g, '\n\n');
  const optional = '## Optional\n\n'
    + `- [All pages](${absoluteUrl('/llms-full.txt')}): every page of these docs in one Markdown file, without the `
    + "pages of the showcases' references\n";
  return new Response(`${index.trimEnd()}\n\n${optional}`);
}
