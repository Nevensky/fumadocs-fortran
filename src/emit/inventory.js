// The reference's inventory and its modules.json (SPEC §2.6). The inventory goes into the output folder's manifest
// (`.fumadocs-fortran.json`, a dot file fumadocs-mdx does not read): `{ generator, version, baseUrl, repo?, files,
// inventory: { version: 1, aliases, entities: [{ ref, kind, name, url, file, anchor, summary? }] } }`, which a site's
// remarkFortran reads to resolve [[links]] and embed entities. modules.json, in the format FORD 7.0.13's
// external_project.py writes and reads (src/model/external.js reads it), goes into the site's public folder, where FORD
// projects and other references read it as an external project. pages.js gathers what both list; this file shapes it.
// Pure: no I/O.

import { FORD_FORMAT } from '../model/external.js';

/** The version of the inventory's format, in the manifest's `inventory.version`. */
export const INVENTORY_VERSION = 1;

/**
 * An entity's `external_url`: its URL relative to the folder of modules.json (the output folder's URL, `base`), as
 * `./<path>`, which FORD's reader joins to the address it was given. A URL outside that folder stays as it is.
 * @param {string} url a site path, such as /docs/api/linalg#solve
 * @param {string} base the output folder's URL, without a trailing slash (/docs/api)
 */
export function relativeUrl(url, base) {
  const prefix = `${base}/`;
  if (url === base) return './';
  return url.startsWith(prefix) ? `./${url.slice(prefix.length)}` : url;
}

const flag = (b) => (b ? 'True' : 'False');
const publicly = (access) => access === 'public' || access === 'protected';

/**
 * The modules as FORD's modules.json lists them. Each module of `list` is `{ name, url, members }`, a member
 * `{ name, kind, url, access, … }` of kind subroutine, function, interface (`generic`), absinterface, type (`attribs`,
 * `components` and `bindings`) or variable (`vartype`, `attribs`). A FORD module holds its members in lists
 * (functions, subroutines, interfaces, absinterfaces, types, variables) and its public and protected ones again in
 * dictionaries by lower-case name (pub_procs, pub_absints, pub_types, pub_vars); a component and a binding link to
 * their type's heading. FORD writes its booleans as the strings True and False.
 * @param {Array<{ name: string, url: string, members: Array<Record<string, any>> }>} list
 * @param {string} base the output folder's URL, without a trailing slash
 * @returns {object[]}
 */
export function fordModules(list, base) {
  const rel = (url) => relativeUrl(url, base);
  return list.map((m) => {
    const out = {
      name: m.name, external_url: rel(m.url), obj: 'module',
      pub_procs: {}, pub_absints: {}, pub_types: {}, pub_vars: {},
      functions: [], subroutines: [], interfaces: [], absinterfaces: [], types: [], variables: [],
      permission: 'public',
    };
    for (const x of m.members) {
      const key = x.name.toLowerCase();
      let d;
      if (x.kind === 'function' || x.kind === 'subroutine') {
        d = { name: x.name, external_url: rel(x.url), obj: 'proc', proctype: x.kind === 'function' ? 'Function' : 'Subroutine',
          permission: x.access };
        out[x.kind === 'function' ? 'functions' : 'subroutines'].push(d);
        if (publicly(x.access)) out.pub_procs[key] = d;
      } else if (x.kind === 'interface' || x.kind === 'absinterface') {
        d = { name: x.name, external_url: rel(x.url), obj: 'interface', proctype: 'Interface', permission: x.access,
          generic: flag(x.generic) };
        if (x.kind === 'absinterface') {
          out.absinterfaces.push(d);
          if (publicly(x.access)) out.pub_absints[key] = d;
        } else {
          out.interfaces.push(d);
          if (publicly(x.access)) out.pub_procs[key] = d;
        }
      } else if (x.kind === 'type') {
        const at = rel(x.url);
        d = {
          name: x.name, external_url: at, obj: 'type',
          variables: (x.components ?? []).map((c) => ({ name: c.name, external_url: at, obj: 'variable',
            vartype: c.vartype, permission: c.access, attribs: c.attribs ?? [] })),
          boundprocs: (x.bindings ?? []).map((b) => ({ name: b.name, external_url: at, obj: 'boundprocedure',
            permission: b.access, deferred: flag(b.deferred), generic: flag(b.generic), attribs: b.attribs ?? [] })),
          permission: x.access, attribs: x.attribs ?? [],
        };
        out.types.push(d);
        if (publicly(x.access)) out.pub_types[key] = d;
      } else if (x.kind === 'variable') {
        d = { name: x.name, external_url: rel(x.url), obj: 'variable', vartype: x.vartype, permission: x.access,
          attribs: x.attribs ?? [] };
        out.variables.push(d);
        if (publicly(x.access)) out.pub_vars[key] = d;
      }
    }
    return out;
  });
}

/**
 * modules.json's text: FORD's metadata (the version of FORD whose format it follows; and, which FORD does not read, the
 * generator and the address of the output folder, `url`, which a folder's modules.json is linked through) and the
 * modules, as compact JSON, as FORD writes it.
 * @param {object[]} modules fordModules' list
 * @param {{ url: string, generator: string }} meta
 */
export function modulesJsonText(modules, { url, generator }) {
  return `${JSON.stringify({ 'ford-metadata': { version: FORD_FORMAT, generator, url }, modules })}\n`;
}
