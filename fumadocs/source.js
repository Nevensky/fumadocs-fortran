// fumadocs-fortran/source: a loader plugin for fumadocs-core's loader(), which gives the generated pages the letter of
// each entry's kind in their table of contents and the kind of each page in the sidebar, names the parts of a split
// unit by their range, and groups long runs of generated pages in the sidebar into folders:
//
//   export const source = loader({ baseUrl: '/docs', source: docs.toFumadocsSource(), plugins: [fortranPlugin()] });
//
// All read the `fortran` field of a generated page's frontmatter, which the collection's schema must keep
// (fortranPageSchema of fumadocs-fortran/mdx).

import { createElement as h } from 'react';
import { fortranToc } from '../react/index.js';

// The kinds of generated page, with their letters in the sidebar, as the table of contents writes the first three
const PAGE_LETTERS = { module: 'mod', submodule: 'smod', program: 'prog', blockdata: 'bd', procedures: 'proc' };
// The longest run of generated pages between separators that the sidebar lists as it is, by default
const GROUP = 60;

const isObject = (v) => v !== null && typeof v === 'object';
/** The `fortran` field of a page file of the loader's storage, if it has one. */
const fortranOf = (file) => (file?.format === 'page' && isObject(file.data) && isObject(file.data.fortran)
  ? file.data.fortran : undefined);

// The getters of toc, the load() and the dataAt() made here, which are not wrapped again: a loader made again may get
// the same page data, and with i18n each language's storage holds the pages it takes from the fallback language
const lettered = new WeakSet();

/**
 * Wraps the `toc` of a page's data so that it comes with the letters. fumadocs-mdx defines it as a getter that runs
 * the compiled page when first read, so it is wrapped, not set: read lazily, once. An async collection's page has its
 * table of contents in what load() resolves to, which is wrapped the same way.
 */
function withLetters(data, kinds) {
  if (!Object.isExtensible(data)) return;
  const own = Object.getOwnPropertyDescriptor(data, 'toc');
  if (own) {
    if (lettered.has(own.get) || (!own.configurable && !own.writable)) return;
    const read = own.get ? () => own.get.call(data) : () => own.value;
    let value;
    let ready = false;
    const get = () => {
      if (!ready) {
        value = fortranToc(read(), kinds);
        ready = true;
      }
      return value;
    };
    lettered.add(get);
    Object.defineProperty(data, 'toc', {
      configurable: true,
      enumerable: own.enumerable ?? true,
      get,
      set(v) {
        value = v;
        ready = true;
      },
    });
    return;
  }
  if (typeof data.load === 'function' && !lettered.has(data.load)) {
    const load = data.load;
    let loading;
    data.load = function loadWithLetters(...args) {
      loading ??= Promise.resolve(load.apply(this, args)).then((loaded) => {
        if (isObject(loaded)) withLetters(loaded, kinds);
        return loaded;
      });
      return loading;
    };
    lettered.add(data.load);
  }
}

/**
 * The plugin. `toc: false` leaves the tables of contents as they are, and `sidebar: false` the sidebar. It runs before
 * the site's other plugins (enforce: 'pre'), and gives a page a sidebar icon only when it has none, so an icon plugin
 * such as lucideIconsPlugin leaves the letters be. In the sidebar:
 * - a generated page has the letter of its kind;
 * - a part of a split unit (`fortran.part`), listed in its unit's folder, whose index page has the letter, is named by
 *   its range, `<first> to <last>` from its title `<unit>: <first> to <last>`, without a letter;
 * - a run of more than `sidebar.group` (default 60) generated pages, or folders whose index page is one, between
 *   separators, with no other entry among them, becomes folders of at most that many, in order, each named by the
 *   range of its names (`a–c`, or `gb–ge` where the first letters are the same), with an `$id` made from its first
 *   entry's, closed but for the one that holds the page shown. URLs do not change. `group: 0` keeps runs whole. This
 *   is done to the finished tree: while it is built, a folder can claim a page of one that is done (pagesIndex, or a
 *   path among its pages), and the builder takes it out of that one's children, not out of a folder made here.
 */
export function fortranPlugin({ toc = true, sidebar = true } = {}) {
  const group = sidebarGroup(sidebar);
  const plugin = { name: 'fumadocs-fortran', enforce: 'pre' };
  if (toc) {
    plugin.transformStorage = ({ storage }) => {
      for (const path of storage.getFiles()) {
        const file = storage.read(path);
        const kinds = file?.format === 'page' && isObject(file.data) ? file.data.fortran?.toc : undefined;
        if (!isObject(kinds)) continue;
        withLetters(file.data, kinds);
        // getPage(slugs, { props }), in fumadocs-core 16.20 and later, makes the page's data again with it
        const { dataAt } = file;
        if (typeof dataAt !== 'function' || lettered.has(dataAt)) continue;
        // an assignment would stop the build at a file that cannot be changed
        Reflect.set(file, 'dataAt', function dataWithLetters(...args) {
          const data = dataAt.apply(this, args);
          withLetters(data, kinds);
          return data;
        });
        lettered.add(file.dataAt);
      }
    };
  }
  if (sidebar) {
    plugin.transformPageTree = {
      file(node, filePath) {
        const fortran = filePath ? fortranOf(this?.storage?.read(filePath)) : undefined;
        if (!fortran) return node;
        if (typeof fortran.part === 'string') {
          const at = typeof node.name === 'string' ? node.name.indexOf(': ') : -1;
          if (at > 0) node.name = node.name.slice(at + 2);
          return node;
        }
        const kind = fortran.kind;
        if (node.icon !== undefined || typeof kind !== 'string' || !Object.hasOwn(PAGE_LETTERS, kind)) return node;
        node.icon = h('span', { className: `fdf-nav-kind fdf-nav-${kind}`, 'aria-hidden': 'true' }, PAGE_LETTERS[kind]);
        return node;
      },
    };
    if (group > 0) {
      // read in folder(), as pageTree: { noRef: true } deletes $ref before root()
      const known = new WeakMap();
      plugin.transformPageTree.folder = function folder(node) {
        for (const item of node?.children ?? []) if (isObject(item)) known.set(item, entryOf(item, this?.storage));
        return node;
      };
      plugin.transformPageTree.root = function root(node) {
        const entry = (item) => known.get(item) ?? entryOf(item, this?.storage);
        const walk = (at) => {
          if (!Array.isArray(at?.children)) return;
          for (const item of at.children) if (item?.type === 'folder') walk(item);
          at.children = groupRuns(at.children, group, entry);
        };
        walk(node);
        return node;
      };
    }
  }
  return plugin;
}

/** The longest run that `sidebar` keeps whole: 0 for none. */
function sidebarGroup(sidebar) {
  if (!isObject(sidebar)) return GROUP;
  const { group = GROUP } = sidebar;
  if (!Number.isInteger(group) || group < 0) {
    throw new TypeError('fortranPlugin: sidebar.group must be a whole number of pages, or 0 to keep runs whole');
  }
  return group;
}

/**
 * What groupRuns asks of a folder's entry: its name, or its page's title, and whether it is generated: a page with
 * `fortran.kind`, or a folder whose index page has it (a split unit).
 */
function entryOf(item, storage) {
  const page = item?.type === 'page' ? item : item?.type === 'folder' ? item.index : undefined;
  const file = typeof page?.$ref === 'string' ? storage?.read(page.$ref) : undefined;
  const name = typeof item?.name === 'string' ? item.name : file?.data?.title;
  return { name: typeof name === 'string' ? name : '', generated: typeof fortranOf(file)?.kind === 'string' };
}

/**
 * A folder's entries with each run of more than `group` generated entries replaced by folders of at most `group`.
 * `entry` gives what entryOf says of one; a separator or any other entry ends a run. The entries as they are when no
 * run is longer.
 */
function groupRuns(children, group, entry) {
  const nameOf = (item) => entry(item).name;
  const out = [];
  let run = [];
  let changed = false;
  const flush = () => {
    if (run.length > group) {
      changed = true;
      for (let i = 0; i < run.length; i += group) {
        const items = run.slice(i, i + group);
        out.push({
          $id: `fortran-range:${items[0].$id ?? nameOf(items[0])}`,
          type: 'folder',
          name: rangeName(nameOf(items[0]), nameOf(items[items.length - 1])),
          defaultOpen: false,
          children: items,
        });
      }
    } else out.push(...run);
    run = [];
  };
  for (const item of children) {
    if (entry(item).generated) run.push(item);
    else {
      flush();
      out.push(item);
    }
  }
  flush();
  return changed ? out : children;
}

/**
 * The name of a folder from those of its first and last entries: as many of their first letters as tell them apart,
 * `a–c` or `gb–ge`; the name itself for one entry, or two of the same name.
 */
function rangeName(first, last) {
  const a = [...first.trim()];
  const b = [...last.trim()];
  let k = 0;
  while (k < a.length && k < b.length && a[k].toLowerCase() === b[k].toLowerCase()) k++;
  if (k === a.length && k === b.length) return a.join('');
  return `${a.slice(0, k + 1).join('')}–${b.slice(0, k + 1).join('')}`;
}
