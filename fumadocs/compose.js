// What fumadocs-fortran/mdx does, without fumadocs-core: mdx.js gives it fumadocs-core's plugins and defaults, and the
// tests give it stand-ins. Not an entry point of the package.

import path from 'node:path';
import { fortranRehypeCode, transformerFortranLinks } from '../shiki/index.js';
import { isFortran, SHIKI_ENGINES } from '../shiki/syntax.js';
import { katexMacros } from '../src/docs/math.js';
import { remarkFortran } from '../remark/index.js';
import { readInventory } from '../remark/inventory.js';

// The elements of the generated pages' components (FortranArg, FortranBadge, FortranRef, …), whose search records
// take their text rather than their tags
const FORTRAN_ELEMENT = /^Fortran[A-Z]/;
// fumadocs-core's default for the elements a static page's records keep as tags, for a version that does not export
// it as remarkStructureDefaultOptions.filterElement
const STATIC_TAGS = /^(File|TypeTable|Callout|Card)$/;

/** The search levels of a page, richest first: its front matter's `fortran.search`, or withFortran's `search`. */
export const SEARCH_LEVELS = ['full', 'arguments', 'entities'];

const pluginOf = (entry) => (Array.isArray(entry) ? entry[0] : entry);
const hasPlugin = (list, plugin) => Array.isArray(list) && list.some((entry) => pluginOf(entry) === plugin);
const usable = (p) => typeof p === 'function' || (Array.isArray(p) && typeof p[0] === 'function');

/**
 * The MDX options of withFortran: `options` as fumadocs-mdx's applyMdxPreset takes them, with `math`, `graphs`,
 * `grammars`, `search`, `api` and `codeLinks`, and `plugins`, from fumadocs-core/mdx-plugins: { rehypeCode,
 * rehypeCodeDefaultOptions, remarkMdxMermaid, remarkStructure, remarkStructureDefaultOptions }.
 */
export function composeMdx(options = {}, plugins = {}) {
  if (!options || typeof options !== 'object') throw new TypeError('withFortran: options must be an object');
  const { math, graphs, grammars, search, api, codeLinks, ...rest } = options;
  if (search !== undefined && !SEARCH_LEVELS.includes(search)) {
    throw new TypeError("withFortran: search must be 'full', 'arguments' or 'entities'");
  }
  if (api !== undefined && !(typeof api === 'string' && api)
    && !(Array.isArray(api) && api.every((f) => typeof f === 'string' && f))) {
    throw new TypeError('withFortran: api must be a folder or a list of folders, those generate wrote');
  }
  if (codeLinks !== undefined && typeof codeLinks !== 'boolean') {
    throw new TypeError('withFortran: codeLinks must be true or false');
  }
  const minimal = rest.preset === 'minimal';
  if (codeLinks && (minimal || rest.rehypeCodeOptions === false)) {
    const why = minimal ? "preset 'minimal' leaves out" : 'rehypeCodeOptions: false turns off';
    throw new TypeError(`withFortran: codeLinks needs fumadocs' code blocks, which ${why}; add transformerFortranLinks `
      + '(fumadocs-fortran/shiki) to the transformers of your own rehypeCode instead');
  }
  const out = { ...rest };

  // remark: maths ($…$, $$…$$) and graphs (```mermaid to <Mermaid chart="…" />), unless the list has them already
  const remark = [];
  let katex = null;
  if (math) {
    const { remarkMath, rehypeKatex } = math;
    if (!usable(remarkMath) || !usable(rehypeKatex)) {
      throw new TypeError('withFortran: math needs { remarkMath, rehypeKatex }, the default exports of remark-math and '
        + 'rehype-katex');
    }
    remark.push(remarkMath);
    // a copy of the macros, as KaTeX adds a page's \gdef to the object it is given; the site's own macros win
    const [plugin, own = {}] = Array.isArray(rehypeKatex) ? rehypeKatex : [rehypeKatex];
    katex = [plugin, { ...own, macros: { ...katexMacros, ...own.macros } }];
  }
  if (graphs) {
    if (typeof plugins.remarkMdxMermaid !== 'function') {
      throw new Error('withFortran: fumadocs-core has no remarkMdxMermaid');
    }
    remark.push(plugins.remarkMdxMermaid);
  }
  if (remark.length) out.remarkPlugins = addRemark(rest.remarkPlugins, remark, plugins, minimal);
  if (katex) out.rehypePlugins = addKatex(rest.rehypePlugins, katex, plugins, minimal);
  if (minimal) return firstFortran(out, api, plugins, true);

  // Fortran code blocks: the grammars and the transformers, on fumadocs' options, as rehypeCode merges the ones it is
  // given over its defaults and would otherwise lose its own transformers; with codeLinks, the links' transformer after
  // them, and the remark plugin it needs; and the remark plugin of the blocks' languages
  if (rest.rehypeCodeOptions !== false) {
    // fumadocs 16 highlights with Shiki, and its defaults name one of Shiki's engines. 17 highlights with Highlights,
    // on which a TextMate grammar stops the build, and its defaults name none. So the grammars go in only where one of
    // Shiki's is named. The site's own options count for nothing here, as they may still hold the `engine` of a 16
    const defaults = plugins.rehypeCodeDefaultOptions ?? {};
    const highlighter = SHIKI_ENGINES.has(defaults.engine) ? 'shiki' : 'highlights';
    const code = fortranRehypeCode({ ...defaults, ...rest.rehypeCodeOptions }, { ...grammars, highlighter });
    out.rehypeCodeOptions = code;
    if (codeLinks) {
      const folders = (api === undefined ? [] : [api].flat()).map((folder) => path.resolve(folder));
      const links = transformerFortranLinks({
        inventories: () => folders.map(readInventory),
        routines: routineLink,
        fixedLineLength: grammars?.fixedLineLength,
      });
      out.rehypeCodeOptions = { ...code, transformers: [...code.transformers, links] };
      out.remarkPlugins = addRemark(out.remarkPlugins, [[remarkFortranCodeLinks, { api: folders }]], plugins, false);
    }
    out.remarkPlugins = addLast(out.remarkPlugins, [remarkFortranFences], plugins);
  }
  // search: the components' text in the records, not their tags; the other elements as the site's filter, or
  // fumadocs' default, has them; and the records of the components by each page's search level
  if (rest.remarkStructureOptions !== false) {
    const own = rest.remarkStructureOptions ?? {};
    const keep = own.filterElement ?? plugins.remarkStructureDefaultOptions?.filterElement
      ?? ((node) => STATIC_TAGS.test(node.name ?? ''));
    out.remarkStructureOptions = {
      ...own,
      filterElement: (node) => !FORTRAN_ELEMENT.test(node.name ?? '') && keep(node),
    };
    out.remarkPlugins = addLast(out.remarkPlugins, [remarkFortranSearch, { level: search ?? 'full' }], plugins);
  }
  return firstFortran(out, api, plugins, false);
}

/**
 * The options with remarkFortran (fumadocs-fortran/remark) first among the remark plugins, after fumadocs-mdx's
 * remarkInclude and before remarkHeading, remarkImage and remark-structure, which must see the headings, images and
 * text it puts in, and before the site's own plugins, which must see its code blocks: withFortran's, from `api`, or the
 * site's own in its remarkPlugins, a list or a function form, moved there, with `api` for its folders unless it names
 * its own. A list becomes a function form, which places the rest of it where applyMdxPreset places a list, before
 * remarkStructure (before the export of valueToExport without remarkStructure). With preset 'minimal', a list, with
 * remarkFortran first.
 */
function firstFortran(out, api, plugins, minimal) {
  const own = out.remarkPlugins;
  const entry = api === undefined ? undefined : [remarkFortran, { api }];
  if (typeof own === 'function') {
    if (minimal) throw new TypeError("withFortran: with preset 'minimal', remarkPlugins must be a list");
    return {
      ...out,
      remarkPlugins: (fumadocs) => {
        const made = own(fumadocs);
        if (!Array.isArray(made)) return made;
        const { first, rest } = takePlugin(made, remarkFortran, 'aliases', entry);
        return [...first, ...rest];
      },
    };
  }
  const list = own ?? [];
  if (!Array.isArray(list)) throw new TypeError('withFortran: remarkPlugins must be a list or a function');
  const { first, rest } = takePlugin(list, remarkFortran, 'aliases', entry);
  if (!first.length) return out;
  if (minimal) return { ...out, remarkPlugins: [...first, ...rest] };
  // fumadocs-mdx leaves the false entries of a list out, as conditions make them, but not those a function gives
  const theirs = rest.filter(Boolean);
  const exported = Array.isArray(out.valueToExport) && out.valueToExport.length > 0;
  return {
    ...out,
    remarkPlugins: (fumadocs) => {
      let at = fumadocs.findIndex((e) => pluginOf(e) === plugins.remarkStructure);
      if (at < 0) at = exported ? fumadocs.length - 1 : fumadocs.length;
      return [...first, ...fumadocs.slice(0, at), ...theirs, ...fumadocs.slice(at)];
    },
  };
}

/**
 * One plugin's entries in a list as a list of one, `first`: its options over those of `entry`, withFortran's own, and
 * its `key`, an object among them, over the entry's. The options of two in the list go together likewise, the later
 * one's over the earlier one's. `first` is empty where neither has the plugin; `rest` is the list without it.
 */
function takePlugin(list, plugin, key, entry) {
  const theirs = list.filter((e) => pluginOf(e) === plugin);
  if (!entry && !theirs.length) return { first: [], rest: list };
  const given = [entry, ...theirs].map((e) => (Array.isArray(e) ? e[1] : undefined));
  const options = Object.assign({}, ...given);
  const all = given.map((o) => o?.[key]).filter(Boolean);
  if (all.length && all.every(isObject)) options[key] = Object.assign({}, ...all);
  return { first: [[plugin, options]], rest: list.filter((e) => pluginOf(e) !== plugin) };
}

/**
 * The remark plugins with one of withFortran's, that of the blocks' languages or of the search levels, right before
 * remark-structure, after the site's own plugins and those added before: at the end of a list, which applyMdxPreset
 * places before remarkStructure, and into what a function form makes of fumadocs' list.
 */
function addLast(own, entry, plugins) {
  if (typeof own === 'function') {
    return (list) => {
      const made = own(list);
      if (!Array.isArray(made) || hasPlugin(made, entry[0])) return made;
      const at = made.findIndex((item) => pluginOf(item) === plugins.remarkStructure);
      return at < 0 ? [...made, entry] : [...made.slice(0, at), entry, ...made.slice(at)];
    };
  }
  const list = own ?? [];
  if (!Array.isArray(list)) throw new TypeError('withFortran: remarkPlugins must be a list or a function');
  return hasPlugin(list, entry[0]) ? list : [...list, entry];
}

/**
 * The remark plugins with `extra` added, those the list has left out: after the site's own, as applyMdxPreset places
 * a list, which comes before remarkStructure; into the list a function form is given, before remarkStructure.
 */
function addRemark(own, extra, plugins, minimal) {
  if (typeof own === 'function') {
    if (minimal) throw new TypeError("withFortran: with preset 'minimal', remarkPlugins must be a list");
    return (list) => {
      const add = extra.filter((p) => !hasPlugin(list, pluginOf(p)));
      const at = list.findIndex((entry) => pluginOf(entry) === plugins.remarkStructure);
      return own(at < 0 ? [...list, ...add] : [...list.slice(0, at), ...add, ...list.slice(at)]);
    };
  }
  const list = own ?? [];
  if (!Array.isArray(list)) throw new TypeError('withFortran: remarkPlugins must be a list or a function');
  return [...list, ...extra.filter((p) => !hasPlugin(list, pluginOf(p)))];
}

/**
 * The rehype plugins with rehype-katex before rehypeCode, so that a maths block is set by KaTeX rather than highlighted
 * as code. With a list of the site's own it goes first, and the list where applyMdxPreset would place it, after
 * rehypeCode. A function form gets fumadocs' list, and KaTeX goes into what it makes: right before rehypeCode, or first
 * without it. A rehype-katex of the site's own is that one, its options over those of `math` and katexMacros under its
 * macros; one that a function puts further ahead stays there.
 */
function addKatex(own, katex, plugins, minimal) {
  const [plugin] = katex;
  const isCode = (entry) => pluginOf(entry) === plugins.rehypeCode;
  if (typeof own === 'function') {
    if (minimal) throw new TypeError("withFortran: with preset 'minimal', rehypePlugins must be a list");
    return (fumadocs) => {
      const made = own(fumadocs);
      if (!Array.isArray(made)) return made;
      const { first, rest } = takePlugin(made, plugin, 'macros', katex);
      const places = [made.findIndex((entry) => pluginOf(entry) === plugin), rest.findIndex(isCode)];
      const [at = 0] = places.filter((i) => i >= 0).sort((a, b) => a - b);
      return [...rest.slice(0, at), ...first, ...rest.slice(at)];
    };
  }
  const list = own ?? [];
  if (!Array.isArray(list)) throw new TypeError('withFortran: rehypePlugins must be a list or a function');
  const { first, rest } = takePlugin(list, plugin, 'macros', katex);
  if (minimal) return [...first, ...rest];
  return (fumadocs) => {
    const at = fumadocs.findIndex(isCode) + 1;
    return [...first, ...fumadocs.slice(0, at), ...rest.filter(Boolean), ...fumadocs.slice(at)];
  };
}

// ---------------------------------------------------------------- the languages of code blocks

/**
 * The remark plugin of the code blocks' languages, after the site's plugins: it writes a Fortran block's in lower case.
 * <include>./solver.F90</include> names its block after the file's extension, and fumadocs' rehypeCode stops the build
 * on F90 in 16, and on FYPP in 17.
 */
export function remarkFortranFences() {
  return function visit(node) {
    if (node.type === 'code' && isFortran(node.lang)) node.lang = node.lang.toLowerCase();
    for (const child of node.children ?? []) visit(child);
  };
}

// ---------------------------------------------------------------- links in code blocks

// The HPC registry's lookup for codeLinks (src/emit/library.js), imported when a page with a Fortran code block is
// first compiled. Its specifier is kept from bundlers: a site's own bundle imports this module, through the file that
// calls withFortran, but never runs these plugins, and has no use for the registry's files.
const LIBRARY = '../src/emit/library.js';
let library = null;
let loading = null;
const loadLibrary = () => {
  loading ??= import(/* webpackIgnore: true */ /* turbopackIgnore: true */ /* @vite-ignore */ LIBRARY).then((m) => {
    library = m;
  }, () => {});
  return loading;
};

/**
 * A library routine's link in a code block, from the HPC registry: a procedure of BLAS, LAPACK, ScaLAPACK, MPI, OpenMP
 * or OpenACC (no intrinsic), at the page its card links to by default, titled as the card is (`subroutine dgesv
 * (LAPACK)`); none for a function a CALL statement names. Null until remarkFortranCodeLinks has loaded the registry.
 */
function routineLink(name, { call }) {
  const card = library?.routineCard(name, { intrinsic: false, called: call });
  return card?.href ? { href: card.href, title: card.title } : null;
}

// fumadocs' inline code with a language, `x = 1{:fortran}`
const INLINE_LANG = /\{:([\w-]+)\}$/;

/** Whether a tree has a Fortran code block, or inline code marked as Fortran. */
function hasFortranCode(node) {
  if (node.type === 'code') return isFortran(node.lang);
  if (node.type === 'inlineCode') return isFortran(INLINE_LANG.exec(node.value ?? '')?.[1]);
  return (node.children ?? []).some(hasFortranCode);
}

/**
 * The remark plugin of withFortran's codeLinks, before fumadocs' code blocks: on a page with Fortran code, it waits for
 * the registry's lookup (loadLibrary) and makes the page depend on the manifests of `api` (absolute folders), so that
 * a reference generated again gives the page its new links.
 */
export function remarkFortranCodeLinks({ api = [] } = {}) {
  return async (tree, file) => {
    if (!hasFortranCode(tree)) return;
    await loadLibrary();
    const compiler = file?.data?._compiler;
    if (typeof compiler?.addDependency !== 'function') return;
    for (const folder of api) {
      const inventory = readInventory(folder);
      if (inventory.exists) compiler.addDependency(inventory.manifest);
    }
  };
}

// ---------------------------------------------------------------- the search levels

// The components that give search no records at any level: an index page's table, source blocks and graphs
const NO_RECORDS = new Set(['FortranIndex', 'FortranSource', 'FortranGraph']);
const isElement = (node) => node.type === 'mdxJsxFlowElement' || node.type === 'mdxJsxTextElement';

/**
 * The remark plugin of the search levels, which withFortran places after the site's plugins and right before
 * remark-structure. A page's level is its front matter's `fortran.search` (fumadocs-mdx sets file.data.frontmatter
 * before the remark plugins run), else `level`, withFortran's `search`, else full:
 * - full: the text of every component, as remark-structure gives it;
 * - arguments: an argument table (FortranArgs), or an argument row on its own (FortranArg), gives one record per
 *   documented argument, `<name>: <first sentence of its doc>`, rather than its text;
 * - entities: argument tables and rows give nothing, so that headings and doc text are left.
 * At every level FortranIndex, FortranSource and FortranGraph give nothing. remark-structure takes the records a node
 * has in `data.structuredData` in the place of its own and skips its children, but only for a node with a position:
 * so they are set on parsed nodes only, never on those a plugin made. Each record has the id of the heading before it,
 * as remarkHeading sets it (data.hProperties.id).
 */
export function remarkFortranSearch({ level = 'full' } = {}) {
  return (tree, file) => {
    const own = file?.data?.frontmatter?.fortran?.search;
    const at = SEARCH_LEVELS.includes(own) ? own : level;
    let heading;
    const give = (node, contents) => {
      node.data = { ...node.data, structuredData: { contents } };
    };
    const visit = (node) => {
      if (node.type === 'heading') {
        const id = node.data?.hProperties?.id;
        if (typeof id === 'string') heading = id;
        return;
      }
      if (isElement(node) && node.position) {
        if (NO_RECORDS.has(node.name)) return give(node, []);
        if (at !== 'full' && (node.name === 'FortranArgs' || node.name === 'FortranArg')) {
          const args = at === 'entities' ? [] : node.name === 'FortranArg' ? [node] : argsOf(node);
          return give(node, args.map(argRecord).filter(Boolean).map((content) => ({ heading, content })));
        }
      }
      for (const child of node.children ?? []) visit(child);
    };
    visit(tree);
  };
}

/** The FortranArg rows of a FortranArgs table, in order. */
function argsOf(node, out = []) {
  for (const child of node.children ?? []) {
    if (isElement(child) && child.name === 'FortranArg') out.push(child);
    else argsOf(child, out);
  }
  return out;
}

const attributeOf = (node, key) => {
  const attr = node.attributes?.find((a) => a.type === 'mdxJsxAttribute' && a.name === key);
  return typeof attr?.value === 'string' ? attr.value : undefined;
};

/** An argument's record, `<name>: <first sentence of its doc>`, as Markdown, as records are; '' without a doc. */
function argRecord(arg) {
  const name = attributeOf(arg, 'name');
  const sentence = firstSentence(arg.children ?? [], name);
  if (!sentence) return '';
  return name ? `${escapeMarkdown(name)}: ${sentence}` : sentence;
}

/**
 * The first sentence of a doc: in its first block of text (a paragraph, or the first line of a code block, in a list
 * or a callout too), up to the first `.`, `?` or `!` before a blank or the end. A first paragraph that is the line in
 * italics that the generator writes for LAPACK's "X is DOUBLE PRECISION array, dimension (N)" is passed over, and
 * taken only when nothing follows it.
 */
function firstSentence(nodes, name) {
  let skipped = '';
  let blocks = 0;
  const typeLine = name ? new RegExp(`^\\s*${name.replace(/[^\w]/g, '\\$&')}\\s+is\\s`, 'i') : null;
  for (const { block, tokens } of textBlocks(nodes)) {
    if (!tokens.some((t) => t.value.trim())) continue;
    if (blocks++ === 0 && typeLine && block.type === 'paragraph' && block.children.length === 1
      && block.children[0].type === 'emphasis' && typeLine.test(tokens.map((t) => t.value).join(''))) {
      skipped = sentenceOf(tokens);
      continue;
    }
    return sentenceOf(tokens);
  }
  return skipped;
}

/** The blocks of text of a doc, in order, as inline tokens: paragraphs and headings, and a code block's first line. */
function* textBlocks(nodes) {
  for (const node of nodes) {
    if (node.type === 'paragraph' || node.type === 'heading') yield { block: node, tokens: inlineTokens(node.children) };
    else if (node.type === 'code') {
      const line = String(node.value ?? '').split('\n').find((l) => l.trim()) ?? '';
      yield { block: node, tokens: [{ kind: 'text', value: line }] };
    } else if (node.children && node.type !== 'table') yield* textBlocks(node.children);
  }
}

/**
 * Inline content as tokens of text, code and maths: links and elements give their content (as remark-structure
 * replaces them, and the Fortran components' tags), emphasis its text; images and expressions give nothing.
 */
function inlineTokens(nodes, out = []) {
  for (const node of nodes ?? []) {
    if (node.type === 'text') out.push({ kind: 'text', value: node.value });
    else if (node.type === 'inlineCode') out.push({ kind: 'code', value: node.value });
    else if (node.type === 'inlineMath') out.push({ kind: 'math', value: node.value });
    else if (node.type === 'break') out.push({ kind: 'text', value: ' ' });
    else if (node.type !== 'image' && node.type !== 'imageReference' && node.children) inlineTokens(node.children, out);
  }
  return out;
}

/** The tokens up to the end of their first sentence, as one line of Markdown. */
function sentenceOf(tokens) {
  let out = '';
  for (let i = 0; i < tokens.length; i++) {
    const { kind, value } = tokens[i];
    if (kind === 'code') {
      out += codeSpan(value);
      continue;
    }
    if (kind === 'math') {
      out += `$${value}$`;
      continue;
    }
    const end = /[.!?](?=\s|$)/g;
    for (let m = end.exec(value); m; m = end.exec(value)) {
      const cut = m.index + 1;
      const next = tokens[i + 1];
      if (cut < value.length || !next || (next.kind === 'text' && /^\s/.test(next.value))) {
        return oneLine(out + escapeMarkdown(value.slice(0, cut)));
      }
    }
    out += escapeMarkdown(value);
  }
  return oneLine(out);
}

const oneLine = (s) => s.replace(/\s+/g, ' ').trim();
// the characters that would start Markdown or HTML in the search dialog, which reads a record as Markdown
const escapeMarkdown = (s) => s.replace(/[\\`*<[\]&]/g, '\\$&');

function codeSpan(value) {
  const v = value.replace(/\s+/g, ' ');
  let fence = '`';
  while (v.includes(fence)) fence += '`';
  const pad = v.startsWith('`') || v.endsWith('`') ? ' ' : '';
  return `${fence}${pad}${v}${pad}${fence}`;
}

// ---------------------------------------------------------------- the page schema

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** The `fortran` field of a page's frontmatter: { value }, or { issues }. */
function readFortran(data) {
  if (!isObject(data) || data.fortran === undefined) return { value: undefined };
  const f = data.fortran;
  const issue = (message, ...path) => ({ issues: [{ message, path: ['fortran', ...path] }] });
  if (!isObject(f)) return issue('Expected an object, as fumadocs-fortran writes it');
  if (f.kind !== undefined && typeof f.kind !== 'string') return issue('Expected a string', 'kind');
  if (f.toc !== undefined) {
    if (!isObject(f.toc)) return issue('Expected an object of anchors and kinds', 'toc');
    for (const [anchor, kind] of Object.entries(f.toc)) {
      if (typeof kind !== 'string') return issue('Expected a string', 'toc', anchor);
    }
  }
  if (f.search !== undefined && !SEARCH_LEVELS.includes(f.search)) {
    return issue("Expected 'full', 'arguments' or 'entities'", 'search');
  }
  if (f.part !== undefined && typeof f.part !== 'string') return issue('Expected a string', 'part');
  if (f.split !== undefined && typeof f.split !== 'boolean') return issue('Expected true or false', 'split');
  return { value: f };
}

/**
 * A Standard Schema that validates as `base` does and keeps the `fortran` field, which a schema such as fumadocs'
 * pageSchema drops. `base` is a Standard Schema (Zod, Valibot, ArkType, …), or a function of fumadocs-mdx's context
 * that returns one.
 */
export function wrapSchema(base) {
  if (typeof base === 'function' && !('~standard' in base)) return (context) => wrapSchema(base(context));
  const std = base?.['~standard'];
  if (!std || typeof std.validate !== 'function') {
    throw new TypeError('fortranPageSchema: give it the schema of your pages, such as pageSchema from '
      + 'fumadocs-core/source/schema');
  }
  const merge = (result, own) => {
    if (result.issues || own.issues) return { issues: [...(result.issues ?? []), ...(own.issues ?? [])] };
    if (own.value === undefined || !isObject(result.value)) return result;
    return { value: { ...result.value, fortran: own.value } };
  };
  return {
    '~standard': {
      version: 1,
      vendor: 'fumadocs-fortran',
      validate(value, ...rest) {
        const own = readFortran(value);
        const result = std.validate(value, ...rest);
        return typeof result?.then === 'function' ? result.then((r) => merge(r, own)) : merge(result, own);
      },
    },
  };
}
