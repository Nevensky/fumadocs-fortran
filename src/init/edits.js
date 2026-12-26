// The edits Get started makes to a Fumadocs site, which init prints and does not make (SPEC §2.4): the docs
// collection's page schema and MDX options (fortranPageSchema, withFortran with maths and graphs as the site's packages
// allow), the loader's plugin (fortranPlugin), the components (fortranComponents, and Mermaid with the graphs), the
// package's stylesheet, and KaTeX's with maths. Each piece is read against the site's file: a piece the file has is
// done, and a line Get started changes is shown as it is there and as it becomes.

import path from 'node:path';
import { codeOf, configOf, docsOf, endOf, entriesOf, entryOf, loaderOf, maySet, tells, uncommented } from './code.js';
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
const fortranOptions = ({ math, graphs }) => [math ? 'math: { remarkMath, rehypeKatex }' : null,
  graphs ? 'graphs: true' : null].filter(Boolean);

const objectOf = (options) => (options.length ? `{ ${options.join(', ')} }` : '');

/**
 * Whether the docs take their MDX options from the defineConfig() of `configText`, which has them for the collections
 * that set none: the docs collection, in `text`, is one of these.
 */
const fromConfig = (text, configText) => !maySet(docsOf(text).entries, 'mdxOptions', text)
  && maySet(configOf(configText), 'mdxOptions', configText);

/** Whether the MDX options that the docs take in a site, as readSite gives it, name `name`. */
export function docsName(site, name) {
  const [docs, config] = [site.mdxFile, site.sourceConfig].map((f) => (f && readFile(path.join(site.dir, f))) ?? '');
  const [text, entries] = fromConfig(docs, config) ? [config, configOf(config)] : [docs, docsOf(docs).entries];
  if (!maySet(entries, 'mdxOptions', text)) return false;
  const code = codeOf(text);
  const own = entryOf(entries, 'mdxOptions');
  const value = own && code.slice(own.at, own.end);
  // a constant or a function of the file that they name can have it, as in mdxOptions: options
  const theirs = [...code.matchAll(/\b(?:const|let|var|function)\s+([\w$]+)/g)].map((m) => m[1]);
  return has(!own || value.match(/[\w$]+/g).some((word) => theirs.includes(word)) ? code : value, name);
}

/** The indentation of a line to add to an object: that of its first option, on a line of its own, or else `none`. */
const indentOf = (text, entries, none) =>
  /(?:^|\n)([ \t]+)$/.exec(text.slice(0, entries?.[0]?.at ?? 0))?.[1] ?? none;

/**
 * An option's lines in the file, and as they become with `value` in place of the text from `from` to `to`. Null where
 * they are not its own: with something before it on them, another option that init changes, or the end of the object.
 */
function replaced(text, code, entries, entry, [from, to], value) {
  const start = text.lastIndexOf('\n', entry.at) + 1;
  const end = entry.end + /^.*/.exec(text.slice(entry.end))[0].length;
  const other = (e) => e !== entry && ['schema', 'mdxOptions'].includes(e.name) && e.at < end && e.end > start;
  if (/\S/.test(code.slice(start, entry.at)) || entries.some(other) || entry.close < end) return null;
  const lines = (op, s) => s.split(/\r?\n/).map((line) => ({ op, text: line }));
  return [...lines('-', text.slice(start, end)), ...lines('+', text.slice(start, from) + value + text.slice(to, end))];
}

/** The docs collection's `schema`, wrapped where it is. Null for a value of several lines, or for a shorthand. */
function schemaEdit(text, code, entries) {
  const entry = entryOf(entries, 'schema');
  const value = entry ? text.slice(entry.value, entry.end) : '';
  if (!value || value.includes('\n')) return null;
  const comma = /^\s*,/.test(code.slice(entry.end)) ? '' : ',';
  return replaced(text, code, entries, entry, [entry.value, entry.end], `fortranPageSchema(${value})${comma}`);
}

/**
 * The mdxOptions among some `entries` with the options it has given to withFortran, `own` first in them: those of
 * applyMdxPreset({ … }) or applyMdxPreset() in a collection; `{ … }` itself in defineConfig (`global`), which applies
 * Fumadocs' preset to it. Null where there is none, or one in another form.
 */
function presetEdit(text, code, entries, own, global) {
  const entry = entryOf(entries, 'mdxOptions');
  const call = entry && (global ? [''] : /^applyMdxPreset\s*\(\s*/.exec(code.slice(entry.value, entry.end)));
  if (!call) return null;
  const open = entry.value + call[0].length;
  const close = code[open] === '{' ? endOf(code, open + 1) + 1 : open;
  const given = entriesOf(code, [open, close]);
  const rest = code.slice(close, entry.end);
  if (!given || !(global ? close > open && !rest : /^\s*,?\s*\)$/.test(rest))) return null;
  // the site's object as it is written, with those of `own` it lacks on lines of their own where its options are
  const add = own.filter((o) => !entryOf(given, o.split(':')[0]));
  let object = text.slice(open, close);
  if (!object.slice(1, -1).trim()) object = objectOf(add);
  else if (add.length) {
    const gap = /^\{\s*?(\r?\n[ \t]*)(?=\S)/.exec(object)?.[1] ?? ' ';
    object = `{${add.map((o) => `${gap}${o},`).join('')}${object.slice(1).replace(/^(?=\S)/, ' ')}`;
  }
  return replaced(text, code, entries, entry, [open, close], `withFortran(${object})`);
}

/**
 * The docs collection: the page schema and the MDX options, their imports, and those of the maths plugins (`math`),
 * which Add maths and graphs adds after the package's. The options are the collection's own, or else defineConfig's.
 * `only`: what to read the file for, 'schema' or 'options', when two files have them.
 */
function collectionEdits(text, options, only) {
  const code = codeOf(text);
  const schemaDone = only === 'options' || /\bfortranPageSchema\s*\(/.test(code);
  const optionsDone = only === 'schema' || /\bwithFortran\s*\(/.test(code);
  if (schemaDone && optionsDone) return { imports: [], math: [], body: [] };
  const { place, entries } = docsOf(text, code);
  const indent = indentOf(text, entries, '    ');
  // the schema: the one there wrapped, or a line that sets it
  const added = !schemaDone && !maySet(entries, 'schema', text);
  const schemaLines = schemaDone ? [] : added ? [{ op: '+', text: `${indent}schema: fortranPageSchema(pageSchema),` }]
    : schemaEdit(text, code, entries)
      ?? [{ op: 'note', text: "wrap the docs collection's schema in fortranPageSchema(…)" }];
  // the MDX options: those there given to withFortran, or a line that sets them; where init cannot replace theirs, the
  // note alone, as a second mdxOptions would take the place of the first
  const global = !optionsDone && (only === 'options' || fromConfig(text, text));
  const own = fortranOptions(options);
  const given = `withFortran(${objectOf(['…those options', ...own])})`;
  const theirs = !!entryOf(entries, 'mdxOptions');
  const who = global ? 'defineConfig' : theirs ? 'the docs collection'
    : maySet(entries, 'mdxOptions', text) ? 'this file' : null;
  const optionLines = optionsDone ? [] : presetEdit(text, code, global ? configOf(text) : entries, own, global) ?? [who
    ? { op: 'note', text: `${who} sets mdxOptions already: give withFortran the options it sets, as in `
      + `${theirs ? `applyMdxPreset(${given})` : given}, which adds its own to them` }
    : { op: '+', text: `${indent}mdxOptions: applyMdxPreset(withFortran(${objectOf(own)})),` }];
  const imports = [
    optionsDone || (who && !theirs) ? null : importOf(code, ['applyMdxPreset'], 'fumadocs-mdx/config'),
    added && text ? importOf(code, ['pageSchema'], 'fumadocs-core/source/schema') : null,
    importOf(code, [...(schemaDone ? [] : ['fortranPageSchema']), ...(optionsDone ? [] : ['withFortran'])],
      'fumadocs-fortran/mdx'),
  ].filter(Boolean);
  const math = [];
  if (!optionsDone && options.math) {
    if (!has(code, 'remarkMath')) math.push({ op: '+', text: "import remarkMath from 'remark-math';" });
    if (!has(code, 'rehypeKatex')) math.push({ op: '+', text: "import rehypeKatex from 'rehype-katex';" });
  }
  // in the order of the file; a mdxOptions to add goes before a schema on whose line another option goes on, or ends
  // without a comma
  const [schema, preset] = ['schema', 'mdxOptions'].map((name) => entryOf(entries, name));
  const after = schema ? /^.*/.exec(code.slice(schema.end))[0] : '';
  const shared = /^\s*,\s*\S/.test(after)
    && !entries.some((e) => e.at > schema.at && after.slice(e.end - schema.end).trim() === ',');
  const lines = global ? schemaLines : (preset ? preset.at < schema?.at : shared)
    ? [...optionLines, ...schemaLines] : [...schemaLines, ...optionLines];
  return { imports, math, body: [...(lines.length ? [{ op: '@', text: place }, ...lines] : []),
    ...(global ? [{ op: '@', text: 'defineConfig({ … })' }, ...optionLines] : [])] };
}

/** The loader's plugin, and its import. */
function loaderEdits(text) {
  const code = codeOf(text);
  if (/\bfortranPlugin\s*\(/.test(code)) return { imports: [], body: [] };
  const imports = [importOf(code, ['fortranPlugin'], 'fumadocs-fortran/source')].filter(Boolean);
  const { place, entries } = loaderOf(code);
  const plugins = entryOf(entries, 'plugins');
  // a list on one line, with the plugin after its own; a note for one in another form, or where the file does not tell
  const [from, to] = [plugins?.value, plugins?.end];
  const list = code[from] === '[' && endOf(code, from + 1) === to - 1 ? text.slice(from + 1, to - 1) : null;
  const given = `[${[list?.trim().replace(/,$/, ''), 'fortranPlugin()'].filter(Boolean).join(', ')}]`;
  const lines = (!tells(entries, 'plugins') || list?.includes('\n') ? null
    : !plugins ? [{ op: '+', text: `${indentOf(text, entries, '  ')}plugins: ${given},` }]
      : list !== null && replaced(text, code, entries, plugins, [from, to], given))
    || [{ op: 'note', text: "add fortranPlugin() to the loader's plugins" }];
  return { imports, body: [{ op: '@', text: place }, ...lines] };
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
  // beside the macro API, source.config.ts can have the MDX options
  const configText = site.sourceConfig === site.mdxFile ? null : read(site.sourceConfig);
  const apart = configText !== null && fromConfig(mdxText ?? '', configText);
  const collection = collectionEdits(mdxText ?? '', options, apart ? 'schema' : undefined);
  const about = `the docs collection's page schema${apart ? '' : ' and MDX options'}`;
  const loaderText = read(site.loaderFile);
  const loader = loaderEdits(loaderText ?? '');
  if (mdxFile === loaderFile) {
    add(mdxFile, `${about}, and the loader's plugin`, mdxText, [...collection.imports, ...loader.imports,
      ...collection.math, ...collection.body, ...loader.body]);
  } else {
    add(mdxFile, about, mdxText, [...collection.imports, ...collection.math, ...collection.body]);
    add(loaderFile, "the loader's plugin", loaderText, [...loader.imports, ...loader.body]);
  }
  if (apart) {
    const { imports, math, body } = collectionEdits(configText, options, 'options');
    add(site.sourceConfig, 'the MDX options of all collections', configText, [...imports, ...math, ...body]);
  }
  const components = read(site.files.components);
  add(site.files.components, "the components, after Fumadocs' own", components,
    componentEdits(uncommented(components ?? ''), options));
  const css = read(site.files.css);
  add(site.files.css, "the stylesheet, after Fumadocs' own", css,
    // without its comments, which a glob in a string opens none of, as in @source '../dist/*.js'
    cssEdits((css ?? '').replace(/(["']).*?\1|\/\*[^]*?\*\//g, (s) => (s[0] === '/' ? '' : s))));
  if (options.math) {
    const layout = read(site.files.layout);
    add(site.files.layout, "KaTeX's stylesheet, before the site's own", layout,
      layoutEdits(uncommented(layout ?? '')));
  }
  return edits;
}
