// The edits Get started makes to a Fumadocs site, which init prints and does not make (SPEC §2.4): the docs
// collection's page schema and MDX options (fortranPageSchema, withFortran with maths and graphs as the site's packages
// allow), the loader's plugin (fortranPlugin), the components (fortranComponents, and Mermaid with the graphs), the
// package's stylesheet, and KaTeX's with maths; and in a TanStack Start site a filter for the prerendering. Each piece
// is read against the site's file: a piece the file has is done, and a line Get started changes is shown as it is there
// and as it becomes.

import path from 'node:path';
import {
  codeOf, configOf, docsOf, endOf, entriesOf, entryOf, givenTo, hasValue, loaderOf, sets, uncommented, untyped,
} from './code.js';
import { compareVersions, readFile } from './detect.js';

/**
 * One file's edits. `lines`: `{ op, text }`, where `op` is `+` (a line to add), `-` (a line there that the next `+`
 * lines take the place of), `@` (where in the file) or `note`.
 * @typedef {object} SiteEdit
 * @property {string|null} file relative to the site; null for the docs collection's, where init does not find it
 * @property {string} about what the edits give
 * @property {boolean} done the file has them all
 * @property {boolean} missing the site has no such file: the lines are those of Fumadocs' template
 * @property {Array<{ op: '+'|'-'|'@'|'note', text: string }>} lines
 */

const has = (text, name) => new RegExp(`\\b${name}\\b`).test(text);
const note = (text) => ({ op: 'note', text });

/** An import of the names that a file's code lacks from a module, or null when it has them all. */
function importOf(code, names, from) {
  const need = names.filter((n) => !hasValue(code, n));
  return need.length ? { op: '+', text: `import { ${need.join(', ')} } from '${from}';` } : null;
}

/** The options withFortran is given: maths with the site's remark-math and rehype-katex, graphs with its pele. */
const fortranOptions = ({ math, graphs }) => [math ? 'math: { remarkMath, rehypeKatex }' : null,
  graphs ? 'graphs: true' : null].filter(Boolean);

const keyOf = (option) => option.split(':')[0];
const objectOf = (options) => (options.length ? `{ ${options.join(', ')} }` : '');

/** The plugins that give a site's pages what such an option does, in the site's own lists. */
const PLUGINS = { math: ['remarkMath', 'rehypeKatex'], graphs: ['remarkMdxMermaid'] };

/**
 * Whether the docs take their MDX options from defineConfig(), which has them for the collections that set none: the
 * docs collection, as docsOf gives it, is one of these, and `config`, as configOf gives it, sets them, or may.
 */
const fromConfig = (docs, config) => sets(docs.options, 'mdxOptions') === false
  && sets(config.options, 'mdxOptions') !== false;

/** What the files of a site, as readSite gives it, have for the docs: `docs`, their collection, and `config`. */
function docsIn(site) {
  const read = (file) => (file && readFile(path.join(site.dir, file))) ?? '';
  const { reads } = loaderOf(codeOf(read(site.loaderFile)));
  return { docs: docsOf(read(site.mdxFile), reads, site.mdxFile === site.loaderFile),
    config: configOf(read(site.sourceConfig)) };
}

/** Whether the MDX options that the docs take in a site, as readSite gives it, name `name`; false if no file tells. */
export function docsName(site, name) {
  const { docs, config } = docsIn(site);
  return !!(fromConfig(docs, config) ? config : docs).uses('mdxOptions', name)?.length;
}

/**
 * Whether the site has the call of an edit already: in the option `key` of `own`, as docsOf, configOf or loaderOf gives
 * it, or where that does not tell the option, anywhere in what it is read from; what a blog has beside it is not that.
 */
const isDone = (own, key, call) => (own.uses(key, call) ?? own.names(call)).length > 0;

/**
 * What the docs' withFortran lacks of the options `own`, as one from before the site had its maths and graphs does:
 * `lacks`, those that not all of its `calls` set, and that no plugins of the site's own stand for; and `told`, whether
 * the file tells that. `docs`: what sets the docs' mdxOptions, as docsOf or configOf gives it.
 */
function lackedOf(docs, code, own) {
  const uses = (name) => docs.uses('mdxOptions', name);
  const calls = givenTo(code, 'withFortran', uses('withFortran') ?? docs.names('withFortran'));
  // the site's own is a plugin that stands elsewhere than in such an option of one of the calls, or, where the file does
  // not tell that option, than in the call
  const isTheirs = (key, name) => {
    const inCalls = calls.flatMap((c) => c.uses(key, name) ?? c.names(name));
    return uses(name)?.some((at) => !inCalls.includes(at));
  };
  const lacks = own.filter((o) => !PLUGINS[keyOf(o)].every((name) => isTheirs(keyOf(o), name))
    && !(calls.length && calls.every(({ options }) => entryOf(options, keyOf(o)))));
  const told = !!uses('withFortran') && calls.length > 0
    && calls.every(({ options }) => lacks.every((o) => sets(options, keyOf(o)) !== null));
  return { calls, lacks, told };
}

/** The indentation of a line to add to an object: that of its first option, on a line of its own, or else `none`. */
const indentOf = (text, [first], none) =>
  /(?:^|\n)([ \t]+)$/.exec(text.slice(0, first?.by ?? first?.at ?? 0))?.[1] ?? none;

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
 * An object as the site's file has it, or '' for none, with those of the options `own` first that it lacks, on lines of
 * their own where its own are. `given`: its options, as entriesOf lists them.
 */
function withOwn(object, given, own) {
  const add = own.filter((o) => !entryOf(given, keyOf(o)));
  if (!object.slice(1, -1).trim()) return objectOf(add);
  const gap = /^\{\s*?(\r?\n[ \t]*)(?=\S)/.exec(object)?.[1] ?? ' ';
  return add.length ? `{${add.map((o) => `${gap}${o},`).join('')}${object.slice(1).replace(/^(?=\S)/, ' ')}` : object;
}

/**
 * The mdxOptions among some `entries` with the options it has given to withFortran, `own` first in them: those of
 * applyMdxPreset({ … }) or applyMdxPreset() in a collection; `{ … }` itself in defineConfig (`global`), which applies
 * Fumadocs' preset to it. Null where there is none, or one in another form.
 */
function presetEdit(text, code, entries, own, global) {
  const entry = entryOf(entries, 'mdxOptions');
  const call = entry && (global ? [''] : /^applyMdxPreset\s*\(\s*/.exec(untyped(code).slice(entry.value, entry.end)));
  if (!call) return null;
  const open = entry.value + call[0].length;
  const close = code[open] === '{' ? endOf(code, open + 1) + 1 : open;
  const given = entriesOf(code, [open, close]);
  const rest = code.slice(close, entry.end);
  if (!given || !(global ? close > open && !rest : /^\s*,?\s*\)$/.test(rest))) return null;
  const object = withOwn(text.slice(open, close), given, own);
  return replaced(text, code, entries, entry, [open, close], `withFortran(${object})`);
}

/**
 * What gives the docs' withFortran the options that it lacks, as lackedOf finds them: the mdxOptions among some
 * `entries` with these in its call, or a note for more calls than one, for a call elsewhere, as in a constant, and for
 * one that is given something else than an object of its own.
 */
function callEdit(text, code, entries, { calls, lacks, told }) {
  if (!lacks.length) return [];
  const own = objectOf(lacks);
  if (!told) return [note(`init cannot tell withFortran's options from this file: give it ${own} unless it has them`)];
  const entry = entryOf(entries, 'mdxOptions');
  const { range: [from, to], options } = calls[0];
  const open = from + 1 + /^\s*/.exec(code.slice(from + 1))[0].length;
  const close = code[open] === '{' ? endOf(code, open + 1) + 1 : open;
  const alone = calls.length === 1 && from > entry.at && to <= entry.end && /^\s*,?\s*\)$/.test(code.slice(close, to));
  const object = withOwn(text.slice(open, close), options, lacks);
  return (alone && replaced(text, code, entries, entry, [open, close], object))
    || [note(`give withFortran ${own} beside the options it has`)];
}

/**
 * The docs collection, `docs` as docsOf gives it: the page schema and the MDX options, their imports, and those of the
 * maths plugins (`math`), which Add maths and graphs adds after the package's. The options are the collection's own, or
 * else those of `config`, as configOf gives it. `only`: what to read the file for, 'schema' or 'options', when two
 * files have them.
 */
function collectionEdits(text, options, { docs, config, only }) {
  const code = codeOf(text);
  const global = fromConfig(docs, config);
  const own = fortranOptions(options);
  const schemaDone = only === 'options' || isDone(docs, 'schema', 'fortranPageSchema');
  const optionsDone = only === 'schema' || isDone(global ? config : docs, 'mdxOptions', 'withFortran');
  const lacked = lackedOf(global ? config : docs, code, only === 'schema' ? [] : own);
  if (schemaDone && optionsDone && !lacked.lacks.length) return { imports: [], math: [], body: [] };
  const { place, options: entries } = docs;
  const add = (line) => [{ op: '+', text: `${indentOf(text, entries, '    ')}${line},` }];
  const unsure = (whose, key, how, other) => [note(`init cannot tell ${whose} ${key} from this file: ${how}; `
    + `if it sets none, ${other}`)];
  // the schema: the one there wrapped, or a line that sets it
  const schemaSet = sets(entries, 'schema');
  const schemaLine = 'schema: fortranPageSchema(pageSchema)';
  const schemaLines = schemaDone ? [] : schemaSet
    ? schemaEdit(text, code, entries) ?? [note("wrap the docs collection's schema in fortranPageSchema(…)")]
    : schemaSet === false ? add(schemaLine)
      : unsure("the docs collection's", 'schema', 'wrap it in fortranPageSchema(…)', `add ${schemaLine}`);
  // the MDX options: those there given to withFortran, or a line that sets them; where init cannot replace theirs, the
  // note alone, as a second mdxOptions would take the place of the first
  const theirs = global ? config.options : entries;
  const optionsSet = sets(theirs, 'mdxOptions');
  const given = (list) => (global ? '' : 'applyMdxPreset(') + `withFortran(${objectOf(list)})` + (global ? '' : ')');
  const how = `give withFortran the options it sets, as in ${given(['…those options', ...own])}`;
  const who = global ? 'defineConfig' : 'the docs collection';
  const optionsLine = `mdxOptions: ${given(own)}`;
  const elsewhere = !global && sets(config.options, 'mdxOptions') !== false;
  const optionLines = optionsDone ? callEdit(text, code, theirs, lacked) : optionsSet
    ? presetEdit(text, code, theirs, own, global)
      ?? [note(`${who} sets mdxOptions already: ${how}, which adds its own to them`)]
    : optionsSet === false ? add(optionsLine)
      : unsure(`${who}'s`, 'mdxOptions', how, elsewhere ? "give it defineConfig's" : `add ${optionsLine}`);
  const imports = [
    optionsDone || global ? null : importOf(code, ['applyMdxPreset'], 'fumadocs-mdx/config'),
    schemaDone || schemaSet || !text ? null : importOf(code, ['pageSchema'], 'fumadocs-core/source/schema'),
    importOf(code, [...(schemaDone ? [] : ['fortranPageSchema']), ...(optionsDone ? [] : ['withFortran'])],
      'fumadocs-fortran/mdx'),
  ].filter(Boolean);
  const math = [];
  if (options.math && (!optionsDone || (lacked.told && lacked.lacks.some((o) => keyOf(o) === 'math')))) {
    if (!hasValue(code, 'remarkMath')) math.push({ op: '+', text: "import remarkMath from 'remark-math';" });
    if (!hasValue(code, 'rehypeKatex')) math.push({ op: '+', text: "import rehypeKatex from 'rehype-katex';" });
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
    ...(global && optionLines.length ? [{ op: '@', text: 'defineConfig({ … })' }, ...optionLines] : [])] };
}

/** The loader's plugin, and its import. */
function loaderEdits(text) {
  const code = codeOf(text);
  const loader = loaderOf(code);
  if (isDone(loader, 'plugins', 'fortranPlugin')) return { imports: [], body: [] };
  const imports = [importOf(code, ['fortranPlugin'], 'fumadocs-fortran/source')].filter(Boolean);
  const { place, options: entries } = loader;
  const plugins = entryOf(entries, 'plugins');
  // a list on one line, with the plugin after its own; a note for one in another form, or where the file does not tell
  const [from, to] = [plugins?.value, plugins?.end];
  const list = code[from] === '[' && endOf(code, from + 1) === to - 1 ? text.slice(from + 1, to - 1) : null;
  const given = `[${[list?.trim().replace(/,$/, ''), 'fortranPlugin()'].filter(Boolean).join(', ')}]`;
  const lines = (sets(entries, 'plugins') === null || list?.includes('\n') ? null
    : !plugins ? [{ op: '+', text: `${indentOf(text, entries, '  ')}plugins: ${given},` }]
      : list !== null && replaced(text, code, entries, plugins, [from, to], given))
    || [note("add fortranPlugin() to the loader's plugins")];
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
  const own = /^import\s+['"](?:\.{1,2}|@)\/[^'"\n]*\.css['"];?[ \t]*$/m.exec(text);
  return [...(own ? [{ op: '@', text: `before ${own[0].trim()}` }] : []),
    { op: '+', text: "import 'katex/dist/katex.css';" }];
}

/**
 * A filter for TanStack Start's prerendering, or null for a site that prerenders no pages. It takes each link to an
 * entry for a page of its own, and writes the entry's page again for it, while it answers another such link from the
 * same file: that can end up empty.
 */
function prerenderEdits(text) {
  const code = codeOf(text);
  const { options } = configOf(text, 'tanstackStart');
  const [own, spa] = ['prerender', 'spa'].map((name) => sets(options, name));
  if (own === false && spa === false) return null;
  const filter = "filter: ({ path }) => !path.includes('#')";
  const entry = entryOf(options, 'prerender');
  const given = entry && code[entry.value] === '{' ? entriesOf(code, [entry.value, entry.end]) : null;
  const theirs = entryOf(given, 'filter');
  if (theirs) {
    return text.slice(theirs.at, theirs.end).includes('#') ? []
      : [note("have prerender's filter leave out a path with a #: !path.includes('#')")];
  }
  if (own && sets(given, 'filter') === false) {
    return [{ op: '@', text: 'tanstackStart({ prerender: { … } })' },
      { op: '+', text: `${indentOf(text, given, '        ')}${filter},` }];
  }
  if (own === false && spa) {
    return [{ op: '@', text: 'tanstackStart({ … })' },
      { op: '+', text: `${indentOf(text, options, '      ')}prerender: { ${filter} },` }];
  }
  return [note(`init cannot tell tanstackStart's prerender from this file: give it ${filter} unless it has one`)];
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

  // the docs collection, in source.config.ts, or with the macro API in lib/source.ts or a module that it imports, and
  // the loader, in lib/source.ts; a site where these are not found gets the lines of the template's files, which are
  // both in lib/source.ts from Fumadocs MDX 16 on, that has the macro API alone
  const loaderFile = site.loaderFile ?? 'lib/source.ts';
  const { version } = site.packages['fumadocs-mdx'];
  const mdxFile = site.mdxFile ?? (site.loaderFile ? null
    : version && compareVersions(version, '16.0.0') < 0 ? 'source.config.ts' : loaderFile);
  const mdxText = read(site.mdxFile);
  // beside the macro API, source.config.ts can have the MDX options
  const configText = site.sourceConfig === site.mdxFile ? null : read(site.sourceConfig);
  const { docs, config } = docsIn(site);
  const apart = configText !== null && fromConfig(docs, config);
  const collection = collectionEdits(mdxText ?? '', options, { docs, config, only: apart ? 'schema' : undefined });
  const about = `the docs collection${mdxFile ? "'s" : ', in a file that init does not find: its'} page schema${
    apart ? '' : ' and MDX options'}`;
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
    const { imports, math, body } = collectionEdits(configText, options, { docs, config, only: 'options' });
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
  const start = read(site.startConfig);
  const prerender = start && prerenderEdits(start);
  if (prerender) {
    add(site.startConfig, 'a filter for the prerendering, which can leave a page empty without it', start, prerender);
  }
  return edits;
}
