// fumadocs-fortran/mdx for a browser: what the `browser` condition of the package's exports gives. Where Vite builds
// the site, as in Fumadocs' templates for React Router and TanStack Start, the file that defines the docs collection
// also runs in the browser. Fumadocs MDX's macro takes the collection's options out of it there, and leaves its
// imports. A build drops them; Vite's dev server does not where tsconfig.json sets verbatimModuleSyntax, as React
// Router's template does. mdx.js would stop the page there: fumadocs-core/mdx-plugins, which it imports, needs modules
// of Node.js. No page is compiled here, so this one imports nothing of the kind.

import { wrapSchema } from './schema.js';

const same = (defaults) => defaults;

/** The site's own options in the form that mdx.js gives them, for a site that reads them outside the macro. */
export function withFortran(options = {}) {
  return {
    ...options,
    remarkPlugins: same,
    rehypePlugins: same,
    rehypeCodeOptions: { langs: [], transformers: [], ...options.rehypeCodeOptions },
  };
}

/** The page schema that mdx.js gives. */
export function fortranPageSchema(base) {
  return wrapSchema(base);
}
