// fumadocs-fortran/mdx: the MDX options and the page schema that a Fumadocs site's docs collection takes for the
// generated pages, in lib/source.ts (the macro API) or source.config.ts:
//
//   defineDocs({
//     dir: 'content/docs',
//     docs: {
//       schema: fortranPageSchema(pageSchema),
//       mdxOptions: applyMdxPreset(withFortran({ api: 'content/docs/api' })),
//     },
//   });
//
// With `api`, the site's own pages get [[links]], |aliases|, {!file!} and <auto-fortran> (fumadocs-fortran/remark).
// It needs fumadocs-core, which every Fumadocs site has.

import {
  rehypeCode,
  rehypeCodeDefaultOptions,
  remarkMdxMermaid,
  remarkStructure,
  remarkStructureDefaultOptions,
} from 'fumadocs-core/mdx-plugins';
import { composeMdx, wrapSchema } from './compose.js';

const PLUGINS = {
  rehypeCode, rehypeCodeDefaultOptions, remarkMdxMermaid, remarkStructure, remarkStructureDefaultOptions,
};

/**
 * The MDX options for applyMdxPreset (a collection's mdxOptions) or defineConfig's mdxOptions: the site's own options,
 * with the Fortran grammars and transformers added to fumadocs' code blocks, the components' text, rather than their
 * tags, in the search records, as much of it as each page's search level keeps (its front matter's `fortran.search`,
 * else `search`, else full), and, on request, maths (`math`), graphs (`graphs`), and remarkFortran for the site's own
 * pages, first among fumadocs' remark plugins (`api`, the folders generate wrote; a remarkFortran in the site's own
 * remarkPlugins moves there too).
 */
export function withFortran(options = {}) {
  return composeMdx(options, PLUGINS);
}

/**
 * A page schema that keeps the `fortran` field of the generated pages' frontmatter, whose kinds give the table of
 * contents its letters (fortranPlugin) and whose `search` the search records' level (withFortran), on top of the
 * site's own schema, such as fumadocs' pageSchema. A level other than full, arguments or entities is an issue.
 */
export function fortranPageSchema(base) {
  return wrapSchema(base);
}
