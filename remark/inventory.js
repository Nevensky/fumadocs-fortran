// The inventories of the generated folders, as remarkFortran reads them: the manifest generate writes in each
// output folder (src/emit/generate.js's MANIFEST, a dot file that fumadocs-mdx does not read), with its inventory:
//
//   { generator, version, baseUrl, repo?, files, inventory: { version: 1, aliases, entities: [{ ref, kind, name, url,
//     file, anchor, summary? }] } }
//
// `ref` is an entity's readable reference (linalg::solve, linalg::dense_matrix%solve, a bare name for an external
// procedure), `file` the MDX file that holds its section, relative to the folder. A manifest is read when first asked
// for, and again when its modification time or size changes; so are the pages whose sections are embedded. Not an entry
// point of the package.

import fs from 'node:fs';
import path from 'node:path';
import { LINK_FALLBACK, LINK_KINDS, LINK_RANK } from '../src/docs/index.js';

export { LINK_KINDS };

/** The manifest's name, as src/emit/generate.js writes it. */
export const MANIFEST = '.fumadocs-fortran.json';

// The kinds an entity of the inventory is, as the generated pages read [[name(kind)]] (LINK_KINDS, in
// src/docs/index.js): its own, and those its kind also stands for there. An abstract interface's body is an interface
// too, and a component and an enumerator are variables.
const ALSO = { absinterface: ['interface'], component: ['variable'], enumerator: ['variable'] };
const kindsOf = (lkind) => (Object.hasOwn(ALSO, lkind) ? [lkind, ...ALSO[lkind]] : [lkind]);
const rankOf = (e) => Math.min(...kindsOf(e.lkind).map((k) => (Object.hasOwn(LINK_RANK, k) ? LINK_RANK[k] : 99)));

const manifests = new Map(); // manifest path -> { stamp, inventory }
const texts = new Map(); // file path -> { stamp, text }

const stampOf = (file) => {
  try {
    const st = fs.statSync(file);
    return st.isFile() ? `${st.mtimeMs}:${st.size}` : null;
  } catch {
    return null;
  }
};

// Whether a page may depend on `file`. A folder and a path through a file stop Turbopack's whole build. A file that is
// not there yet: under Next.js, whose command sets NEXT_RUNTIME. It keeps compiled pages between builds, and compiles
// this one again once the file is there. Only in the site's folder, though, as Turbopack stops at a path outside its
// root. Vite's dev server looks for such a file as for an import, and stops the page.
const canDependOn = (file) => {
  try {
    return fs.statSync(file).isFile();
  } catch (e) {
    return e.code === 'ENOENT' && process.env.NEXT_RUNTIME !== undefined && isUnder(process.cwd(), file);
  }
};

/** Makes the page of the vfile `page` depend on `files`: its bundler compiles it again when one of them changes. */
export function dependOn(page, files) {
  const compiler = page?.data?._compiler;
  if (typeof compiler?.addDependency !== 'function') return;
  for (const file of files) if (canDependOn(file)) compiler.addDependency(file);
}

/** Whether `file`, an absolute path, is under the folder `dir` (not the folder itself). */
export const isUnder = (dir, file) => file.startsWith(dir.endsWith(path.sep) ? dir : dir + path.sep);

/**
 * The inventory of a generated folder: { folder, manifest, baseUrl, aliases, entities, problem }, where `problem`
 * says why there are no entities (no manifest, no inventory in it, …). `folder` is an absolute path, or the manifest.
 */
export function readInventory(folder) {
  const manifest = path.basename(folder) === MANIFEST ? folder : path.join(folder, MANIFEST);
  const stamp = stampOf(manifest);
  const cached = manifests.get(manifest);
  if (cached && cached.stamp === stamp) return cached.inventory;
  const inventory = load(path.dirname(manifest), manifest, stamp);
  manifests.set(manifest, { stamp, inventory });
  return inventory;
}

function load(folder, manifest, stamp) {
  const empty = (problem) => ({ folder, manifest, baseUrl: '', aliases: {}, entities: [],
    byName: new Map(), byRef: new Map(), problem });
  if (stamp === null) return empty('it has no manifest (.fumadocs-fortran.json): run fumadocs-fortran generate');
  let data;
  try {
    data = JSON.parse(fs.readFileSync(manifest, 'utf8'));
  } catch (e) {
    return empty(`its manifest cannot be read: ${e.message.split('\n')[0]}`);
  }
  if (data?.generator !== 'fumadocs-fortran') return empty('its manifest is not one fumadocs-fortran wrote');
  const inv = data.inventory;
  if (!inv || typeof inv !== 'object' || !Array.isArray(inv.entities)) {
    return empty(`its manifest has no inventory (fumadocs-fortran ${data.version ?? 'before 0.9'} wrote it): run `
      + 'fumadocs-fortran generate again');
  }
  if (inv.version !== 1) {
    return empty(`its inventory is of version ${inv.version}, which this fumadocs-fortran cannot read`);
  }
  const baseUrl = typeof data.baseUrl === 'string' ? data.baseUrl.replace(/\/$/, '') : '';
  // FORD's |url| is the site path of the reference's root, unless the inventory gives one
  const aliases = baseUrl ? { url: baseUrl } : {};
  for (const [k, v] of Object.entries(inv.aliases ?? {})) if (typeof v === 'string') aliases[k] = v;
  const entities = [];
  for (const e of inv.entities) {
    if (!e || typeof e.ref !== 'string' || typeof e.url !== 'string' || !e.ref) continue;
    const name = typeof e.name === 'string' && e.name ? e.name : e.ref.split(/::|%/).pop();
    const ref = e.ref;
    entities.push({
      ref, name, url: e.url, kind: typeof e.kind === 'string' ? e.kind : '',
      file: typeof e.file === 'string' ? e.file : '', anchor: typeof e.anchor === 'string' ? e.anchor : '',
      summary: typeof e.summary === 'string' ? e.summary : undefined,
      lref: ref.toLowerCase(), lname: name.toLowerCase(), lkind: typeof e.kind === 'string' ? e.kind.toLowerCase() : '',
      // a type's component or binding: named only as type%member
      member: /%[^:]*$/.test(ref),
    });
  }
  const byName = new Map();
  const byRef = new Map();
  const put = (map, key, e) => (map.get(key) ?? map.set(key, []).get(key)).push(e);
  for (const e of entities) {
    put(byName, e.lname, e);
    put(byRef, e.lref, e);
  }
  return {
    folder, manifest, baseUrl, aliases, entities, byName, byRef,
    problem: entities.length ? '' : 'its inventory is empty',
  };
}

/**
 * The entities of `list` that a FORD kind takes, as LINK_KINDS has it (FORD's synonyms among them), or all of them
 * without one; best first, as the generated pages choose: by FORD's order of kinds (LINK_RANK), then in the inventory's
 * order.
 */
export function ofKind(list, kind) {
  const want = kind ? (Object.hasOwn(LINK_KINDS, kind) ? LINK_KINDS[kind] : [kind]) : null;
  const fit = want ? list.filter((e) => kindsOf(e.lkind).some((k) => want.includes(k))) : list;
  return fit.map((e, i) => ({ e, rank: rankOf(e), i })).sort((a, b) => a.rank - b.rank || a.i - b.i).map((x) => x.e);
}

/**
 * The entity a FORD link stands for in one inventory: [[name]], [[name(kind)]], [[name:child]] and
 * [[name(kind):child(kind)]], names in any case, kinds as the generated pages read them (LINK_KINDS, with FORD's
 * synonyms, and its order between entities of one name). A name is an entity's (a type's components and bindings are
 * only its children); sourcefile (or file) and page are looked for by file name. [[name(subroutine)]] or
 * [[name(function)]] that finds none of that kind takes any procedure, as FORD does. A child is looked for among the
 * entity's children, and an entity whose children do not have it stands for the child, as on the generated pages.
 */
export function findLink(inventory, { name, kind, child, childKind }) {
  const lname = name.toLowerCase();
  const byFile = kind === 'page' || (kind && (LINK_KINDS[kind] ?? []).includes('sourcefile'));
  const entities = byFile ? [] : (inventory.byName.get(lname) ?? []).filter((e) => !e.member);
  let parents = byFile
    ? ofKind(inventory.entities, kind).filter((e) => e.lname === lname || path.posix.basename(e.lref) === lname)
    : ofKind(entities, kind);
  if (!parents.length && Object.hasOwn(LINK_FALLBACK, kind ?? '')) parents = ofKind(entities, LINK_FALLBACK[kind]);
  if (!child) return parents[0] ?? null;
  const lchild = child.toLowerCase();
  const named = inventory.byName.get(lchild) ?? [];
  for (const p of parents) {
    const kids = named.filter((e) => e.lref === `${p.lref}::${lchild}` || e.lref === `${p.lref}%${lchild}`);
    const hit = ofKind(kids, childKind)[0];
    if (hit) return hit;
  }
  return parents[0] ?? null;
}

/**
 * The entities `<auto-fortran entity="…" />` names in one inventory: by readable reference (linalg::solve), else by
 * type%binding, else by bare name (a type's members left out), any case; a FORD kind after it, as in
 * `linalg::point(type)`, chooses among entities of one name.
 */
export function findEntities(inventory, spec, kind) {
  const l = spec.toLowerCase();
  let hits = inventory.byRef.get(l) ?? [];
  if (!hits.length && !l.includes('::')) {
    hits = l.includes('%')
      ? (inventory.byName.get(l.slice(l.lastIndexOf('%') + 1)) ?? []).filter((e) => e.lref.endsWith(`::${l}`))
      : (inventory.byName.get(l) ?? []).filter((e) => !e.member);
  }
  return ofKind(hits, kind);
}

/** The FORD kind an inventory kind is, for a message: itself, or the first that stands for it. */
export const fordKind = (lkind) => (Object.hasOwn(LINK_KINDS, lkind) ? lkind
  : Object.keys(LINK_KINDS).find((k) => LINK_KINDS[k].includes(lkind)) ?? lkind);

/** A generated file's text, read again when it changes; null when it cannot be read. */
export function readText(file) {
  const stamp = stampOf(file);
  if (stamp === null) return null;
  const cached = texts.get(file);
  if (cached && cached.stamp === stamp) return cached.text;
  let text;
  try {
    text = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  } catch {
    return null;
  }
  texts.set(file, { stamp, text });
  return text;
}

/**
 * An entity's section of its generated page, as Markdown: its heading (`### name [#anchor]`) up to the next heading of
 * level 1 to 3, outside fenced code; or, without an anchor, the page's head, after its front matter and banner, up to
 * its first such heading (a unit, whose page is its own). null when the page has no heading of that anchor.
 */
export function sectionOf(text, anchor) {
  const lines = text.split('\n');
  let i = 0;
  if (lines[0] === '---') {
    const end = lines.indexOf('---', 1);
    if (end > 0) i = end + 1;
  }
  let start = -1;
  let fence = null;
  for (; i < lines.length; i++) {
    const line = lines[i];
    if (fence) {
      if (fence.test(line)) fence = null;
      continue;
    }
    const open = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (open && !(open[1][0] === '`' && open[2].includes('`'))) {
      fence = new RegExp(`^ {0,3}${open[1][0] === '`' ? '`' : '~'}{${open[1].length},}[ \\t]*$`);
      if (start < 0 && !anchor) start = i;
      continue;
    }
    const heading = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?[ \t]*$/.exec(line);
    if (start >= 0) {
      if (heading && heading[1].length <= 3) break;
      continue;
    }
    if (anchor) {
      const id = heading ? /\[#([^\]]+)\]$/.exec(heading[2] ?? '') : null;
      if (id && id[1] === anchor) start = i;
    } else if (heading && heading[1].length <= 3) {
      return '';
    } else if (line.trim()) {
      // the head starts at its first line of content: past the generator's banner, an MDX comment
      if (/^\{\/\*.*\*\/\}$/.test(line.trim())) continue;
      start = i;
    }
  }
  if (start < 0) return anchor ? null : '';
  const out = lines.slice(start, i);
  while (out.length && !out[out.length - 1].trim()) out.pop();
  return out.join('\n');
}
