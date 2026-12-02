// The edits Get started makes to a Fumadocs site, which init prints and does not make (SPEC §2.4): the docs
// collection's page schema and MDX options (fortranPageSchema, withFortran with maths and graphs as the site's packages
// allow), the loader's plugin (fortranPlugin), the components (fortranComponents, and Mermaid with the graphs), the
// package's stylesheet, and KaTeX's with maths. Each piece is read against the site's file: a piece the file has is
// done, and a line Get started changes is shown as it is there and as it becomes.

import path from 'node:path';
import { readFile } from './detect.js';

/**
 * One file's edits. `lines`: `{ op, text }`, where `op` is `+` (a line to add), `-` (a line there that the next `+`
 * lines take the place of), `@` (where in the file) or `note`.
 * @typedef {object} SiteEdit
 * @property {string} file relative to the site
 * @property {string} about what the edits give
 * @property {boolean} done the file has them all
 * @property {boolean} missing the site has no such file: the lines are those of Fumadocs' template
 * @property {Array<{ op: '+'|'-'|'@'|'note', text: string }>} lines
 */

const has = (text, name) => new RegExp(`\\b${name}\\b`).test(text);

/** An import of the names `text` lacks from a module, or null when it has them all. */
function importOf(text, names, from) {
  const need = names.filter((n) => !has(text, n));
  return need.length ? { op: '+', text: `import { ${need.join(', ')} } from '${from}';` } : null;
}

/** The options withFortran is given: maths with the site's remark-math and rehype-katex, graphs with its pele. */
function fortranOptions({ math, graphs }) {
  const parts = [math ? 'math: { remarkMath, rehypeKatex }' : null, graphs ? 'graphs: true' : null].filter(Boolean);
  return parts.length ? `{ ${parts.join(', ')} }` : '';
}

/**
 * The docs collection: the page schema and the MDX options, their imports, and those of the maths plugins (`math`),
 * which Add maths and graphs adds after the package's.
 */
function collectionEdits(text, options) {
  const imports = [];
  const math = [];
  const body = [];
  const schemaDone = /\bfortranPageSchema\s*\(/.test(text);
  const optionsDone = /\bwithFortran\s*\(/.test(text);
  if (schemaDone && optionsDone) return { imports, math, body };
  if (!optionsDone) {
    const preset = importOf(text, ['applyMdxPreset'], 'fumadocs-mdx/config');
    if (preset) imports.push(preset);
  }
  const mdx = importOf(text, [...(schemaDone ? [] : ['fortranPageSchema']), ...(optionsDone ? [] : ['withFortran'])],
    'fumadocs-fortran/mdx');
  if (mdx) imports.push(mdx);
  if (!optionsDone && options.math) {
    if (!has(text, 'remarkMath')) math.push({ op: '+', text: "import remarkMath from 'remark-math';" });
    if (!has(text, 'rehypeKatex')) math.push({ op: '+', text: "import rehypeKatex from 'rehype-katex';" });
  }
  body.push({ op: '@', text: 'defineDocs({ docs: { … } })' });
  // the docs collection's schema: the first that is not the meta files' (metaSchema)
  const schema = [...text.matchAll(/^([ \t]*)schema:[ \t]*(.*?)[ \t]*$/gm)].find((m) => !/^metaSchema\b/.test(m[2]));
  const indent = schema?.[1] ?? /^([ \t]*)postprocess\s*:/m.exec(text)?.[1] ?? '    ';
  if (!schemaDone) {
    const value = schema?.[2].replace(/,$/, '').trim();
    const tally = (c) => (value ?? '').split(c).length;
    if (!schema) body.push({ op: '+', text: `${indent}schema: fortranPageSchema(pageSchema),` });
    else if (/^[\w$.]+$/.test(value) || (schema[2].endsWith(',') && tally('(') === tally(')')
      && tally('{') === tally('}'))) {
      body.push({ op: '-', text: schema[0] }, { op: '+', text: `${indent}schema: fortranPageSchema(${value}),` });
    } else body.push({ op: 'note', text: "wrap the docs collection's schema in fortranPageSchema(…)" });
  }
  if (!optionsDone) {
    const args = fortranOptions(options);
    body.push({ op: '+', text: `${indent}mdxOptions: applyMdxPreset(withFortran(${args})),` });
    if (/^[ \t]*mdxOptions\s*:/m.test(text)) {
      body.push({ op: 'note', text: 'this file sets mdxOptions already: give withFortran the options it sets, as in '
        + `withFortran({ …those options${args ? `, ${args.slice(2, -2)}` : ''} }), which adds its own to them` });
    }
  }
  return { imports, math, body };
}

/** The loader's plugin, and its import. */
function loaderEdits(text) {
  if (/\bfortranPlugin\s*\(/.test(text)) return { imports: [], body: [] };
  const imports = [importOf(text, ['fortranPlugin'], 'fumadocs-fortran/source')].filter(Boolean);
  const body = [{ op: '@', text: 'loader({ … })' }];
  const plugins = /^([ \t]*)plugins:[ \t]*\[([^\]\n]*)\][ \t]*,?[ \t]*$/m.exec(text);
  if (plugins) {
    const inner = plugins[2].trim().replace(/,\s*$/, '');
    body.push({ op: '-', text: plugins[0] });
    body.push({ op: '+', text: `${plugins[1]}plugins: [${inner ? `${inner}, ` : ''}fortranPlugin()],` });
  } else if (/^[ \t]*plugins\s*:/m.test(text)) {
    body.push({ op: 'note', text: "add fortranPlugin() to the loader's plugins" });
  } else {
    const indent = /^([ \t]*)source\s*:/m.exec(text)?.[1] ?? '  ';
    body.push({ op: '+', text: `${indent}plugins: [fortranPlugin()],` });
  }
  return { imports, body };
}

/** The components, after Fumadocs' own, and Mermaid with the graphs. */
function componentEdits(text, { graphs }) {
  const needComponents = !has(text, 'fortranComponents') && !has(text, 'createFortranComponents');
  const theirs = graphs && has(text, 'Mermaid') && !/['"]fumadocs-fortran\/mermaid['"]/.test(text);
  const needMermaid = graphs && !theirs && !/['"]fumadocs-fortran\/mermaid['"]/.test(text);
  const lines = [];
  if (needComponents) lines.push({ op: '+', text: "import { fortranComponents } from 'fumadocs-fortran/react';" });
  if (needMermaid) lines.push({ op: '+', text: "import { Mermaid } from 'fumadocs-fortran/mermaid';" });
  if (needComponents || needMermaid) {
    const anchor = /^([ \t]*)\.\.\.defaultMdxComponents\b[^\n]*$/m.exec(text);
    const indent = anchor?.[1] ?? '    ';
    lines.push({ op: '@', text: anchor ? `after ${anchor[0].trim()}` : "getMDXComponents, after Fumadocs' components" });
    if (needComponents) lines.push({ op: '+', text: `${indent}...fortranComponents,` });
    if (needMermaid) lines.push({ op: '+', text: `${indent}Mermaid,` });
  }
  if (theirs) {
    lines.push({ op: 'note', text: "the site has a Mermaid of its own; fumadocs-fortran/mermaid's draws the graphs as "
      + 'SVG when the site is built' });
  }
  return lines;
}

/** The package's stylesheet, after the site's last @import. */
function cssEdits(text) {
  if (text.includes('fumadocs-fortran/style.css')) return [];
  const last = [...text.matchAll(/^@import\b[^\n]*$/gm)].at(-1);
  return [...(last ? [{ op: '@', text: `after ${last[0].trim()}` }] : []),
    { op: '+', text: "@import 'fumadocs-fortran/style.css';" }];
}

/** KaTeX's stylesheet, before the site's own. */
function layoutEdits(text) {
  if (text.includes('katex/dist/katex.css')) return [];
  const own = /^import\s+['"]\.{1,2}\/[^'"\n]*\.css['"];?[ \t]*$/m.exec(text);
  return [...(own ? [{ op: '@', text: `before ${own[0].trim()}` }] : []),
    { op: '+', text: "import 'katex/dist/katex.css';" }];
}

/**
 * The edits Get started makes to the site, file by file, read against its files.
 * @param {object} site readSite's result
 * @param {{ math: boolean, graphs: boolean }} options what the config lets the pages show
 * @returns {SiteEdit[]}
 */
export function siteEdits(site, options) {
  const read = (rel) => (rel ? readFile(path.join(site.dir, rel)) : null);
  const edits = [];
  const add = (file, about, text, lines) => edits.push({ file, about, done: lines.length === 0,
    missing: text === null, lines });

  // the docs collection, in source.config.ts or in lib/source.ts with the macro API, and the loader, in lib/source.ts;
  // a site where neither is found gets the lines of the template's files
  const mdxFile = site.mdxFile ?? 'source.config.ts';
  const loaderFile = site.loaderFile ?? 'lib/source.ts';
  const mdxText = read(site.mdxFile);
  const collection = collectionEdits(mdxText ?? '', options);
  const loaderText = read(site.loaderFile);
  const loader = loaderEdits(loaderText ?? '');
  if (mdxFile === loaderFile) {
    add(mdxFile, "the docs collection's page schema and MDX options, and the loader's plugin", mdxText,
      [...collection.imports, ...loader.imports, ...collection.math, ...collection.body, ...loader.body]);
  } else {
    add(mdxFile, "the docs collection's page schema and MDX options", mdxText, [...collection.imports,
      ...collection.math, ...collection.body]);
    add(loaderFile, "the loader's plugin", loaderText, [...loader.imports, ...loader.body]);
  }
  const components = read(site.files.components);
  add(site.files.components, "the components, after Fumadocs' own", components,
    componentEdits(components ?? '', options));
  const css = read(site.files.css);
  add(site.files.css, "the stylesheet, after Fumadocs' own", css, cssEdits(css ?? ''));
  if (options.math) {
    const layout = read(site.files.layout);
    add(site.files.layout, "KaTeX's stylesheet, before the site's own", layout, layoutEdits(layout ?? ''));
  }
  return edits;
}
