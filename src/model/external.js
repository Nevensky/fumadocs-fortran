// External projects (FORD's `external`, SPEC §2.6): the modules.json another reference publishes, in the format FORD
// 7.0.13 writes and reads (ford/external_project.py), fetched from its site or read from a folder, and its entities by
// name, which links, Uses lines, Calls lines and cards fall back on after the project's own.
//
// The format: `{ "ford-metadata": { "version": … }, "modules": [module, …] }` (FORD 6 wrote the bare list). A module
// is `{ name, external_url, obj: "module", pub_procs, pub_absints, pub_types, pub_vars, functions, subroutines,
// interfaces, absinterfaces, types, variables, … }`: the pub_ dictionaries map lower-case names to entities, the rest
// are lists. An entity is `{ name, external_url, obj, proctype?, … }`, obj one of proc (proctype Function, Subroutine
// or Interface), interface, type (its `variables` the components, its `boundprocs` the bindings), variable or
// boundprocedure. An `external_url` is `./<path>`, relative to the folder of the modules.json: FORD drops what is
// before its first `/` and joins the rest to the project's address, so an absolute URL would not survive FORD's
// reader. A value FORD could not correlate is a string, or null: skipped.

import fs from 'node:fs';
import path from 'node:path';

/** The folder, under the root, where each external project's modules.json is kept: `<name>.json`. */
export const CACHE_DIR = '.fumadocs-fortran-cache/external';

/** The FORD version whose modules.json format this reads and pages.js writes. */
export const FORD_FORMAT = '7.0.13';

/** How long a fetch of an external project's modules.json may take, in milliseconds. */
const TIMEOUT = 10_000;

const lc = (s) => String(s ?? '').toLowerCase();
const isUrl = (s) => /^https?:\/\//i.test(String(s));

/**
 * An entity's address from its `external_url`, as FORD's reader makes it: an absolute URL as it is; else what follows
 * the first `/` (`./type/x.html` gives `type/x.html`), joined to `base`, the folder of the modules.json. Only http and
 * https addresses are kept, with what would end a Markdown link or open an MDX expression (whitespace, `( ) < > { }`
 * and `\`) percent-encoded: a fetched modules.json is not trusted. Null when there is none.
 * @param {unknown} url
 * @param {string} base an absolute URL that ends in `/`
 */
export function externalUrl(url, base) {
  if (typeof url !== 'string' || !url) return null;
  let href = url;
  try {
    if (!/^[a-z][a-z0-9+.-]*:/i.test(url)) href = new URL(url.includes('/') ? url.slice(url.indexOf('/') + 1) : url, base).href;
    else new URL(url);
  } catch {
    return null;
  }
  if (!/^https?:\/\//i.test(href)) return null;
  return href.replace(/[\s()<>{}\\]/g, (c) => (c === '(' ? '%28' : c === ')' ? '%29' : encodeURIComponent(c)));
}

/** The kinds of entity a FORD entity is, in the words of LINK_KINDS (src/docs/index.js). */
function kindsOf(d, list) {
  const obj = lc(d.obj);
  const proc = lc(d.proctype);
  if (obj === 'module') return ['module'];
  if (obj === 'type') return ['type'];
  if (obj === 'variable') return ['variable'];
  if (obj === 'boundprocedure' || proc === 'boundprocedure') return ['binding'];
  if (list === 'absinterfaces' || list === 'pub_absints') return ['absinterface', 'interface'];
  if (obj === 'interface' || proc === 'interface') return ['interface'];
  if (proc === 'function') return ['function'];
  if (proc === 'subroutine') return ['subroutine'];
  if (obj === 'proc') return ['subroutine', 'function'];
  return [];
}

const LISTS = ['pub_procs', 'pub_absints', 'pub_types', 'pub_vars', 'functions', 'subroutines', 'interfaces',
  'absinterfaces', 'types', 'variables'];

/** A module's lists and dictionaries as `[list name, entity]` pairs. */
function membersOf(m) {
  const out = [];
  for (const list of LISTS) {
    const v = m[list];
    const items = Array.isArray(v) ? v : v && typeof v === 'object' ? Object.values(v) : [];
    for (const d of items) if (d && typeof d === 'object' && typeof d.name === 'string') out.push([list, d]);
  }
  return out;
}

/**
 * The entities of a modules.json: each module, its members (from its lists and its pub_ dictionaries, once each), and
 * each type's components and bindings, with their addresses against `base`. The modules are read in the order of their
 * names: FORD 7.0.13 lists them in the order it parsed its files, which differs from run to run (it walks a set).
 * @param {unknown} data the parsed modules.json
 * @param {string} base the address of its folder, ending in `/`
 * @param {string} [project] the external project's name
 * @param {string[]} [refused] gets the names of the entities left out because their address is not http or https
 * @returns {Array<{ name: string, kinds: string[], url: string, module: string, parent?: string, project: string }>}
 */
export function readModules(data, base, project = '', refused = []) {
  const modules = Array.isArray(data) ? data
    : data && typeof data === 'object' && Array.isArray(/** @type {any} */ (data).modules) ? /** @type {any} */ (data).modules
      : [];
  const out = [];
  const seen = new Set();
  const add = (e, raw) => {
    if (!e.kinds.length || !e.name) return;
    if (!e.url) {
      if (typeof raw === 'string' && raw) refused.push(e.name);
      return;
    }
    const key = [e.kinds[0], lc(e.module), lc(e.parent), lc(e.name), e.url].join('\0');
    if (seen.has(key)) return;
    seen.add(key);
    out.push(e);
  };
  const named = modules.filter((m) => m && typeof m === 'object' && typeof m.name === 'string')
    .sort((a, b) => (lc(a.name) < lc(b.name) ? -1 : lc(a.name) > lc(b.name) ? 1 : 0));
  for (const m of named) {
    add({ name: m.name, kinds: ['module'], url: externalUrl(m.external_url, base), module: m.name, project },
      m.external_url);
    for (const [list, d] of membersOf(m)) {
      const kinds = kindsOf(d, list);
      add({ name: d.name, kinds, url: externalUrl(d.external_url, base), module: m.name, project }, d.external_url);
      if (!kinds.includes('type')) continue;
      for (const c of [...(Array.isArray(d.variables) ? d.variables : []), ...(Array.isArray(d.boundprocs) ? d.boundprocs : [])]) {
        if (!c || typeof c !== 'object' || typeof c.name !== 'string') continue;
        const ck = lc(c.obj) === 'variable' ? ['component', 'variable'] : ['binding'];
        add({ name: c.name, kinds: ck, url: externalUrl(c.external_url, base), module: m.name, parent: d.name, project },
          c.external_url);
      }
    }
  }
  return out;
}

/** Whether parsed JSON is a modules.json: FORD 7's object with its modules, or FORD 6's list. */
const isModules = (data) => Array.isArray(data) || (!!data && typeof data === 'object' && Array.isArray(data.modules));

/** A failed fetch's reason, in a few words: the system's error code, a status, or the message. */
function reasonOf(e) {
  if (e?.name === 'TimeoutError' || e?.name === 'AbortError') return `no answer in ${TIMEOUT / 1000} s`;
  return e?.cause?.code ?? e?.cause?.message ?? e?.message ?? String(e);
}

/** A cache file's name for an external project: its name, with anything but letters, digits, `.`, `_` and `-` as `_`. */
const cacheName = (name) => `${String(name).replace(/[^\w.-]/g, '_') || '_'}.json`;

/**
 * Loads the external projects (`external`: a name → the address of a site, whose `<address>/modules.json` is fetched,
 * or a folder, against `root`, holding one). A fetched modules.json is kept in `<root>/.fumadocs-fortran-cache/
 * external/<name>.json`; when the fetch fails, that copy is used with a warning (`external-cached`), and without one the
 * project is left out with a warning (`external-unreachable`). A folder's modules.json links its entities through the
 * address fumadocs-fortran writes into its metadata (`ford-metadata.url`, from output.siteUrl); one without it (FORD
 * writes none) is left out with `external-unreachable`. The diagnostics are at `external.<name>`, line 0.
 * @param {Record<string, string> | undefined} external
 * @param {{ root?: string, fetch?: typeof globalThis.fetch }} [options]
 * @returns {Promise<{ projects: Array<{ name: string, url: string, entities: ReturnType<typeof readModules>,
 *   refused: string[] }>,
 *   diagnostics: Array<{ code: string, severity: 'warning', file: string, line: number, message: string }> }>}
 */
export async function loadExternal(external, { root = '.', fetch: get = globalThis.fetch } = {}) {
  const projects = [];
  const diagnostics = [];
  const diag = (code, name, message) => diagnostics.push({ code, severity: 'warning', file: `external.${name}`, line: 0, message });
  for (const [name, where] of Object.entries(external ?? {})) {
    if (typeof where !== 'string' || !where) continue;
    if (isUrl(where)) {
      const base = where.endsWith('/') ? where : `${where}/`;
      const url = new URL('modules.json', base).href;
      const cache = path.join(path.resolve(root), CACHE_DIR, cacheName(name));
      let data = null;
      let reason = '';
      try {
        if (typeof get !== 'function') throw new Error('this Node has no fetch');
        const res = await get(url, { signal: AbortSignal.timeout(TIMEOUT) });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const text = await res.text();
        try {
          data = JSON.parse(text);
        } catch {
          throw new Error('not JSON');
        }
        if (!isModules(data)) throw new Error("not a FORD modules.json: it has no modules");
        try {
          fs.mkdirSync(path.dirname(cache), { recursive: true });
          fs.writeFileSync(cache, `${JSON.stringify({ url, fetched: new Date().toISOString(), data })}\n`);
        } catch {
          // a cache that cannot be written: the next run without a network finds none
        }
      } catch (e) {
        data = null;
        reason = reasonOf(e);
      }
      if (!data) {
        let kept = null;
        try {
          kept = JSON.parse(fs.readFileSync(cache, 'utf8'));
        } catch {
          // no copy
        }
        if (kept?.url === url && isModules(kept.data)) {
          data = kept.data;
          const when = typeof kept.fetched === 'string' ? ` on ${kept.fetched.slice(0, 10)}` : '';
          diag('external-cached', name, `${url} could not be fetched (${reason}): the copy kept${when} is used`);
        } else {
          diag('external-unreachable', name, `${url} could not be fetched (${reason}), and no copy is kept: `
            + `names from ${name} are not linked`);
          continue;
        }
      }
      const refused = [];
      projects.push({ name, url: base, entities: readModules(data, base, name, refused), refused });
      continue;
    }
    const dir = path.resolve(root, where);
    const file = path.join(dir, 'modules.json');
    let data = null;
    try {
      data = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (e) {
      diag('external-unreachable', name, `${file} cannot be read (${e.code ?? e.message}): names from ${name} are not linked`);
      continue;
    }
    const site = data?.['ford-metadata']?.url;
    if (!isModules(data) || typeof site !== 'string' || !isUrl(site)) {
      diag('external-unreachable', name, `${file} gives no address for its pages (fumadocs-fortran writes one when `
        + 'output.siteUrl is set): give the address of its site instead of the folder');
      continue;
    }
    const base = site.endsWith('/') ? site : `${site}/`;
    const refused = [];
    projects.push({ name, url: base, entities: readModules(data, base, name, refused), refused });
  }
  return { projects, diagnostics };
}

/**
 * The external projects' entities by name, for the link resolver: `find` gives those of a lower-case name, in the
 * projects' order; `module` the first module of a name; `members` an entity's children by lower-case name (a module's
 * members, a type's components and bindings); `refused` the first project that has a name whose address was not http
 * or https, or null.
 * @param {Array<{ name?: string, entities: ReturnType<typeof readModules>, refused?: string[] }>} [projects]
 */
export function externalIndex(projects = []) {
  const byName = new Map();
  const kids = new Map();
  const refusedIn = new Map();
  const owner = (project, module, parent = '') => `${project}\0${lc(module)}\0${lc(parent)}`;
  let size = 0;
  for (const p of projects) {
    for (const n of p.refused ?? []) if (!refusedIn.has(lc(n))) refusedIn.set(lc(n), p.name ?? '');
    for (const e of p.entities ?? []) {
      size++;
      const k = lc(e.name);
      if (!byName.has(k)) byName.set(k, []);
      byName.get(k).push(e);
      if (e.kinds.includes('module')) continue;
      const o = owner(e.project, e.module, e.parent);
      if (!kids.has(o)) kids.set(o, new Map());
      const m = kids.get(o);
      if (!m.has(k)) m.set(k, []);
      m.get(k).push(e);
    }
  }
  const none = new Map();
  return {
    size,
    find: (key) => byName.get(lc(key)) ?? [],
    module: (name) => (byName.get(lc(name)) ?? []).find((e) => e.kinds.includes('module')) ?? null,
    refused: (key) => refusedIn.get(lc(key)) ?? null,
    members: (e) => {
      if (e.kinds.includes('module')) return kids.get(owner(e.project, e.name)) ?? none;
      if (e.kinds.includes('type')) return kids.get(owner(e.project, e.module, e.name)) ?? none;
      return none;
    },
  };
}
