// fumadocs-fortran/remark: remarkFortran, the remark plugin that gives a site's own pages what the generated pages
// have. It reads the inventories in the manifests of the folders generate wrote (`api`), lazily, and again when a
// manifest changes, and makes, in a page:
// - [[name]], [[name(kind)]], [[name:child]] and [[name(kind):child(kind)]] in text, not code, a link to the entity,
//   as the generated pages resolve them; unresolved, inline code and a warning (link-unresolved);
// - FORD's |alias| in text and in link and image addresses the alias's value: the option's aliases, then each
//   manifest's (|url| the reference's root; |media| the media folder beside the manifest, `./media`, which a relative
//   alias is relative to, as the path from the page to it; FORD's |page|/a/b.html becomes <|page|>/a/b);
// - {!file!} on a line of its own the file's content, parsed as the page is: relative to the page, and only from
//   under `root`, its relative links and images made relative to the page; a file that is missing, outside the root
//   or included in itself is a warning, and the line stays;
// - <auto-fortran entity="linalg::solve" /> (a readable reference, a bare name or type%binding, a FORD kind after it
//   to choose among entities of one name) the entity's section of its generated page: its ### heading up to the next
//   ## or ###; a unit's, the head of its page; its relative links and images (the reference's media) made relative
//   to the page. An entity it cannot find fails the build, with its name and the page.
// A generated page, whose front matter has a `fortran` object, is left as it is: generate resolved its links and
// aliases, and what text of it still reads as one was escaped in its doc comments.
//
// withFortran({ api }) of fumadocs-fortran/mdx places it at the start of fumadocs' remark plugins: after fumadocs-mdx's
// remarkInclude, so that included files get the same, and before remarkHeading, remarkImage and remark-structure, so
// that the heading ids, the table of contents, images and the search records see what it puts in. With fumadocs-core's
// stringifier (16.18 on), what it puts in is also what the search records and the processed Markdown are made of.

import fs from 'node:fs';
import path from 'node:path';
import { addIncludeSyntax } from './syntax.js';
import {
  dependOn, findEntities, findLink, fordKind, isUnder, LINK_KINDS, readInventory, readText, sectionOf,
} from './inventory.js';

const OPTIONS = new Set(['api', 'aliases', 'root']);
const SOURCE = 'fumadocs-fortran';
// an alias that is a path relative to its manifest's folder: ./media, ../shared
const RELATIVE = /^\.\.?(?:\/|$)/;
// an address relative to its page: no scheme, no /, # or ? first, not empty
const RELATIVE_URL = /^(?![a-z][a-z0-9+.-]*:|[/#?]|$)/i;
// [[name]], [[name(kind)]], [[name:child]], [[name(kind):child(kind)]]: names of entities, or of files and pages
const NAMED = String.raw`([A-Za-z_][\w.\-/]*)\s*(?:\(\s*([A-Za-z]+)\s*\))?`;
const LINK = new RegExp(String.raw`\[\[\s*${NAMED}\s*(?::\s*${NAMED})?\s*\]\]`, 'g');
// |name|, and a FORD path to a page after it, |page|/a/b.html
const ALIAS = /(?<!\\)\|([^ |][^|]*?)\|((?:\/[\w.~%+-]+)*\/[\w.~%+-]+\.html)?/g;
// what is code, or no text: its content is left as written
const VERBATIM = new Set(['code', 'inlineCode', 'math', 'inlineMath', 'html', 'yaml', 'toml', 'mdxjsEsm',
  'mdxFlowExpression', 'mdxTextExpression']);
const isJsx = (node) => node.type === 'mdxJsxFlowElement' || node.type === 'mdxJsxTextElement';
// where a node comes from: the page itself, or a file it includes (`file`), through the include line `at` of the page
const TOP = Object.freeze({ file: null, at: null });
const isEmbed = (node) => isJsx(node) && node.name === 'auto-fortran';

// fumadocs-core's stringifier, which its search records and processed Markdown are sliced from the source with: the
// content put into a page is registered with it as an embedded source. null without one: in a pipeline that has no
// fumadocs-core, nothing is sliced; one that lacks the module slices the source as written, which a site shows by no
// error, so the terminal says it.
let stringifier;
const loadStringifier = () => (stringifier ??= (async () => {
  // written so that a site builds without the module: in a try block, Turbopack and webpack let an import find nothing,
  // and Vite passes over a name in two parts, which they put together
  try {
    const m = await import(/* @vite-ignore */ 'fumadocs-core/mdx-plugins/' + 'stringifier');
    if (typeof m.embedSource === 'function' && typeof m.replaceSource === 'function') return m;
  } catch (e) {
    if (e.code === 'ERR_MODULE_NOT_FOUND') return null;
  }
  console.warn("remarkFortran: this fumadocs-core has no mdx-plugins/stringifier, so the search records and the Markdown "
    + "copies of the site's own pages keep [[links]] and <auto-fortran> elements as written: update fumadocs-fortran");
  return null;
})());

/**
 * The remark plugin. `api`: the folders generate wrote, whose manifests hold the inventories, a folder or a list,
 * relative to the current folder; the first that has an entity wins. `aliases`: FORD's aliases of the site's own,
 * over the manifests'. `root`: the folder {!file!} reads from, and only from under it (default: the current folder).
 */
export function remarkFortran(options = {}) {
  const settings = settingsOf(options);
  const processor = this;
  if (processor && typeof processor.data === 'function') addIncludeSyntax(processor);
  return async function transform(tree, file) {
    if (isGenerated(file) || !wanted(tree)) return;
    if (typeof processor?.parse !== 'function') {
      throw new TypeError('remarkFortran: use it as a plugin of a unified processor, such as '
        + 'processor.use(remarkFortran, options)');
    }
    const page = new Page(processor, file, settings, await loadStringifier());
    try {
      page.includes(tree, page.dir, page.self ? [realOf(page.self)] : [], TOP);
      page.embeds(tree, TOP);
      page.text(tree, false, TOP);
    } finally {
      // of a page that fails too, which a bundler that keeps the failure compiles again once a file of it changes
      dependOn(file, page.deps);
    }
  };
}

function settingsOf(options) {
  const fail = (message) => {
    throw new TypeError(`remarkFortran: ${message}`);
  };
  if (options === null || typeof options !== 'object' || Array.isArray(options)) fail('options must be an object');
  for (const key of Object.keys(options)) {
    if (!OPTIONS.has(key)) fail(`unknown option ${key}; the options are api, aliases and root`);
  }
  const { api = [], aliases = {}, root = '.' } = options;
  const folders = typeof api === 'string' ? [api] : api;
  if (!Array.isArray(folders) || !folders.every((f) => typeof f === 'string' && f)) {
    fail('api must be a folder or a list of folders');
  }
  if (aliases === null || typeof aliases !== 'object' || Array.isArray(aliases)
    || !Object.values(aliases).every((v) => typeof v === 'string')) {
    fail('aliases must be an object of names and their text');
  }
  if (typeof root !== 'string' || !root) fail('root must be a folder');
  return { folders: folders.map((f) => path.resolve(f)), aliases: { ...aliases }, root: path.resolve(root) };
}

/**
 * Whether a page is one generate wrote: its front matter, which fumadocs-mdx sets on the file before the remark plugins
 * run, has a `fortran` object.
 */
function isGenerated(file) {
  const fortran = file?.data?.frontmatter?.fortran;
  return fortran !== null && typeof fortran === 'object' && !Array.isArray(fortran);
}

/**
 * Whether a tree has anything for the plugin: an include, an embed, or text or an address that may hold a link or an
 * alias.
 */
function wanted(node) {
  if (node.type === 'fortranInclude' || isEmbed(node)) return true;
  if (node.type === 'text' && (node.value.includes('[[') || node.value.includes('|'))) return true;
  if (typeof node.url === 'string' && node.url.includes('|')) return true;
  return !VERBATIM.has(node.type) && (node.children ?? []).some(wanted);
}

/** One page's run of the plugin. */
class Page {
  constructor(processor, file, settings, stringifier) {
    this.processor = processor;
    this.file = file;
    this.settings = settings;
    this.stringifier = stringifier;
    const cwd = file.cwd ?? process.cwd();
    this.self = file.path ? path.resolve(cwd, file.path) : null;
    this.dir = this.self ? path.dirname(this.self) : path.resolve(cwd);
    // the files that the page is made of, there or not
    this.deps = new Set();
    // the nodes of generated sections, which the passes after the embed leave as they are
    this.generated = new WeakSet();
    this.found = null;
    this.links = new Map();
    // the first nodes of each included file's content, and where they come from
    this.origins = new WeakMap();
  }

  /** A path as the messages give it: relative to the current folder when under it. */
  shown(p) {
    const rel = path.relative(process.cwd(), p);
    return rel && !rel.startsWith('..') && !path.isAbsolute(rel) ? rel.split(path.sep).join('/') : p;
  }

  get name() {
    return this.self ? this.shown(this.self) : 'the page';
  }

  /** A warning on the page, at `node`, or, in an included file, at the page's line that includes it. */
  warn(message, node, rule, origin = TOP) {
    const [text, place] = this.placed(message, node, origin);
    this.file.message(text, place, `${SOURCE}:${rule}`);
  }

  /** A failure, with the page's name. */
  fail(message, node, rule, origin = TOP) {
    const [text, place] = this.placed(message, node, origin);
    this.file.fail(`${this.name}: ${text}`, place, `${SOURCE}:${rule}`);
  }

  placed(message, node, origin) {
    if (!origin.file) return [message, node?.position ?? node];
    return [`${message} (in ${this.shown(origin.file)})`, origin.at.position ?? origin.at];
  }

  /** The origin of `node` within `origin`: that of an included file's first nodes, else the same. */
  within(node, origin) {
    return this.origins.get(node) ?? origin;
  }

  /** The inventories of the folders, read once a run, in their order. */
  inventories() {
    if (!this.found) {
      this.found = this.settings.folders.map(readInventory);
      for (const inv of this.found) this.deps.add(inv.manifest);
    }
    return this.found;
  }

  /** `source` parsed as the page is, or a failure that names `what` and the page. */
  parse(source, what, node, origin) {
    try {
      return this.processor.parse(source);
    } catch (e) {
      const at = e.line ? ` (its line ${e.line})` : '';
      return this.fail(`${what} cannot be parsed${at}: ${String(e.reason ?? e.message).split('\n')[0]}`, node,
        'parse', origin);
    }
  }

  /**
   * The aliases: the option's over the manifests', the first folder's first. A manifest's alias that is a relative
   * path, as its |media| is (`./media`), is relative to the manifest's folder: it becomes the path from this page to
   * there.
   */
  aliases() {
    if (!this.aliasMap) {
      const map = {};
      for (const inv of [...this.inventories()].reverse()) {
        for (const [name, value] of Object.entries(inv.aliases)) {
          map[name] = RELATIVE.test(value) ? this.fromPage(path.resolve(inv.folder, value), value.endsWith('/'))
            : value;
        }
      }
      this.aliasMap = Object.assign(map, this.settings.aliases);
    }
    return this.aliasMap;
  }

  /** The path from this page's folder to a file or folder, as a relative address: `./api/media`, `../media`. */
  fromPage(target, slash = false) {
    const rel = path.relative(this.dir, target).split(path.sep).join('/');
    const out = !rel ? '.' : rel === '..' || rel.startsWith('../') ? rel : `./${rel}`;
    return slash && !out.endsWith('/') ? `${out}/` : out;
  }

  /** What the folders give, for a message: their names, and why one has nothing. */
  where() {
    const found = this.inventories();
    if (!found.length) return 'the references (remarkFortran was given no api folder)';
    const why = found.filter((i) => i.problem).map((i) => `${this.shown(i.folder)}: ${i.problem}`);
    const folders = found.map((i) => this.shown(i.folder)).join(', ');
    return `the references of ${folders}${why.length ? ` (${why.join('; ')})` : ''}`;
  }

  // ---------------------------------------------------------------- {!file!}

  /** Replaces the includes of `parent`'s subtree, whose paths are relative to `dir`. */
  includes(parent, dir, stack, origin) {
    const kids = parent.children;
    if (!kids || VERBATIM.has(parent.type)) return;
    for (let i = 0; i < kids.length; i++) {
      const node = kids[i];
      if (node.type !== 'fortranInclude') {
        this.includes(node, dir, stack, origin);
        continue;
      }
      const content = this.include(node, dir, stack, origin);
      kids.splice(i, 1, ...content);
      i += content.length - 1;
    }
  }

  include(node, dir, stack, origin) {
    const written = `{!${node.value}!}`;
    const target = path.resolve(dir, node.value);
    const keep = (why, rule) => {
      this.warn(`${written}: ${why}; the line is left as it is`, node, rule, origin);
      return [asText(node)];
    };
    const root = this.settings.root;
    const outside = () => keep(`${this.shown(target)} is not under the root, ${this.shown(root)}`,
      'include-outside-root');
    if (!isUnder(root, target)) return outside();
    this.deps.add(target);
    let text;
    let real;
    try {
      text = fs.readFileSync(target, 'utf8');
      real = fs.realpathSync(target);
    } catch {
      return keep(`there is no file ${this.shown(target)}`, 'include-missing');
    }
    // through a symbolic link, the file itself must be under the root too
    if (!isUnder(realRoot(root), real)) return outside();
    if (stack.includes(real)) return keep(`${this.shown(target)} includes itself`, 'include-cycle');
    const source = stripFrontMatter(text.replace(/^\uFEFF/, ''));
    const tree = this.parse(source, `${written}: ${this.shown(target)}`, node, origin);
    prepare(tree, true);
    this.embedSource(node, source, tree.children);
    // its relative links and images, before what it includes, which are rebased from their own folders
    this.rebase(tree, path.dirname(target));
    const from = { file: target, at: origin.at ?? node };
    this.includes(tree, path.dirname(target), [...stack, real], from);
    // the nodes an include inside brought keep their own origin
    for (const child of tree.children) if (!this.origins.has(child)) this.origins.set(child, from);
    return tree.children;
  }

  // ---------------------------------------------------------------- <auto-fortran entity="…" />

  /** Replaces the embeds of `parent`'s subtree. */
  embeds(parent, origin) {
    const kids = parent.children;
    if (!kids || VERBATIM.has(parent.type)) return;
    for (let i = 0; i < kids.length; i++) {
      const node = kids[i];
      if (this.generated.has(node)) continue;
      const from = this.within(node, origin);
      if (!isEmbed(node)) {
        this.embeds(node, from);
        continue;
      }
      const content = this.embed(node, from);
      kids.splice(i, 1, ...content);
      i += content.length - 1;
    }
  }

  embed(node, origin) {
    const fail = (message, rule) => this.fail(message, node, rule, origin);
    if (node.type !== 'mdxJsxFlowElement') {
      fail('<auto-fortran> goes on a line of its own, as a block: it puts a section of a generated page in its place',
        'auto-fortran');
    }
    const attr = node.attributes?.find((a) => a.type === 'mdxJsxAttribute' && a.name === 'entity');
    const spec = typeof attr?.value === 'string' ? attr.value.trim() : '';
    if (!spec) {
      fail('<auto-fortran> needs the entity to embed, as text: <auto-fortran entity="linalg::solve" />',
        'auto-fortran');
    }
    const shown = `<auto-fortran entity="${spec}" />`;
    // a FORD kind after the name chooses among entities of one name: linalg::point(type)
    const m = /^(.*?)\s*\(\s*([A-Za-z]+)\s*\)$/.exec(spec);
    const [name, kind] = m && Object.hasOwn(LINK_KINDS, m[2].toLowerCase()) ? [m[1], m[2].toLowerCase()]
      : [spec, undefined];
    let inventory;
    let hits = [];
    for (inventory of this.inventories()) {
      hits = findEntities(inventory, name, kind);
      if (hits.length) break;
    }
    if (!hits.length) fail(`${shown}: no entity ${spec} in ${this.where()}`, 'auto-fortran-unknown');
    if (hits.length > 1) {
      // by its reference where they differ, else by its kind too
      const refs = [...new Set(hits.map((e) => e.ref))];
      const how = refs.length > 1 ? refs : hits.map((e) => `${e.ref}(${fordKind(e.lkind)})`);
      fail(`${shown}: ${spec} names ${hits.length} entities; write ${how.join(' or ')}`, 'auto-fortran-ambiguous');
    }
    const entity = hits[0];
    const target = path.resolve(inventory.folder, entity.file);
    if (!entity.file || !isUnder(inventory.folder, target)) {
      fail(`${shown}: the inventory of ${this.shown(inventory.folder)} gives ${entity.ref} no file in its folder`,
        'auto-fortran-stale');
    }
    this.deps.add(target);
    const text = readText(target);
    if (text === null) {
      fail(`${shown}: ${this.shown(target)}, which holds ${entity.ref}, cannot be read: generate the reference again`,
        'auto-fortran-stale');
    }
    // a unit is its page: its URL has no anchor, and its section is the page's head
    const hash = entity.url.includes('#') ? entity.url.slice(entity.url.indexOf('#') + 1) : '';
    const anchor = hash ? entity.anchor || hash : '';
    const section = sectionOf(text, anchor);
    if (section === null) {
      fail(`${shown}: ${this.shown(target)} has no heading #${anchor} for ${entity.ref}: generate the reference again`,
        'auto-fortran-stale');
    }
    const tree = this.parse(section, `${shown}: the section of ${entity.ref} in ${this.shown(target)}`, node, origin);
    prepare(tree, false);
    this.embedSource(node, section, tree.children);
    this.rebase(tree, path.dirname(target));
    for (const child of tree.children) this.generated.add(child);
    return tree.children;
  }

  /**
   * The relative addresses of the links, images and definitions of a generated section or an included file, relative
   * to its file's folder (`dir`), made relative to this page, so that they name the same files here (the reference's
   * media: remark-image imports an image by its path from the page); and so in the processed Markdown. An address with
   * an alias is left to the aliases, which give the path from this page.
   */
  rebase(parent, dir) {
    for (const node of parent.children ?? []) {
      if (typeof node.url === 'string' && RELATIVE_URL.test(node.url) && !node.url.includes('|')) {
        const at = node.url.search(/[?#]/);
        const [file, rest] = at < 0 ? [node.url, ''] : [node.url.slice(0, at), node.url.slice(at)];
        const url = this.fromPage(path.resolve(dir, file), file.endsWith('/')) + rest;
        if (url !== node.url) {
          const old = node.url;
          node.url = url;
          if (this.stringifier && node.position) {
            this.stringifier.replaceSource(this.file, node, (s) => s.stringify(node).replace(`](${old}`, `](${url}`)
              .replace(`](<${old}`, `](<${url}`).replace(`]: ${old}`, `]: ${url}`));
          }
        }
      }
      this.rebase(node, dir);
    }
  }

  /**
   * Registers content parsed from `source` as what `host` stands for, so that fumadocs-core's search records and
   * processed Markdown are sliced from it; without the stringifier, the content's positions, which are those of
   * another text, are dropped.
   */
  embedSource(host, source, content) {
    if (this.stringifier) this.stringifier.embedSource(this.file, host, source, content);
    else for (const node of content) dropPositions(node);
  }

  // ---------------------------------------------------------------- [[links]] and |aliases|

  /** Rewrites the text of `parent`'s subtree, but code, generated sections and, for [[links]], the text of links. */
  text(parent, inLink, origin) {
    const kids = parent.children;
    if (!kids) return;
    for (let i = 0; i < kids.length; i++) {
      const node = kids[i];
      if (this.generated.has(node) || VERBATIM.has(node.type)) continue;
      const from = this.within(node, origin);
      if (typeof node.url === 'string' && node.url.includes('|')) this.address(node);
      if (node.type === 'text') {
        const out = this.rewrite(node, inLink, from);
        if (out) {
          kids.splice(i, 1, ...out);
          i += out.length - 1;
        }
        continue;
      }
      this.text(node, inLink || node.type === 'link' || node.type === 'linkReference', from);
    }
  }

  /** A text node as the nodes it becomes, or null when it stays. */
  rewrite(node, inLink, origin) {
    const { value } = node;
    const links = !inLink && value.includes('[[');
    if (!links && !value.includes('|')) return null;
    const aliased = this.alias(value);
    const out = [];
    let last = 0;
    if (links) {
      for (const m of aliased.matchAll(LINK)) {
        if (m.index > last) out.push({ type: 'text', value: aliased.slice(last, m.index) });
        last = m.index + m[0].length;
        const link = this.link(m);
        if (!link.entity) {
          this.warn(`${m[0]}: ${link.why}; it is left as code`, node, 'link-unresolved', origin);
          out.push({ type: 'inlineCode', value: link.label });
        } else {
          const label = { type: 'inlineCode', value: link.label };
          out.push({ type: 'link', url: link.entity.url, title: null, children: [label] });
        }
      }
    }
    if (!out.length && aliased === value) return null;
    if (last < aliased.length) out.push({ type: 'text', value: aliased.slice(last) });
    // the search records and the processed Markdown, sliced from the source: the same, from the text as written. From
    // fumadocs-core 17.0.10 on, an edit of a node reads what its edit before gave, so the first leaves the text as it
    // is while the one for search reads it
    if (this.stringifier && node.position) {
      const { replaceSource } = this.stringifier;
      const md = (s, linked) => (inLink ? this.alias(s.stringify(node)) : this.markdown(s.stringify(node), linked));
      let search = false;
      replaceSource(this.file, node, (s) => (search ? s.stringify(node) : md(s, true)));
      replaceSource(this.file, node, (s) => {
        search = true;
        const text = md(s, false);
        search = false;
        return text;
      }, 'search');
    }
    return out;
  }

  /** Markdown with its aliases and [[links]] as the page shows them: links, or, for search, their names as code. */
  markdown(text, linked) {
    return this.alias(text).replace(LINK, (whole, ...m) => {
      const { entity, label } = this.link([whole, ...m]);
      return entity && linked ? `[${code(label)}](${entity.url})` : code(label);
    });
  }

  /** A [[link]]'s match: { entity, label, why }, resolved in the inventories in their order, once a page. */
  link(m) {
    const key = m.slice(1, 5).map((x) => x ?? '').join('\n');
    if (!this.links.has(key)) this.links.set(key, this.resolve(m));
    return this.links.get(key);
  }

  resolve(m) {
    const [, name, kind, child, childKind] = m;
    const label = child ? `${name}%${child}` : name;
    const kinds = [kind, childKind].filter(Boolean).map((k) => k.toLowerCase());
    const unknown = kinds.find((k) => !Object.hasOwn(LINK_KINDS, k));
    if (unknown) return { entity: null, label, why: `${unknown} is no kind FORD knows` };
    const want = { name, child, kind: kind?.toLowerCase(), childKind: childKind?.toLowerCase() };
    for (const inv of this.inventories()) {
      const entity = findLink(inv, want);
      if (entity) return { entity, label };
    }
    return { entity: null, label, why: `no entity ${name}${kind ? ` (${kind})` : ''} in ${this.where()}` };
  }

  /** Text with its aliases replaced: those a page or the option defines; others stay as written. */
  alias(text) {
    if (!text.includes('|')) return text;
    const aliases = this.aliases();
    return text.replace(ALIAS, (whole, name, html = '') => {
      if (!Object.hasOwn(aliases, name)) return whole;
      // FORD's |page|/a/b.html is the converted page /a/b; a folder's index.html, the folder
      return aliases[name] + (name === 'page' ? html.replace(/(?:\/index)?\.html$/, '') : html);
    });
  }

  /** The address of a link, an image or a definition with its aliases replaced, and so in the processed Markdown. */
  address(node) {
    const url = this.alias(node.url);
    if (url === node.url) return;
    node.url = url;
    if (this.stringifier && node.position) {
      this.stringifier.replaceSource(this.file, node, (s) => this.alias(s.stringify(node)));
    }
  }
}

/**
 * A line written {!file!} that stays as it is: the node becomes a paragraph of its text, the same object, so that the
 * source fumadocs-core's stringifier knows it by is still its own.
 */
function asText(node) {
  const value = `{!${node.value}!}`;
  node.type = 'paragraph';
  delete node.value;
  node.children = [{ type: 'text', value }];
  return node;
}

/**
 * Parsed content as MDX makes a page's before the plugins run (remark-mdx's remarkMarkAndUnravel): a paragraph of JSX
 * and expressions only becomes them, and JSX is marked as written by hand; an include line of a generated page, where
 * there are none, stays text.
 */
function prepare(parent, includes) {
  const out = [];
  for (const node of parent.children ?? []) {
    if (node.type === 'paragraph' && node.children.some(isJsxOrExpression)
      && node.children.every((c) => isJsxOrExpression(c) || (c.type === 'text' && !c.value.trim()))) {
      for (const c of node.children) {
        if (c.type === 'text') continue;
        if (c.type === 'mdxJsxTextElement') c.type = 'mdxJsxFlowElement';
        else if (c.type === 'mdxTextExpression') c.type = 'mdxFlowExpression';
        out.push(c);
      }
    } else out.push(!includes && node.type === 'fortranInclude' ? asText(node) : node);
  }
  parent.children = out;
  for (const node of out) {
    if (isJsx(node)) node.data = { ...node.data, _mdxExplicitJsx: true };
    if (node.children) prepare(node, includes);
  }
}

const isJsxOrExpression = (node) => node.type === 'mdxJsxTextElement' || node.type === 'mdxTextExpression';

function dropPositions(node) {
  delete node.position;
  for (const child of node.children ?? []) dropPositions(child);
}

/** A file's text without its YAML front matter. */
const stripFrontMatter = (text) => text.replace(/^---\r?\n(?:[\s\S]*?\r?\n)?---[ \t]*(?:\r?\n|$)/, '');

/** Inline code of a name, in a fence it does not hold. */
function code(text) {
  let fence = '`';
  while (text.includes(fence)) fence += '`';
  return `${fence}${text}${fence}`;
}

/** A file's real path, or the path itself where there is none (a page not on disk). */
function realOf(file) {
  try {
    return fs.realpathSync(file);
  } catch {
    return file;
  }
}

const realRoots = new Map();
function realRoot(root) {
  if (!realRoots.has(root)) {
    let real = root;
    try {
      real = fs.realpathSync(root);
    } catch {
      // a root that does not exist holds nothing
    }
    realRoots.set(root, real);
  }
  return realRoots.get(root);
}
