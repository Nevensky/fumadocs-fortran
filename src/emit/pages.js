// From the IR to fumadocs pages: one MDX page per module, submodule and program, pages for external procedures
// (grouped by \ingroup, else by file), an overview page, and meta.json for the sidebar. Each entity gets a `###`
// heading with an explicit ID and no sub-headings, so fumadocs' <include>page.mdx#id</include> embeds exactly one.
// A page over the page budget becomes a folder: an index page at its URL, and part pages that hold its entities
// (split.js).

import path from 'node:path';
import { renderDoc } from '../docs/index.js';
import { splitTop } from '../parse/text.js';
import { buildGraphs } from './graphs.js';
import { INTRINSIC_MODULES } from './kinds.js';
import { classifyLibrary, linkProviders, moduleName, routineCard } from './library.js';
import { attr, decodeText, escapeText, inlineCode, plainText, yamlString } from './mdx.js';
import { SEARCH_LEVELS, searchLevel } from './search.js';
import { budgetOf, clipText, pack, rangeOf, RESERVE, slugger, SUMMARY_LIMIT } from './split.js';
import { groupBodies, mergeArgs } from './variants.js';

/**
 * @typedef {object} PageOptions
 * @property {string} [baseUrl] the URL of the output folder (default /docs/api)
 * @property {string} [title] the overview page's title (default "API reference")
 * @property {string} [description] the overview page's description
 * @property {string[]} [display] which access levels to show (default public, protected; FORD's default)
 * @property {{ url: string, rev?: string, root?: string }} [repo] links each entity to its lines: url like
 *   https://github.com/org/code, rev a branch, tag or commit, root the IR's root relative to the repository
 * @property {string} [sourceRoot] shown before file paths (default: nothing)
 * @property {'katex'|'code'} [math] 'katex' (default) writes $…$ for remark-math; 'code' shows maths as code, for a
 *   site without remark-math
 * @property {boolean} [defaultOpen] the output folder starts open in the sidebar
 * @property {(file: string) => string|null} [include] reads FORD's {!file!} includes (generate reads them relative to
 *   the project root, and only from under it); without it they are dropped
 * @property {Record<string, string>} [aliases] FORD's |name| aliases; a name not here stays as written
 * @property {(file: string) => string|null} [readSource] reads a source file, by its path in the IR (relative to the
 *   project root), for the source blocks. generate reads the files the IR lists (the sources and the files they
 *   include) wherever they lie, and any other file (one a #line marker names) only from under the root. Without it,
 *   entities only link to their lines
 * @property {'embed'|'link'} [source] 'embed' (the default when readSource is given) puts each procedure's, type's,
 *   interface's, variable's and enum's lines in a collapsible block under it; 'link' only links to them
 * @property {number} [sourceMaxLines] the most lines an entity may span for its source to be embedded (default 400)
 * @property {boolean | GraphPageOptions} [graphs] the graphs, as ```mermaid blocks for remarkMdxMermaid (default on):
 *   each unit's dependencies, each type's inheritance, each procedure's and generic's calls, and the overview's
 *   modules; false leaves them out
 * @property {HpcPageOptions} [hpc] the HPC registry in the pages: where library names link to, and whether they have
 *   cards at all
 * @property {'auto'|'full'|'arguments'|'entities'} [search] the search level every page's front matter gives
 *   (`fortran.search`): auto (the default) the richest whose projected search index is at most 8,000,000 bytes
 *   (search.js); full, arguments or entities that level
 * @property {false | { maxBytes?: number }} [split] the page budget: a unit's page, or a page of external procedures,
 *   whose MDX is over `maxBytes` (default 262,144) becomes a folder of an index page, at the page's URL, and part
 *   pages that hold its entities, packed in page order; false never splits
 */

/**
 * @typedef {object} HpcPageOptions
 * @property {Record<string, string>} [links] the page a library name's card links to, by library (library.js's
 *   LINK_PROVIDERS): lapack and scalapack netlib or mkl (default: mkl when the code uses MKL's modules, else netlib),
 *   mpi openmpi (default), mpich or standard, openmp 5.2 (default), 6.0, 6.1 or libgomp, openacc spec (default) or
 *   libgomp, intrinsics fortran-lang (default) or gfortran. A name the chosen provider has no page for links where it
 *   would by default; a library or provider not listed throws
 * @property {boolean} [cards] false leaves library names as code: no cards for the library routines of "Calls:"
 *   lines, mpi_f08's types or omp_lib's kinds (default true). The graphs' colours stay
 */

/**
 * @typedef {object} GraphPageOptions
 * @property {number} [depth] how far uses and callees are followed (default 2)
 * @property {number} [maxNodes] the most nodes a graph draws (default 40; below 2 counts as 2), and the most units
 *   the overview draws (default 80)
 * @property {(name: string, how: { subroutine: boolean }) => string|null} [classify] the library a routine called
 *   by name is from, by its lower-case name (`subroutine`: a CALL names it): 'blas', 'lapack', 'scalapack', 'mpi'
 *   and so on, or null when unknown. Without it, the HPC registry's: BLAS, LAPACK, ScaLAPACK (PBLAS, BLACS and its
 *   tools too), MPI, OpenMP and OpenACC. A routine the project defines is always the project's
 * @property {boolean} [calls] false leaves out the procedures' and generics' call graphs (`--graphs units`), and keeps
 *   the dependency and inheritance graphs, the overview's and a program's call graph (default true)
 */

const OPS = { '+': 'plus', '-': 'minus', '*': 'times', '/': 'divide', '**': 'power', '//': 'concat', '==': 'eq', '/=': 'ne', '<': 'lt', '<=': 'le', '>': 'gt', '>=': 'ge' };
const HPC_MODULES = {
  mpi: 'mpi', mpi_f08: 'mpi', mpif: 'mpi', omp_lib: 'omp', omp_lib_kinds: 'omp', openacc: 'acc',
  // CUDA Fortran and the NVIDIA libraries' Fortran modules
  cudafor: 'cuda', cublas: 'cuda', cufft: 'cuda', curand: 'cuda', cusparse: 'cuda', cusolverdn: 'cuda',
};
const ATTR_PREFIX = new Set(['pure', 'impure', 'elemental', 'recursive', 'non_recursive', 'simple']);
// units have pages of their own, too long for a source block
const UNITS = new Set(['module', 'submodule', 'program', 'blockdata']);
// a kind or type name that can link: an identifier, not `8`, `kind(1d0)` or `*`
const IDENT = /^[A-Za-z][A-Za-z0-9_]*$/;
// the intrinsic types whose kind may be a named constant
const KINDED = new Set(['integer', 'real', 'complex', 'logical', 'character']);
// control characters other than tab, which a source block drops
const CONTROLS = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F]/g;
// Intel oneMKL's modules: code that uses one links its BLAS, LAPACK and ScaLAPACK routines to MKL's pages
const MKL_MODULE = /^(?:lapack95|blas95|f95_precision|mkl_\w+)$/i;
const FORTRAN_MODULES = new Set(['iso_fortran_env', 'iso_c_binding', 'ieee_arithmetic', 'ieee_exceptions',
  'ieee_features']);

/** The anchor of an entity on its page: lower-case name; operators get fixed slugs. */
export function anchorOf(e) {
  const n = (e.name || '').toLowerCase();
  let m = /^operator\s*\(\s*(.+?)\s*\)$/.exec(n);
  if (m) return `operator-${OPS[m[1]] ?? m[1].replace(/\./g, '').replace(/[^a-z0-9]+/g, '-')}`;
  if (/^assignment\s*\(/.test(n)) return 'assignment';
  m = /^(read|write)\s*\(\s*(\w+)\s*\)$/.exec(n);
  if (m) return `${m[1]}-${m[2]}`;
  if (!n) return `${e.kind}-${(e.id.split(':@')[1] ?? '1').replace(/\D.*$/, '')}`;
  return n.replace(/[^a-z0-9_]+/g, '-');
}

/**
 * Builds the page model. `diagnostics` holds a `page-over-budget` note (severity info) for each page still over the
 * page budget; `split` how many pages were split, into how many parts, and how many times the pages were rendered.
 * @param {import('../../types/index.d.ts').FortranIR} ir
 * @param {PageOptions} [opts]
 * @returns {{ pages: Array<{ path: string, url: string, title: string, mdx: string }>, metas: Array<{ path: string, data: object }>,
 *   diagnostics: Array<{ code: string, severity: 'info', file: string, line: number, message: string }>,
 *   split: { pages: number, parts: number, passes: number } }}
 */
export function buildPages(ir, opts = {}) {
  const base = (opts.baseUrl ?? '/docs/api').replace(/\/$/, '');
  const display = new Set(opts.display ?? ['public', 'protected']);
  const E = ir.entities;
  const all = Object.values(E);
  const children = (e) => (e.children ?? []).map((id) => E[id]).filter(Boolean);
  // the interface bodies of separate module procedures by lower-case name, in the IR's order (findInterface)
  let separateBodies = null;
  // for the cards of library routines: the names the project defines (ownNames), whether it uses MKL (usesMkl), the
  // dummy arguments each caller sees (dummiesOf)
  let projectNames = null;
  let mkl = null;
  const dummies = new Map();
  // the registry in the pages: the link providers the site chose (checked first, so that a wrong one throws before any
  // work), and whether library names have cards
  const links = linkProviders(opts.hpc?.links);
  if (opts.hpc?.cards !== undefined && typeof opts.hpc.cards !== 'boolean') {
    throw new TypeError(`hpc.cards takes true or false, not ${JSON.stringify(opts.hpc.cards)}`);
  }
  const cards = opts.hpc?.cards !== false;
  const search = opts.search ?? 'auto';
  if (!['auto', ...SEARCH_LEVELS].includes(search)) {
    throw new TypeError(`search takes auto, full, arguments or entities, not ${JSON.stringify(opts.search)}`);
  }
  // the page budget, in bytes of MDX; null: no page splits
  const budget = budgetOf(opts.split);
  // a separate module procedure has the access of the interface body that declares it
  const accessOf = (e) => e.access ?? (e.scope === 'separate' ? findInterface(e)?.access : undefined);
  const shown = (e) => {
    // a procedure's internal procedures have no access of their own: they are shown where their host is
    const host = e.kind === 'procedure' && e.scope === 'internal' ? E[e.parent] : null;
    if (host?.kind === 'procedure') return shown(host);
    const a = accessOf(e);
    return !a || display.has(a);
  };

  // ---- pages and where each entity lives
  const plan = [];
  // a unit's slug: its name; the second of a name takes its kind (miniweather-program), and the later ones a number
  // after that, behind an underscore (miniweather-program_2, miniweather-program_3), never one number after another.
  // A slug that has its kind already takes only the number: a unit named index takes its kind first, as index is the
  // folder's own page (module-index, module-index_2), and an unnamed block data is named by its kind (blockdata,
  // blockdata_2). No slug ends in -<number>, which a group's name can (a file fft-2.f90): fumadocs' search gives a
  // page's records the ids <url>-0, <url>-1, …, so such a page could share its id with another page's record, and the
  // site's build would stop. Such a name takes its kind too (fft-2-procedures). The parts of a split page are named by
  // the same rule, in their folder (split.js).
  const slug = slugger();
  const units = all.filter((e) => !e.parent && e.kind !== 'procedure');
  const RANK = { module: 0, submodule: 1, program: 2, blockdata: 3 };
  units.sort((a, b) => (RANK[a.kind] ?? 9) - (RANK[b.kind] ?? 9) || a.name.localeCompare(b.name));
  for (const u of units) plan.push({ unit: u, slug: slug(u.name || (u.kind === 'program' ? 'main' : u.kind), u.kind) });
  // external procedures: by \ingroup, else by file
  const groups = new Map();
  for (const e of all) {
    if (e.parent || e.kind !== 'procedure') continue;
    const group = renderDoc(e.doc?.blocks, { name: e.name }).group ?? path.basename(e.file).replace(/\.[^.]+$/, '');
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group).push(e);
  }
  for (const [group, list] of [...groups].sort((a, b) => a[0].localeCompare(b[0]))) {
    list.sort((a, b) => a.name.localeCompare(b.name));
    plan.push({ group, procs: list, slug: slug(group, 'procedures') });
  }

  // ---- the resolver: every entity that gets a heading, by lower-case name (hidden ones are not linked to)
  const where = new Map(); // id -> url
  const index = new Map(); // lower-case name -> [{ url, page, kind, id }]
  const addName = (name, url, page, kind, id) => {
    if (!name) return;
    const k = name.toLowerCase();
    if (!index.has(k)) index.set(k, []);
    index.get(k).push({ url, page, kind, id });
  };
  const add = (e, url, page) => {
    where.set(e.id, url);
    addName(e.name, url, page, e.kind, e.id);
  };
  // ---- anchors: each headed entity's, unique on its page. The first entity in page order keeps the plain anchor
  // (#point for the type, #point-interface for a generic interface of the same name), and the section headings keep
  // theirs; a second entity of the same kind is numbered.
  const anchorFor = new Map();
  const SECTION_SLUGS = ['types', 'interfaces', 'procedures', 'internal-procedures', 'variables', 'enumerations'];
  const headed = (p) => {
    if (!p.unit) return p.procs;
    const kids = children(p.unit);
    return [
      ...kids.filter((c) => c.kind === 'type' && shown(c)),
      ...kids.filter((c) => c.kind === 'interface').flatMap((i) => (i.ikind === 'abstract' || i.ikind === 'explicit'
        ? children(i).filter((b) => b.kind === 'procedure' && shown(b)) : shown(i) ? [i] : [])),
      ...kids.filter((c) => c.kind === 'procedure' && c.scope !== 'internal' && shown(c)),
      ...kids.filter((c) => c.kind === 'procedure' && c.scope === 'internal'),
      ...kids.filter((c) => c.kind === 'variable' && shown(c)),
      ...kids.filter((c) => c.kind === 'enum'),
    ];
  };
  for (const p of plan) {
    const taken = new Map(SECTION_SLUGS.map((s) => [s, 'section']));
    for (const e of headed(p)) {
      const b = anchorOf(e);
      let a = b;
      if (taken.has(a) && taken.get(a) !== e.kind) a = `${b}-${e.kind}`;
      for (let k = 2; taken.has(a); k++) a = `${b}-${k}`;
      taken.set(a, e.kind);
      anchorFor.set(e.id, a);
    }
  }
  const anchor = (e) => anchorFor.get(e.id) ?? anchorOf(e);

  // ---- URLs: an entity's heading is on its unit's page, <base>/<slug>#<anchor>, or, once the page is split, on the
  // part that holds it, <base>/<slug>/<part>#<anchor>. The unit keeps its URL (its index page's), and a name's hits
  // keep the unit's URL as their page, which link resolution prefers. Each pass of the split sets them anew.
  for (const p of plan) p.url = `${base}/${p.slug}`;
  const partOf = new Map(); // id -> the slug of the part that holds the entity's heading
  const locate = () => {
    where.clear();
    index.clear();
    for (const p of plan) {
      const pageUrl = p.url;
      const at = (e) => `${pageUrl}${partOf.has(e.id) ? `/${partOf.get(e.id)}` : ''}#${anchor(e)}`;
      const onPage = (e) => add(e, at(e), pageUrl);
      if (p.unit) {
        add(p.unit, pageUrl, pageUrl);
        for (const c of children(p.unit)) {
          if (c.kind === 'interface' && (c.ikind === 'abstract' || c.ikind === 'explicit')) {
            for (const b of children(c)) if (shown(b)) onPage(b);
          } else if (c.kind === 'enum') {
            // an enum's enumerators are module names: they link to the enum
            onPage(c);
            for (const x of c.enumerators) if (!x.access || display.has(x.access)) addName(x.name, at(c), pageUrl, 'enumerator', c.id);
          } else if (shown(c)) onPage(c);
        }
      } else for (const e of p.procs) onPage(e);
    }
  };
  locate();
  let current = '';
  const pick = (hits) => (hits.find((h) => h.page === current) ?? hits[0]).url;
  // [[name]] and [[name:child]]: the child is looked for among the children of `name` only
  const resolve = (name, child) => {
    const hits = index.get(String(name).toLowerCase()) ?? [];
    if (child) {
      const want = String(child).toLowerCase();
      for (const h of hits) {
        const c = children(E[h.id] ?? {}).find((x) => x.name?.toLowerCase() === want);
        // a component or a binding has no heading of its own: its type's anchor stands for it
        if (c) return where.get(c.id) ?? h.url;
      }
    }
    return hits.length ? pick(hits) : null;
  };

  // ---- graphs, drawn per entity when its section is written. A node links to the entity's heading; a generic's
  // interface body and a type-bound procedure are documented under their generic's and their type's, and a
  // procedure's internal procedures in its own entry.
  const graphUrl = (e) => {
    if (where.has(e.id)) return where.get(e.id);
    const p = E[e.parent];
    const under = e.kind === 'binding'
      || (e.kind === 'procedure' && ((e.scope === 'interface' && p?.kind === 'interface')
        || (e.scope === 'internal' && p?.kind === 'procedure')));
    return (under && p && where.get(p.id)) || null;
  };
  const graphOpts = opts.graphs && typeof opts.graphs === 'object' ? opts.graphs : {};
  // the libraries of routines called by name: the site's classify, else the registry's (a project's own routine of
  // that name is the project's either way: buildGraphs asks only for names the project does not define). A CALL names
  // a subroutine: `call reshape` is ScaLAPACK's, a function reference of reshape the intrinsic
  const classify = typeof graphOpts.classify === 'function' ? graphOpts.classify
    : (n, how) => classifyLibrary(n, { subroutine: !!how?.subroutine });
  let graphs = null;
  // `calls: false` (--graphs units): no procedure's or generic's call graph; a program's stays, with the unit graphs
  let callGraphs = null;
  // drawn anew for each pass of the split, as the graphs keep the URLs of the nodes they have drawn
  const drawGraphs = () => {
    graphs = opts.graphs === false ? null : buildGraphs(ir, {
      url: graphUrl, shown, classify, depth: graphOpts.depth, maxNodes: graphOpts.maxNodes,
    });
    callGraphs = graphs && graphOpts.calls !== false ? graphs : null;
  };
  drawGraphs();
  /** A graph card around a ```mermaid block, open or collapsed; nothing when there is no graph. */
  const graphCard = (title, mermaid, collapsed = false) => {
    if (!mermaid) return '';
    let f = '```';
    while (mermaid.includes(f)) f += '`';
    const tag = `<FortranGraph${attr('title', title)}${attr('collapsed', collapsed)}>`;
    return `${tag}\n\n${f}mermaid\n${mermaid}\n${f}\n\n</FortranGraph>`;
  };

  // ---- scopes: where a kind name or a derived type named in a declaration comes from, for the rows' refs
  const lc = (s) => String(s ?? '').toLowerCase();
  const modules = new Map();
  const submodules = new Map();
  for (const e of all) {
    if (e.parent) continue;
    if (e.kind === 'module' && !modules.has(lc(e.name))) modules.set(lc(e.name), e);
    const key = `${lc(e.ancestor)}:${lc(e.name)}`;
    if (e.kind === 'submodule' && !submodules.has(key)) submodules.set(key, e);
  }
  // an entity, its hosts and its unit; after a submodule, its parent submodules and its module, whose names it sees
  const scopeChain = (e) => {
    const chain = [];
    const seen = new Set();
    let x = e;
    while (x && !seen.has(x.id)) {
      seen.add(x.id);
      chain.push(x);
      if (x.parent) x = E[x.parent];
      else if (x.kind === 'submodule') {
        const parentSub = x.parentSubmodule && submodules.get(`${lc(x.ancestor)}:${lc(x.parentSubmodule)}`);
        x = parentSub || modules.get(lc(x.ancestor));
      } else x = null;
    }
    return chain;
  };
  const declaredIn = (unit, key, want) => children(unit)
    .find((c) => lc(c.name) === key && c.kind === (want === 'type' ? 'type' : 'variable'));
  // a name the use statements of x give: a project entity (followed through the modules that pass it on), a name of
  // an intrinsic module, a type or kind of a library module the registry knows (mpi_f08's MPI_Comm, omp_lib's
  // omp_lock_kind), a module outside the project that is known to give it, or null
  const fromUses = (x, key, want, seen) => {
    for (const u of x.uses ?? []) {
      const mod = lc(u.module);
      let item;
      if (u.only) {
        item = u.only.find((i) => lc(i.local ?? i.name) === key);
        if (!item) continue;
      } else {
        item = u.renames?.find((i) => lc(i.local ?? i.name) === key);
        // a name renamed here is not visible under its own name as well
        if (!item && u.renames?.some((i) => i.local && lc(i.name) === key)) continue;
      }
      const remote = item ? lc(item.name) : key;
      const project = u.nature === 'intrinsic' ? undefined : modules.get(mod);
      if (project) {
        // modules that use each other: each is asked for a name once
        const visit = `${project.id}\0${remote}`;
        if (seen.has(visit)) continue;
        seen.add(visit);
        const d = declaredIn(project, remote, want);
        if (d && accessOf(d) !== 'private') return { entity: d };
        const r = d ? null : fromUses(project, remote, want, seen);
        if (r) return r;
      } else if (u.nature !== 'non_intrinsic' && Object.hasOwn(INTRINSIC_MODULES, mod)) {
        if (item || Object.hasOwn(INTRINSIC_MODULES[mod].names, remote)) {
          return { intrinsic: mod, name: item?.name ?? remote, renamed: !!item?.local, use: u, at: x };
        }
      } else {
        // a plain use of mpi_f08 or omp_lib gives the names the registry lists for it, as an only list does; so does
        // `use, intrinsic :: omp_lib`, as gfortran keeps its OpenMP modules with the intrinsic ones
        const library = cards ? moduleName(mod, remote, want, { links }) : null;
        if (library) return { library, renamed: !!item?.local, use: u, at: x };
        if (item) return { outside: mod };
      }
    }
    return null;
  };
  const lookupName = (name, want, scope) => {
    const key = lc(name);
    for (const x of scopeChain(scope)) {
      // a component's kind may be a kind parameter of its type
      if (want === 'kind' && x.kind === 'type') {
        const p = x.params?.find((q) => lc(q.name) === key);
        if (p) return { param: p };
      }
      if (x.kind === 'module' || x.kind === 'submodule') {
        const d = declaredIn(x, key, want);
        if (d) return { entity: d };
      }
      const r = fromUses(x, key, want, new Set());
      if (r) return r;
    }
    return null;
  };
  // hover text is plain text: a doc's summary without its markup
  const summaries = new WeakMap();
  const summaryOf = (x) => {
    if (!summaries.has(x)) {
      const how = { resolve, name: x.name, math: opts.math, include: opts.include, aliases: opts.aliases };
      const s = x.doc?.blocks?.length ? plainText(renderDoc(x.doc.blocks, how).summary) : '';
      summaries.set(x, s ? clip(s, 200) : '');
    }
    return summaries.get(x);
  };
  // the whole summary as plain text, for an index row and the description of a part of a group
  const plainSummaries = new WeakMap();
  const plainSummary = (x) => {
    if (!plainSummaries.has(x)) {
      const how = { resolve, name: x.name, math: opts.math, include: opts.include, aliases: opts.aliases };
      plainSummaries.set(x, x.doc?.blocks?.length ? plainText(renderDoc(x.doc.blocks, how).summary) : '');
    }
    return plainSummaries.get(x);
  };
  const withDetail = (ref, detail) => (detail ? { ...ref, detail } : ref);
  const entityRef = (e) => {
    const href = where.get(e.id);
    if (!href) return null;
    return withDetail({ href, title: clip(e.kind === 'type' ? typeDecl(e) : varDecl(e), 100) }, summaryOf(e));
  };
  const intrinsicRef = (written, hit) => {
    const mod = INTRINSIC_MODULES[hit.intrinsic];
    const key = lc(hit.name);
    const meaning = Object.hasOwn(mod.names, key) ? mod.names[key] : null;
    return {
      href: mod.url,
      title: lc(written) === key ? written : `${written} ⇒ ${hit.name}`,
      detail: meaning ?? `A named constant of the intrinsic module ${hit.intrinsic}`,
      note: `${hit.renamed ? 'Renamed in' : 'From'} the use statement at ${shownPath(hit.at.file)}:${hit.use.line}`,
    };
  };
  // mpi_f08's MPI_Comm, omp_lib's omp_lock_kind: the registry's line on it and its page, and the module it comes from
  const libraryRef = (written, hit) => {
    const { name, summary, href } = hit.library;
    const ref = href ? { href } : {};
    ref.title = lc(written) === lc(name) ? written : `${written} ⇒ ${name}`;
    if (summary) ref.detail = summary;
    const at = `${shownPath(hit.at.file)}:${hit.use.line}`;
    ref.note = `${hit.renamed ? 'Renamed in' : 'From'} the use of ${hit.use.module} at ${at}`;
    return ref;
  };
  const refCache = new Map();
  // the card for a kind name or a derived type: 1. an entity with a heading, 2. a name of an intrinsic module or of a
  // library module the registry knows, 3. nothing. A name the scope does not explain (declared where the model does
  // not look) is looked up by name.
  const refOf = (name, want, scope) => {
    const key = `${want}\0${name}\0${scope?.id ?? ''}\0${current}`;
    if (refCache.has(key)) return refCache.get(key);
    const hit = scope ? lookupName(name, want, scope) : null;
    let ref = null;
    if (hit?.entity) ref = entityRef(hit.entity);
    else if (hit?.param) {
      const p = hit.param;
      const init = p.init !== undefined ? ` = ${p.init}` : '';
      const title = `${prettyType(p.type) ?? 'integer'}, ${p.attr ?? 'kind'} :: ${p.name}${init}`;
      ref = withDetail({ title }, summaryOf(p));
    } else if (hit?.intrinsic) ref = intrinsicRef(name, hit);
    else if (hit?.library) ref = libraryRef(name, hit);
    else if (!hit) {
      const fits = (h) => (want === 'type' ? h.kind === 'type' : h.kind === 'variable' && E[h.id]?.parameter);
      const hits = (index.get(lc(name)) ?? []).filter(fits);
      if (hits.length) ref = entityRef(E[(hits.find((h) => h.page === current) ?? hits[0]).id]);
    }
    refCache.set(key, ref);
    return ref;
  };
  // the type a type extends, as the type's scope sees the name (use, only, renames, host association) and as the
  // inheritance graph draws it; null for a type from outside the project. A name the scope does not explain (a type a
  // program declares: lookupName reads only modules' and submodules' declarations) is looked up by name, on this page
  // first.
  const parentOf = (t) => {
    if (!t.extends) return null;
    const hit = lookupName(t.extends, 'type', t);
    if (hit) return hit.entity ?? null;
    const key = lc(t.extends);
    const hits = (index.get(key) ?? []).filter((h) => h.kind === 'type');
    if (hits.length) return E[(hits.find((h) => h.page === current) ?? hits[0]).id];
    return all.find((x) => x.kind === 'type' && lc(x.name) === key) ?? null;
  };
  // the values given to the kind parameters of a parameterised type: `dp` in class(banded_matrix(k=dp, kl=*, ku=*))
  const kindParams = (t, scope) => {
    if (!t.params || !IDENT.test(t.kind ?? '')) return [];
    const hit = lookupName(t.kind, 'type', scope);
    const type = hit?.entity ?? (hit ? null : all.find((x) => x.kind === 'type' && lc(x.name) === lc(t.kind)));
    if (!type?.params?.length) return [];
    const out = [];
    splitTop(t.params, ',').forEach((item, i) => {
      const m = /^\s*(?:([A-Za-z]\w*)\s*=(?!=))?\s*([\s\S]*?)\s*$/.exec(item);
      const p = m[1] ? type.params.find((q) => lc(q.name) === lc(m[1])) : type.params[i];
      if (p?.attr === 'kind') out.push(m[2]);
    });
    return out;
  };
  /** A row's refs: its type's kind name, or its derived type and the kinds that type is given. */
  const refsFor = (t, scope) => {
    if (!t || t.implicit) return undefined;
    const refs = {};
    const ref = (name, want) => {
      if (!IDENT.test(name) || Object.hasOwn(refs, name)) return;
      const r = refOf(name, want, scope);
      if (r) refs[name] = r;
    };
    if (t.base === 'type' || t.base === 'class') {
      if (t.kind) ref(t.kind, 'type');
      for (const k of kindParams(t, scope)) ref(k, 'kind');
    } else if (KINDED.has(t.base) && t.kind) ref(t.kind, 'kind');
    return Object.keys(refs).length ? refs : undefined;
  };

  // ---- source blocks: an entity's own lines, each file read once
  const embed = typeof opts.readSource === 'function' && opts.source !== 'link';
  // Infinity is a number too: no cap
  const cap = opts.sourceMaxLines;
  const maxLines = typeof cap === 'number' && !Number.isNaN(cap) ? cap : 400;
  const texts = new Map();
  const linesOf = (file) => {
    if (!texts.has(file)) {
      let text = null;
      try {
        text = opts.readSource(file);
      } catch {
        // unreadable: the entity links to its lines instead
      }
      // lines as the parser numbers them: a carriage return alone ends no line (CONTROLS drops it)
      texts.set(file, typeof text === 'string' ? text.replace(/^\uFEFF/, '').split(/\r?\n/) : null);
    }
    return texts.get(file);
  };
  // fixed form is shown as f77; a file another includes is read in the form of the file that includes it
  const forms = new Map();
  for (const f of ir.files) if (f.form) forms.set(f.path, f.form);
  for (const f of ir.files) for (const inc of f.includes ?? []) if (f.form && !forms.has(inc)) forms.set(inc, f.form);
  const sourceBlock = (e) => {
    if (!embed || UNITS.has(e.kind) || !(e.line > 0)) return '';
    const end = e.lineEnd ?? e.line;
    if (end < e.line || end - e.line + 1 > maxLines) return '';
    const lines = linesOf(e.file);
    if (!lines || end > lines.length) return '';
    const code = lines.slice(e.line - 1, end).map((l) => l.replace(CONTROLS, '')).join('\n');
    if (!code.trim()) return '';
    let f = '```';
    while (code.includes(f)) f += '`';
    return `${f}${forms.get(e.file) === 'fixed' ? 'f77' : 'f90'} lineNumbers=${e.line}\n${code}\n${f}`;
  };

  // ---- rendering helpers
  let seq = 0;
  const docOf = (x, name) => renderDoc(x?.doc?.blocks, { resolve, name, math: opts.math, ns: `n${++seq}`, include: opts.include, aliases: opts.aliases });
  const repoHref = (e) => {
    if (!opts.repo?.url) return undefined;
    const file = [opts.repo.root, e.file].filter(Boolean).join('/').replace(/\/+/g, '/');
    const lines = e.lineEnd && e.lineEnd !== e.line ? `#L${e.line}-L${e.lineEnd}` : `#L${e.line}`;
    return `${opts.repo.url.replace(/\/$/, '')}/blob/${opts.repo.rev ?? 'main'}/${file}${lines}`;
  };
  function shownPath(file) {
    return [opts.sourceRoot, file].filter(Boolean).join('/');
  }
  const source = (e) => {
    const lines = attr('line', e.line) + (e.lineEnd && e.lineEnd !== e.line ? attr('lineEnd', e.lineEnd) : '');
    const tag = `<FortranSource${attr('file', shownPath(e.file))}${lines}${attr('href', repoHref(e))}`;
    const code = sourceBlock(e);
    return code ? `${tag}>\n\n${code}\n\n</FortranSource>` : `${tag} />`;
  };
  const badges = (list) => (list.length ? `<FortranBadges>\n${list.map((b) => `<FortranBadge${attr('kind', b.kind)}${attr('label', b.label)}${attr('conditional', b.conditional)}${attr('title', b.title)} />`).join('\n')}\n</FortranBadges>` : '');
  const link = (name) => {
    const url = resolve(name);
    return url ? `[${inlineCode(name)}](${url})` : inlineCode(name);
  };
  // subroutine or function; a separate module procedure written `module procedure` is what its interface says
  const procKind = (e) => {
    const proc = e.proc === 'procedure' ? findInterface(e)?.proc : e.proc;
    return proc === 'function' ? 'function' : 'subroutine';
  };
  // what a headed entity is, in the words of the table of contents' letters
  const kindWord = (e) => {
    if (e.kind === 'procedure') return procKind(e);
    if (e.kind === 'variable') return e.parameter ? 'parameter' : 'variable';
    return e.kind;
  };

  // ---- rendering: a unit's or a group's head, and its entities' sections by section, with the pass's URLs
  const render = (p) => {
    current = p.url;
    seq = 0;
    const { head, sections } = p.unit ? unitPage(p.unit) : groupPage(p);
    const title = p.unit ? p.unit.name || 'main program' : p.group;
    const desc = p.unit ? plainText(docOf(p.unit, p.unit.name).summary)
      : p.procs.length === 1 ? plainText(docOf(p.procs[0], p.procs[0].name).summary) || `The external procedure ${p.procs[0].name}`
        : `External procedures: ${p.procs.map((e) => e.name).join(', ')}`;
    // the entities in page order, each with its section's title ('' on a page of external procedures)
    const items = sections.flatMap((s) => s.items.map((x) => ({ ...x, section: s.title })));
    return { head, sections, items, title, desc };
  };

  // ---- the split (SPEC §1.1). Pass 1 renders every page with the URLs of whole pages, and the entities of a page
  // over the budget are packed into parts by those sizes, up to the budget less RESERVE. Pass 2 renders with the parts'
  // URLs, which are longer: a unit with a part over the budget is packed again by these sizes, with the room its parts
  // take besides their entities as measured, and a page they took over the budget is split. Pass 3 renders those; what
  // is still over the budget is reported (page-over-budget). A reference with no page over the budget renders once.
  const parts = new Map(); // plan entry -> [{ slug, items: indices into its entities in page order }]
  let rendered = plan.map(render);
  let passes = 1;
  if (budget) {
    // a page as written, with the longest search level while the reference's is not known
    const sized = (d) => bytes(`${d.front(search === 'auto' ? 'arguments' : search)}\n${d.mdx}`);
    // an entity's share of a page: its section, the blank line before it and its line in the front matter's toc
    const share = (x) => bytes(x.text) + 2 + bytes(tocLine(x.e));
    for (let pass = 1; pass < 3; pass++) {
      let moved = false;
      plan.forEach((p, k) => {
        const r = rendered[k];
        if (!r.items.length) return;
        const now = parts.get(p);
        let reserve = RESERVE;
        if (!now) {
          if (sized(wholePage(p, r)) <= budget) return;
        } else {
          // a part of one entity over the budget is reported, not packed again: no packing makes it smaller
          const onParts = partPages(p, r, now);
          if (onParts.every((d) => d.items.length === 1 || sized(d) <= budget)) return;
          for (const d of onParts) reserve = Math.max(reserve, sized(d) - d.items.reduce((n, x) => n + share(x), 0));
        }
        const groups = pack(r.items.map(share), budget - reserve);
        if (now && groups.map((g) => g.join()).join(';') === now.map((x) => x.items.join()).join(';')) return;
        // each part is named by its first entity's anchor, by the rule of the slugs, in the unit's folder
        const name = slugger();
        const list = groups.map((g) => ({ slug: name(anchor(r.items[g[0]].e), kindWord(r.items[g[0]].e)), items: g }));
        parts.set(p, list);
        for (const part of list) for (const i of part.items) partOf.set(r.items[i].e.id, part.slug);
        moved = true;
      });
      if (!moved) break;
      locate();
      refCache.clear();
      drawGraphs();
      rendered = plan.map(render);
      passes++;
    }
  }

  // the pages in the plan's order, a whole page or a split one's index page and parts, each with its front matter
  // but for the search level, which the whole reference's text decides
  const drafts = [];
  plan.forEach((p, k) => {
    const list = parts.get(p);
    if (list) drafts.push(indexPage(p, rendered[k]), ...partPages(p, rendered[k], list));
    else drafts.push(wholePage(p, rendered[k]));
  });
  current = `${base}`;
  drafts.unshift(overviewPage());
  // every page's fortran.search: the level asked for, or the richest within the search index's budget (search.js)
  const { level } = searchLevel(drafts, search);
  const pages = drafts.map((d) => ({ path: d.path, url: d.url, title: d.title, mdx: `${d.front(level)}\n${d.mdx}` }));
  // what is over the budget at the end: a part of one entity, which is never split, and what the passes left
  const diagnostics = [];
  if (budget) {
    drafts.forEach((d, k) => {
      const n = bytes(pages[k].mdx);
      if (!d.subject || n <= budget) return;
      const why = d.alone ? `: it holds one entity, ${d.alone}, which is never split`
        : d.bare ? ': it has no entity to move to a part' : '';
      diagnostics.push({
        code: 'page-over-budget', severity: 'info', file: d.subject.file, line: d.subject.line ?? 0,
        message: `${d.path} is ${n.toLocaleString('en-GB')} bytes of MDX, over the page budget of `
          + `${budget.toLocaleString('en-GB')}${why}`,
      });
    });
  }

  const sep = (t) => `---${t}---`;
  const sectionOf = (kinds, label) => {
    const list = plan.filter((p) => (p.unit ? kinds.includes(p.unit.kind) : kinds.includes('procedures')));
    return list.length ? [sep(label), ...list.map((p) => p.slug)] : [];
  };
  const metas = [{
    path: 'meta.json',
    data: {
      title: opts.title ?? 'API reference',
      ...(opts.defaultOpen ? { defaultOpen: true } : {}),
      pages: ['index', ...sectionOf(['module'], 'Modules'), ...sectionOf(['submodule'], 'Submodules'), ...sectionOf(['program'], 'Programs'), ...sectionOf(['blockdata'], 'Block data'), ...sectionOf(['procedures'], 'Procedures')],
    },
  }];
  // a split page's folder lists its parts in order; its index page is the folder's own page (sidebar option B)
  plan.forEach((p, k) => {
    const list = parts.get(p);
    if (list) metas.push({ path: `${p.slug}/meta.json`, data: { title: rendered[k].title, pages: list.map((x) => x.slug) } });
  });
  const split = { pages: parts.size, parts: [...parts.values()].reduce((n, list) => n + list.length, 0), passes };
  return { pages, metas, diagnostics, split };

  // ------------------------------------------------------------ pages of a unit or a group

  /** A unit's or a group's page, whole: its head, then each section's heading and its entities' sections. */
  function wholePage(p, r) {
    const body = [...r.head, ...r.sections.flatMap((s) => [s.title && `## ${s.title}`, ...s.items.map((x) => x.text)])]
      .filter(Boolean).join('\n\n');
    const toc = headed(p).map((e) => [anchor(e), kindWord(e)]);
    return {
      path: `${p.slug}.mdx`,
      url: p.url,
      title: r.title,
      description: r.desc ? clip(r.desc) : '',
      front: (search) => frontMatter(r.title, r.desc, kindOf(p), toc, search),
      mdx: `${banner(p.unit ? [p.unit] : p.procs)}\n\n${body.trim()}\n`,
      subject: p.unit ?? p.procs[0],
      bare: !r.items.length,
    };
  }

  /**
   * A split page's index page, at the page's URL: its head unchanged, then each section's `##` heading over a
   * FortranIndex table with a row per entity (a page of external procedures has its table under Procedures).
   */
  function indexPage(p, r) {
    const summaries = r.items.length <= SUMMARY_LIMIT;
    const tables = r.sections.map((s) => `## ${s.title || 'Procedures'}\n\n${indexTable(s.items, summaries)}`);
    const body = [...r.head, ...tables].filter(Boolean).join('\n\n');
    return {
      path: `${p.slug}/index.mdx`,
      url: p.url,
      title: r.title,
      description: r.desc ? clip(r.desc) : '',
      front: (search) => frontMatter(r.title, r.desc, kindOf(p), [], search, { split: true }),
      mdx: `${banner(p.unit ? [p.unit] : p.procs)}\n\n${body.trim()}\n`,
      subject: p.unit ?? p.procs[0],
    };
  }

  /**
   * An index table, Name | Kind | Summary (Summary left out over SUMMARY_LIMIT entities): the entity's old anchor as
   * the id of an empty span, where an old link lands, and its name linked to its heading on its part; its kind, as the
   * toc words it; its summary as plain text, at most 160 code points. The blank lines inside FortranIndex make MDX read
   * the table as Markdown.
   */
  function indexTable(items, summaries) {
    const rows = items.map(({ e }) => {
      const cells = [`<span id="${anchor(e)}" />[${inlineCode(titleOf(e))}](${where.get(e.id)})`, kindWord(e)];
      if (summaries) cells.push(escapeText(clipText(indexSummary(e)), { links: false }));
      return `| ${cells.join(' | ')} |`;
    });
    const head = summaries ? '| Name | Kind | Summary |\n| --- | --- | --- |' : '| Name | Kind |\n| --- | --- |';
    return `<FortranIndex>\n\n${head}\n${rows.join('\n')}\n\n</FortranIndex>`;
  }

  /**
   * A split page's parts, each its own page: the banner, the line "Part of <unit>: <first> to <last>.", then the
   * sections it holds, each under its `##` heading, the entities' sections as on the whole page.
   */
  function partPages(p, r, list) {
    return list.map((part) => {
      const items = part.items.map((i) => r.items[i]);
      const entities = items.map((x) => x.e);
      const range = rangeOf(titleOf(entities[0]), titleOf(entities[entities.length - 1]), entities.length);
      const title = `${r.title}: ${range}`;
      const blocks = [`Part of [${inlineCode(r.title)}](${p.url}): ${escapeText(range, { links: false })}.`];
      let section = null;
      for (const x of items) {
        if (x.section && x.section !== section) blocks.push(`## ${x.section}`);
        section = x.section;
        blocks.push(x.text);
      }
      // a part of a group says which procedures it holds, as the group's page does
      const desc = p.unit ? r.desc : groupSummary(entities);
      const toc = entities.map((e) => [anchor(e), kindWord(e)]);
      return {
        path: `${p.slug}/${part.slug}.mdx`,
        url: `${p.url}/${part.slug}`,
        title,
        description: desc ? clip(desc) : '',
        front: (search) => frontMatter(title, desc, kindOf(p), toc, search, { part: p.slug }),
        mdx: `${banner(p.unit ? [p.unit] : entities)}\n\n${blocks.join('\n\n').trim()}\n`,
        items,
        subject: entities.length === 1 ? entities[0] : p.unit ?? entities[0],
        alone: entities.length === 1 ? titleOf(entities[0]) : '',
      };
    });
  }

  /** A page's first line: the files it was generated from, and not to edit it. */
  function banner(list) {
    const origin = [...new Set(list.map((e) => e.file))].join(', ');
    return `{/* Generated by fumadocs-fortran from ${origin.replace(/\*\//g, '* /')}. Do not edit. */}`;
  }

  /** The kind a page's front matter gives: its unit's, or `procedures` for a page of external procedures. */
  function kindOf(p) {
    return p.unit ? p.unit.kind : 'procedures';
  }

  /** An entity's heading as written: its name; an unnamed enum is titled by its enumerators. */
  function titleOf(e) {
    if (e.kind === 'enum' && !e.name) return e.enumerators.map((x) => x.name).join(', ') || 'enumeration';
    return e.name;
  }

  /** An entity's line in the front matter's toc, as frontMatter writes it, with its line break. */
  function tocLine(e) {
    return `    ${yamlString(anchor(e))}: ${yamlString(kindWord(e))}\n`;
  }

  /** An entity's summary as plain text, for its index row: its doc's, or a separate module procedure's interface's. */
  function indexSummary(e) {
    const own = plainSummary(e);
    if (own || e.scope !== 'separate') return own;
    const iface = findInterface(e);
    return iface ? plainSummary(iface) : '';
  }

  /** The description of a page of external procedures, as the group's page has it, for these procedures. */
  function groupSummary(procs) {
    if (procs.length === 1) return plainSummary(procs[0]) || `The external procedure ${procs[0].name}`;
    return `External procedures: ${procs.map((e) => e.name).join(', ')}`;
  }

  // ------------------------------------------------------------ page bodies

  function overviewPage() {
    const card = (p) => {
      const summary = p.unit ? plainText(docOf(p.unit, p.unit.name).summary) : `${p.procs.length} external procedure${p.procs.length > 1 ? 's' : ''}: ${p.procs.map((e) => e.name).join(', ')}`;
      const title = p.unit ? p.unit.name || 'main program' : p.group;
      // the card is a link: its text is a JS string, not Markdown, so that no autolink nests in it
      return `<Card${attr('title', title)}${attr('href', p.url)}>\n{${JSON.stringify(summary || p.unit?.kind || '')}}\n</Card>`;
    };
    const parts = [];
    for (const [kinds, label] of [[['module'], 'Modules'], [['submodule'], 'Submodules'], [['program'], 'Programs'], [['blockdata'], 'Block data'], [['procedures'], 'Procedures']]) {
      const list = plan.filter((p) => (p.unit ? kinds.includes(p.unit.kind) : kinds.includes('procedures')));
      if (list.length) parts.push(`## ${label}\n\n<Cards>\n${list.map(card).join('\n')}\n</Cards>`);
    }
    const overview = graphCard('', graphs?.overview());
    if (overview) parts.push(`## Dependencies\n\n${overview}`);
    const files = ir.files.filter((f) => !f.skipped);
    const lines = files.reduce((n, f) => n + (f.lines ?? 0), 0);
    const intro = opts.description ?? `Generated by fumadocs-fortran from ${files.length} source file${files.length === 1 ? '' : 's'} (${lines.toLocaleString('en-GB')} lines).`;
    const title = opts.title ?? 'API reference';
    const description = plainText(intro);
    return {
      path: 'index.mdx',
      url: base,
      title,
      description,
      // the overview's fortran has the search level only: it is no unit's page
      front: (level) => `---\ntitle: ${yamlString(title)}\ndescription: ${yamlString(description)}\n`
        + `fortran:\n  search: ${yamlString(level)}\n---\n`,
      mdx: `{/* Generated by fumadocs-fortran. Do not edit. */}\n\n${parts.join('\n\n')}\n`,
    };
  }

  /**
   * A unit's page as its head (badges, doc, the submodule line, Uses, Calls, source, the dependency graph and a
   * program's call graph) and its sections, each a title and its entities' sections in page order (`{ e, text }`).
   */
  function unitPage(u) {
    const head = [];
    const kids = children(u);
    head.push(badges([{ kind: u.kind }, ...rollup(u)]));
    const doc = docOf(u, u.name);
    // the page's description already shows the summary under the title; a plain summary is not repeated
    let body = doc.body;
    // (only when the description holds the whole summary: it is cut at 300 characters, and has no markup)
    if (doc.summary && doc.summary.length <= 300 && body.startsWith(doc.summary) && plainText(doc.summary) === decodeText(doc.summary).replace(/\s+/g, ' ').trim()) {
      body = body.slice(doc.summary.length).trim();
    }
    if (body) head.push(body);
    if (u.kind === 'submodule') head.push(`Submodule of ${link(u.ancestor)}${u.parentSubmodule ? `, a descendant of ${link(u.parentSubmodule)}` : ''}.`);
    const uses = usesLine(u);
    if (uses) head.push(uses);
    if (u.calls?.length) head.push(callsLine(u));
    head.push(source(u));
    if (graphs) {
      head.push(graphCard('Dependencies', graphs.dependencies(u)));
      if (u.kind === 'program') head.push(graphCard('Call graph', graphs.calls(u), true));
    }
    const types = kids.filter((c) => c.kind === 'type' && shown(c));
    const ifaces = kids.filter((c) => c.kind === 'interface');
    const procs = kids.filter((c) => c.kind === 'procedure' && c.scope !== 'internal' && shown(c));
    const internals = kids.filter((c) => c.kind === 'procedure' && c.scope === 'internal');
    const vars = kids.filter((c) => c.kind === 'variable' && shown(c));
    const enums = kids.filter((c) => c.kind === 'enum');
    const sections = [];
    const section = (title, items) => {
      if (items.length) sections.push({ title, items });
    };
    section('Types', types.map((e) => ({ e, text: typeSection(e) })));
    section('Interfaces', ifaces.flatMap(interfaceSections));
    section('Procedures', procs.map((e) => ({ e, text: procSection(e) })));
    section(u.kind === 'program' ? 'Procedures' : 'Internal procedures', internals.map((e) => ({ e, text: procSection(e) })));
    section('Variables', vars.map((e) => ({ e, text: varSection(e) })));
    section('Enumerations', enums.map((e) => ({ e, text: enumSection(e) })));
    return { head, sections };
  }

  /** A page of external procedures: its head, the files they are from, and one untitled section of them. */
  function groupPage(p) {
    const head = [`External procedure${p.procs.length > 1 ? 's' : ''} from ${[...new Set(p.procs.map((e) => inlineCode(e.file)))].join(', ')}.`];
    return { head, sections: [{ title: '', items: p.procs.map((e) => ({ e, text: procSection(e) })) }] };
  }

  // ------------------------------------------------------------ sections

  function heading(e, text = e.name) {
    return `### ${escapeHeading(text)} [#${anchor(e)}]`;
  }

  function procSection(e, opt = {}) {
    const out = [heading(e)];
    out.push(fence(procSignature(e, opt)));
    out.push(badges(procBadges(e, opt)));
    const doc = docOf(e, e.name);
    // a separate module procedure takes its arguments and docs from its interface
    const iface = e.scope === 'separate' ? findInterface(e) : null;
    const args = e.args ?? iface?.args ?? [];
    const idoc = iface ? docOf(iface, iface.name) : null;
    // a doc written above an abstract or explicit interface block goes first, as FORD shows it
    if (opt.block) {
      const bdoc = docOf(opt.block, opt.block.name);
      if (bdoc.body) out.push(bdoc.body);
    }
    if (doc.body) out.push(doc.body);
    else if (idoc?.body) out.push(idoc.body);
    if (iface) {
      const block = E[iface.parent];
      const mod = E[block?.parent];
      out.push(`Implements ${inlineCode(iface.name)}, declared in ${block?.name ? `the interface ${link(block.name)} of ` : ''}${mod ? link(mod.name) : 'its module'}.`);
    }
    // argument docs: the procedure's own, else its interface's (by name), else \param
    const inherited = {};
    for (const a of iface?.args ?? []) {
      const d = docOf(a, a.name).body;
      if (d) inherited[a.name.toLowerCase()] = d;
    }
    // arguments taken from the interface are declared in the interface's scope
    out.push(argsList(args, e.args ? e : iface ?? e, {
      params: { ...(idoc?.params ?? {}), ...inherited, ...doc.params },
      intents: { ...(idoc?.paramIntents ?? {}), ...doc.paramIntents },
      called: new Set((e.calls ?? []).map((c) => lc(c.name))),
    }));
    const result = e.result ?? iface?.result;
    if (result && e.proc !== 'subroutine') {
      out.push(argsList([result], e.result ? e : iface ?? e, { title: 'Result', returns: doc.returns, result: true }));
    } else if (doc.returns) out.push(labelled('**Returns:**', doc.returns));
    if (e.calls?.length) out.push(callsLine(e));
    const uses = usesLine(e);
    if (uses) out.push(uses);
    if (callGraphs) out.push(graphCard('Call graph', callGraphs.calls(e), true));
    out.push(source(e));
    return out.filter(Boolean).join('\n\n');
  }

  function findInterface(e) {
    if (!separateBodies) {
      separateBodies = new Map();
      for (const x of all) {
        if (x.kind !== 'procedure' || x.scope !== 'interface' || !x.separate) continue;
        const k = x.name.toLowerCase();
        if (!separateBodies.has(k)) separateBodies.set(k, []);
        separateBodies.get(k).push(x);
      }
    }
    const ancestor = E[e.parent]?.ancestor?.toLowerCase();
    return (separateBodies.get(String(e.name ?? '').toLowerCase()) ?? [])
      .find((x) => !ancestor || x.id.startsWith(`module:${ancestor}/`));
  }

  /**
   * A FortranArgs table: `columns` names the optional columns some row fills (type, shape, intent, attrs, in that
   * order), then the rows. It is written even when empty, since no `columns` means all four.
   */
  function argsTable(title, rows) {
    if (!rows.length) return '';
    const columns = [
      rows.some((r) => r.type) && 'type',
      rows.some((r) => r.dims || r.codims) && 'shape',
      rows.some((r) => r.intent || r.result) && 'intent',
      rows.some((r) => r.optional || r.value || r.attrs || r.cond) && 'attrs',
    ].filter(Boolean).join(' ');
    const head = `<FortranArgs${title === 'Arguments' ? '' : attr('title', title)} columns="${columns}">`;
    return `${head}\n${cardsOnce(rows).map(argRow).join('\n')}\n</FortranArgs>`;
  }

  /** A row for a variable (argument, result, component or type parameter) declared in `scope`. */
  function varRow(a, scope, extra = {}) {
    return {
      name: a.name,
      type: prettyType(a.type),
      dims: a.dims ? `(${a.dims.join(',')})` : '',
      codims: a.codims ? `[${a.codims.join(',')}]` : '',
      intent: a.intent,
      optional: a.optional,
      value: a.value,
      attrs: attrsText(a),
      cond: a.cond ? prettyCond(a.cond) : '',
      decl: declOf(a),
      refs: refsFor(a.type, scope),
      ...extra,
    };
  }

  /** `called`: the lower-case names the procedure CALLs, which name dummy subroutines among its arguments. */
  function argsList(args, scope, opts = {}) {
    const { title = 'Arguments' } = opts;
    if (!args?.length) return '';
    return argsTable(title, args.map((a) => argRowOf(a, scope, opts)));
  }

  /** An argument's (or a result's) row, its doc from its own, else from `params`, else from `returns`. */
  function argRowOf(a, scope, opts = {}) {
    const { params = {}, returns, intents = {}, result = false, called } = opts;
    const key = a.name.toLowerCase();
    let doc = docOf(a, a.name).body || (Object.hasOwn(params, key) ? params[key] : '') || '';
    if (returns && !doc) doc = returns;
    // F77 code declares no INTENT: Doxygen's \param[in] says it (the declaration stays as written)
    const intent = a.intent ?? (Object.hasOwn(intents, key) ? intents[key] : undefined);
    // a dummy argument the procedure CALLs is a subroutine, which has no type: not the one the implicit rules give
    const sub = !!a.type?.implicit && !!called?.has(key);
    return varRow(sub ? { ...a, type: null } : a, scope, { intent, result, doc });
  }

  /**
   * The table of a variant group (variants.js): a row per argument of its first body, whose type lists the distinct
   * types of the group's bodies (`real(sp) | real(dp)`) and whose shape their distinct shapes (`(:), (:,:)`, a scalar
   * as `scalar`), with no declaration, and the refs of every body's type, each read in its own body's scope. `name`
   * names a table's one row (a result named after its function).
   */
  function mergedList(merged, bodies, opts = {}) {
    if (!merged.length) return '';
    return argsTable(opts.title, merged.map((m) => {
      const row = { ...argRowOf(m.first, bodies[0], opts), ...(opts.name ? { name: opts.name } : {}) };
      const refs = {};
      m.vars.forEach((v, k) => {
        for (const [name, ref] of Object.entries((v && refsFor(v.type, bodies[k])) ?? {})) {
          if (!Object.hasOwn(refs, name)) refs[name] = ref;
        }
      });
      const many = m.shapes.length > 1;
      return {
        ...row,
        type: m.types.length > 1 ? m.types.join(' | ') : row.type,
        dims: many ? m.shapes.map((s) => s || 'scalar').join(', ') : row.dims,
        codims: many ? '' : row.codims,
        decl: '',
        refs: Object.keys(refs).length ? refs : undefined,
      };
    }));
  }

  /** A type-bound procedure's row: its target as the type, its flags as attributes, its statement as the decl. */
  function bindingRow(x, doc = '') {
    const flags = [
      x.deferred && 'deferred', x.nopass && 'nopass', typeof x.pass === 'string' && `pass(${x.pass})`,
      x.pass === true && 'pass', x.nonOverridable && 'non_overridable', x.access === 'private' && 'private',
    ].filter(Boolean);
    const generic = x.binding === 'generic';
    const head = generic ? 'generic' : x.iface ? `procedure(${x.iface})` : 'procedure';
    const target = generic ? ` => ${x.procedures.join(', ')}` : x.impl ? ` => ${x.impl}` : '';
    const type = generic ? `generic${target}` : x.iface ? head : x.impl ? `=> ${x.impl}` : 'procedure';
    const decl = `${[head, ...flags].join(', ')} :: ${x.name}${target}`;
    return { name: x.name, type, attrs: flags.join(', '), decl, doc };
  }

  function typeSection(t) {
    const out = [heading(t)];
    const params = t.params ?? [];
    out.push(fence(typeDecl(t)));
    const b = [{ kind: 'type' }];
    if (t.abstract) b.push({ kind: 'abstract' });
    if (t.bind !== undefined) b.push({ kind: 'bindc', label: 'bind(C)' });
    if (t.access === 'private') b.push({ kind: 'private' });
    if (t.cond) b.push({ kind: 'cpp', conditional: prettyCond(t.cond), label: 'conditional' });
    out.push(badges(b));
    const doc = docOf(t, t.name);
    if (doc.body) out.push(doc.body);
    if (t.extends) {
      // the name as the type statement writes it, linked to the heading of the type it names
      const parent = parentOf(t);
      const url = parent && where.get(parent.id);
      out.push(`Extends ${url ? `[${inlineCode(t.extends)}](${url})` : inlineCode(t.extends)}.`);
    }
    if (params.length) {
      // the row reads as the declaration `integer, kind :: k = dp` does: the type "integer, kind" and one pill
      // "default dp"; the declaration says it as Fortran
      out.push(argsTable('Type parameters', params.map((p) => {
        const type = p.attr ? `${prettyType(p.type) ?? 'integer'}, ${p.attr}` : prettyType(p.type);
        const attrs = p.init !== undefined ? `default ${p.init}` : '';
        const decl = declOf({ ...p, attrs: p.attr ? [p.attr] : [] });
        return varRow({ ...p, init: undefined }, t, { type, attrs, decl, doc: docOf(p, p.name).body });
      })));
    }
    const comps = children(t).filter((c) => c.kind === 'component' && shown(c));
    const component = (c) => varRow(c, t, { decl: componentDecl(c), doc: docOf(c, c.name).body });
    if (comps.length) out.push(argsTable('Components', comps.map(component)));
    const binds = children(t).filter((c) => c.kind === 'binding' && shown(c));
    if (binds.length) {
      out.push(argsTable('Type-bound procedures', binds.map((x) => {
        const d = docOf(x, x.name).body;
        const impl = x.binding === 'generic' ? x.procedures : [x.impl ?? (x.iface ? x.iface : x.name)];
        const links = impl.map((n) => resolve(n) ? `[${inlineCode(n)}](${resolve(n)})` : null).filter(Boolean);
        const by = links.length ? `${x.deferred ? 'Interface' : 'Implemented by'} ${links.join(', ')}.` : '';
        return bindingRow(x, [d, by].filter(Boolean).join('\n\n'));
      })));
    }
    out.push(...inherited(t));
    if (t.finals?.length) out.push(`**Final:** ${t.finals.map(link).join(', ')}`);
    if (graphs) out.push(graphCard('Inheritance', graphs.inheritance(t), true));
    out.push(source(t));
    return out.filter(Boolean).join('\n\n');
  }

  /**
   * What a type inherits: for each ancestor up the extends chain (each parent found in the scope of the type that
   * extends it), its components and type-bound procedures that no nearer type declares again (an overriding binding,
   * such as matvec, hides its parent's).
   */
  function inherited(t) {
    const out = [];
    const declared = new Set(children(t).map((c) => c.name.toLowerCase()));
    const seen = new Set([t.id]);
    for (let parent = parentOf(t); parent && !seen.has(parent.id); parent = parentOf(parent)) {
      seen.add(parent.id);
      const members = children(parent).filter((c) => (c.kind === 'component' || c.kind === 'binding') && shown(c) && !declared.has(c.name.toLowerCase()));
      // a member's names are read in the scope of the type that declares it
      const row = (c) => (c.kind === 'component' ? varRow(c, parent, { decl: componentDecl(c) }) : bindingRow(c));
      if (members.length) out.push(argsTable(`Inherited from ${parent.name}`, members.map(row)));
      for (const c of members) declared.add(c.name.toLowerCase());
    }
    return out;
  }

  /** An interface's entries, `{ e, text }`: a generic's one, or one per procedure an abstract or explicit one declares. */
  function interfaceSections(i) {
    const bodies = children(i).filter((b) => b.kind === 'procedure');
    // abstract and explicit interfaces declare procedures: each body is an entry of its own
    if (i.ikind === 'abstract' || i.ikind === 'explicit') {
      // a doc written above the interface block goes with its first procedure, when that has none of its own
      return bodies.filter(shown).map((b) => ({ e: b, text: procSection(b, { interface: i.ikind, block: i }) }));
    }
    if (!shown(i)) return [];
    const out = [heading(i)];
    const lines = [`interface ${i.name}`];
    for (const b of bodies) lines.push(`  ${procSignature(b, {}).split('\n')[0]}`);
    if (i.procedures?.length) lines.push(`  module procedure ${i.procedures.join(', ')}`);
    lines.push('end interface');
    out.push(fence(i.statement ? `generic :: ${i.name} => ${i.procedures.join(', ')}` : lines.join('\n')));
    const b = [{ kind: 'interface', label: { generic: 'generic interface', operator: 'operator', assignment: 'assignment', dtio: 'defined I/O' }[i.ikind] ?? 'interface' }];
    if (i.access === 'private') b.push({ kind: 'private' });
    out.push(badges(b));
    const doc = docOf(i, i.name);
    if (doc.body) out.push(doc.body);
    if (i.procedures?.length) out.push(`**Specific procedures:** ${i.procedures.map(link).join(', ')}`);
    // bodies that differ only in their arguments' types and shapes are written once, with one table (variants.js)
    for (const { bodies: group } of groupBodies(bodies, variantDoc)) {
      const [body] = group;
      const d = docOf(body, body.name);
      if (group.length === 1) {
        const sig = procSignature(body, {}).split('\n')[0].replace(/^module /, '');
        out.push(labelled(`**${escapeText(body.name)}**`, d.body, ':'));
        out.push(argsList(body.args, body, { params: d.params, title: `Arguments of ${sig.replace(/\s+/g, ' ')}` }));
        if (body.result && body.proc === 'function') {
          out.push(argsList([body.result], body,
            { title: `Result of ${body.name}`, returns: d.returns, result: true }));
        }
        continue;
      }
      const n = `${group.length} specific procedures`;
      out.push(`**${n}:** ${group.map((b) => inlineCode(b.name)).join(', ')}`);
      if (d.body) out.push(d.body);
      out.push(mergedList(mergeArgs(group, (b) => b.args ?? []), group,
        { params: d.params, title: `Arguments of ${n}` }));
      if (body.result && body.proc === 'function') {
        // a result named after its function, which differs from body to body, is named after the generic
        const own = lc(body.result.name) === lc(body.name);
        out.push(mergedList(mergeArgs(group, (b) => [b.result]), group,
          { title: `Result of ${n}`, returns: d.returns, result: true, name: own ? i.name : undefined }));
      }
    }
    if (callGraphs) out.push(graphCard('Call graph', callGraphs.calls(i), true));
    out.push(source(i));
    return [{ e: i, text: out.filter(Boolean).join('\n\n') }];
  }

  /**
   * What a merged table would show once for a whole variant group, so that only bodies that agree on it are grouped:
   * a body's rendered doc (with its \param docs and intents and its \returns) and its arguments' and result's docs.
   * Rendered apart from the page (its own `ns`), so that the page's footnote labels stay as they are.
   */
  function variantDoc(b) {
    const how = { resolve, math: opts.math, ns: 'v', include: opts.include, aliases: opts.aliases };
    const own = renderDoc(b.doc?.blocks, { ...how, name: b.name });
    const vars = [...(b.args ?? []), ...(b.result ? [b.result] : [])];
    const docs = vars.map((v) => (v.doc?.blocks?.length ? renderDoc(v.doc.blocks, { ...how, name: v.name }).body : ''));
    return JSON.stringify([own.body, own.params, own.paramIntents, own.returns ?? '', docs]);
  }

  function varSection(v) {
    const out = [heading(v)];
    out.push(fence(varDecl(v)));
    const b = [];
    if (v.parameter) b.push({ kind: 'parameter', label: 'parameter' });
    if (v.access === 'private') b.push({ kind: 'private' });
    if (v.cond) b.push({ kind: 'cpp', label: 'conditional', conditional: prettyCond(v.cond) });
    out.push(badges(b));
    const doc = docOf(v, v.name);
    if (doc.body) out.push(doc.body);
    out.push(source(v));
    return out.filter(Boolean).join('\n\n');
  }

  function enumSection(en) {
    // an unnamed enum (enum, bind(c)) is titled by its enumerators
    const out = [heading(en, en.name || en.enumerators.map((x) => x.name).join(', ') || 'enumeration')];
    const names = en.enumerators.map((x) => `${x.name}${x.init !== undefined ? ` = ${x.init}` : ''}`).join(', ');
    out.push(fence(en.enumeration ? `enumeration type :: ${en.name}\n  enumerator :: ${names}\nend enumeration type` : `enum${en.bind ? `, bind(${en.bind})` : ''}${en.name ? ` :: ${en.name}` : ''}\n  enumerator :: ${names}\nend enum`));
    const doc = docOf(en, en.name);
    if (doc.body) out.push(doc.body);
    const rows = en.enumerators.filter((x) => !x.access || display.has(x.access)).map((x) => ({
      name: x.name,
      attrs: [x.init !== undefined && `= ${x.init}`, x.access === 'private' && 'private'].filter(Boolean).join(', '),
      decl: `enumerator :: ${x.name}${x.init !== undefined ? ` = ${x.init}` : ''}`,
      doc: docOf(x, x.name).body,
    }));
    if (rows.length) out.push(argsTable('Enumerators', rows));
    out.push(source(en));
    return out.filter(Boolean).join('\n\n');
  }

  // ------------------------------------------------------------ signatures, badges, lines

  function procSignature(e, opt) {
    const prefix = (e.prefix ?? []).filter((p) => p !== 'module');
    const isModule = e.scope === 'separate' || (e.scope === 'interface' && e.separate);
    if (e.proc === 'procedure') return `module procedure ${e.name}`;
    const rtype = e.proc === 'function' && e.result?.typeInHeader ? [prettyType(e.result.type)] : [];
    const words = [...(isModule ? ['module'] : []), ...prefix, ...rtype, e.proc, e.name].join(' ');
    const args = (e.args ?? []).map((a) => a.name).join(', ');
    const res = e.proc === 'function' && e.result && e.result.name.toLowerCase() !== e.name.toLowerCase() ? ` result(${e.result.name})` : '';
    const bind = e.bind !== undefined ? ` bind(${(e.bind || 'c').replace(/,(?!\s)/g, ', ')})` : '';
    const sig = `${words}(${args})${res}${bind}`;
    if (opt.interface === 'abstract') return `abstract interface\n  ${sig}\nend interface`;
    if (opt.interface === 'explicit') return `interface\n  ${sig}\nend interface`;
    return sig;
  }

  function procBadges(e, opt = {}) {
    const b = [{ kind: procKind(e) }];
    if (e.scope === 'interface') b.push({ kind: 'interface', label: opt.interface === 'abstract' ? 'abstract interface' : e.separate ? 'module interface' : 'interface' });
    if (e.scope === 'separate') b.push({ kind: 'submodule', label: 'separate module procedure' });
    for (const p of e.prefix ?? []) if (ATTR_PREFIX.has(p)) b.push({ kind: p.replace('_', '-') });
    if (e.bind !== undefined) b.push({ kind: 'bindc', label: 'bind(C)' });
    if (accessOf(e) === 'private') b.push({ kind: 'private' });
    if (e.cond) b.push({ kind: 'cpp', label: 'conditional', conditional: prettyCond(e.cond) });
    return [...b, ...hpcBadges(e)];
  }

  /** What a caller needs to know about HPC use, from the directives, calls and coarrays the parser found. */
  function hpcBadges(e) {
    const b = [];
    const dirs = (e.hpc?.directives ?? []).filter((d) => !d.end);
    const when = (items) => {
      const conds = items.map((x) => (x.cond ? prettyCond(x.cond) : ''));
      return conds.every((c) => c && c === conds[0]) ? conds[0] : undefined;
    };
    // the constructs, unless the label says them already (screen readers read the title with the label): OpenACC
    // routine for `!$acc routine seq`, OpenMP parallel region for a lone `!$omp parallel`
    const said = (label, items) => {
      const words = new Set(label.toLowerCase().split(' '));
      return items.every((d) => d.construct.toLowerCase().split(/\s+/).every((w) => words.has(w))) ? undefined
        : items.map((d) => d.construct).join('; ');
    };
    const badge = (kind, label, items) => ({ kind, label, conditional: when(items), title: said(label, items) });
    const omp = dirs.filter((d) => d.family === 'omp');
    const offload = omp.filter((d) => /\btarget\b/.test(d.construct));
    const regions = omp.filter((d) => /\b(parallel|teams)\b/.test(d.construct) && !/\btarget\b/.test(d.construct));
    if (regions.length) b.push(badge('omp', 'OpenMP parallel region', regions));
    else if (omp.length > offload.length) b.push(badge('omp', 'OpenMP', omp));
    if (offload.length) b.push(badge('offload', 'OpenMP offload', offload));
    const acc = dirs.filter((d) => d.family === 'acc');
    if (acc.length) {
      b.push(badge('acc', acc.every((d) => d.construct === 'routine') ? 'OpenACC routine' : 'OpenACC', acc));
    }
    if (dirs.some((d) => d.family === 'cuf')) b.push({ kind: 'cuda', label: 'CUDA Fortran' });
    const mpi = (e.calls ?? []).filter((c) => /^mpi_/i.test(c.name));
    if (mpi.length) b.push({ kind: 'mpi', label: 'MPI', conditional: when(mpi), title: [...new Set(mpi.map((c) => c.name))].join(', ') });
    if (e.hpc?.coarray) b.push({ kind: 'coarray', label: 'coarrays' });
    return b;
  }

  /** A unit's badges: the HPC use of its procedures, and the HPC modules it uses. */
  function rollup(u) {
    const seen = new Map();
    const note = (b) => {
      const prev = seen.get(b.kind);
      if (!prev) seen.set(b.kind, { ...b, title: undefined, label: { omp: 'OpenMP', acc: 'OpenACC' }[b.kind] ?? b.label });
      else if (prev.conditional !== b.conditional) prev.conditional = undefined;
    };
    const visit = (e) => {
      for (const b of hpcBadges(e)) note(b);
      for (const c of children(e)) if (c.kind === 'procedure' || c.kind === 'interface') visit(c);
    };
    visit(u);
    for (const use of u.uses ?? []) {
      const mod = use.module.toLowerCase();
      const k = Object.hasOwn(HPC_MODULES, mod) ? HPC_MODULES[mod] : undefined;
      if (k) note({ kind: k, label: { mpi: 'MPI', omp: 'OpenMP', acc: 'OpenACC', cuda: 'CUDA Fortran' }[k], conditional: use.cond ? prettyCond(use.cond) : undefined });
    }
    return [...seen.values()];
  }

  function usesLine(e) {
    if (!e.uses?.length) return '';
    const items = e.uses.map((u) => {
      const only = u.only?.map((x) => inlineCode(x.local ? `${x.local} => ${x.name}` : x.name)).join(', ');
      const target = resolve(u.module) ? `[${inlineCode(u.module)}](${resolve(u.module)})` : inlineCode(u.module);
      return `${target}${only ? ` (${only})` : ''}${u.cond ? ` when ${escapeText(prettyCond(u.cond))}` : ''}`;
    });
    return `**Uses:** ${items.join('; ')}`;
  }

  function callsLine(e) {
    const seen = new Map();
    for (const c of e.calls) {
      const k = c.name.toLowerCase();
      if (!seen.has(k)) seen.set(k, { name: c.name, conds: new Set(), local: true });
      const s = seen.get(k);
      s.conds.add(c.cond ? prettyCond(c.cond) : '');
      // a call through a procedure pointer the caller declares (the parser marks it) calls the project's target
      if (!c.local) s.local = false;
    }
    const items = [...seen.values()].map((c) => {
      const cond = c.conds.size === 1 && !c.conds.has('') ? ` when ${escapeText([...c.conds][0])}` : '';
      return `${callee(e, c.name, c.local)}${cond}`;
    });
    return `**Calls:** ${items.join(', ')}`;
  }

  /**
   * A name a procedure or program calls: a link to the project's heading for it; a library routine's card (the
   * registry's title, summary and page), when the project has nothing of that name and not every call of it goes
   * through a procedure pointer the caller declares (`local`); else the name as code.
   */
  function callee(e, name, local = false) {
    const url = resolve(name);
    if (url) return `[${inlineCode(name)}](${url})`;
    const card = local || !cards ? null : libraryCall(e, name);
    if (!card) return inlineCode(name);
    return `<FortranRef${attr('href', card.href)}${attr('title', card.title)}${attr('detail', card.detail)}>`
      + `${inlineCode(name)}</FortranRef>`;
  }

  /**
   * The registry's card for a subroutine `e` calls, or null. The project wins: a procedure, generic interface or
   * variable of the name anywhere in it (shown or not), or a dummy argument in scope, is no library routine, nor is a
   * procedure pointer `e` declares (callee asks for none); an interface body that only describes the routine (a
   * hidden explicit interface for dgesv) does not count. A use statement in scope that names it (only, or a rename)
   * gives the routine's own name; an intrinsic's name that a module other than an intrinsic one gives is that
   * module's procedure; a function's name is some other subroutine's. Both hold unless the registry has a subroutine
   * of the name, which a CALL names: `call reshape` is ScaLAPACK's reshape, a use statement's reshape too.
   */
  function libraryCall(e, name) {
    const key = lc(name);
    if (ownNames().has(key) || dummiesOf(e).has(key)) return null;
    const bound = useOf(e, key);
    const own = bound ? lc(bound.item.name) : key;
    if (own !== key && ownNames().has(own)) return null;
    const fortran = !bound || bound.use.nature === 'intrinsic' || FORTRAN_MODULES.has(lc(bound.use.module));
    return routineCard(own, { mkl: usesMkl(), links, intrinsic: fortran, called: true });
  }

  // the lower-case names of the project's procedures, generic interfaces and variables, whatever their access. An
  // interface body other than a separate module procedure's only describes a procedure, which is outside the project
  // unless the project defines one of that name (an explicit interface for LAPACK's dgesv), as the call graphs read it
  function ownNames() {
    if (!projectNames) {
      projectNames = new Set();
      const describes = (x) => x.kind === 'procedure' && x.scope === 'interface' && !x.separate;
      for (const x of all) {
        if (x.name && /^(procedure|interface|variable)$/.test(x.kind) && !describes(x)) projectNames.add(lc(x.name));
      }
    }
    return projectNames;
  }

  // the dummy arguments and results of a procedure and its hosts: a dummy procedure called is no library routine
  function dummiesOf(e) {
    if (dummies.has(e.id)) return dummies.get(e.id);
    const out = new Set();
    for (const x of scopeChain(e)) {
      if (x.kind !== 'procedure') continue;
      const from = x.args ? x : x.scope === 'separate' ? findInterface(x) ?? x : x;
      for (const a of [...(from.args ?? []), ...(from.result ? [from.result] : [])]) out.add(lc(a.name));
    }
    dummies.set(e.id, out);
    return out;
  }

  // the nearest use statement in scope that names `key` in an only list or a rename: { use, item }, or null
  function useOf(e, key) {
    for (const x of scopeChain(e)) {
      for (const u of x.uses ?? []) {
        const item = [...(u.only ?? []), ...(u.renames ?? [])].find((i) => lc(i.local ?? i.name) === key);
        if (item) return { use: u, item };
      }
    }
    return null;
  }

  // whether the code uses one of Intel oneMKL's modules
  function usesMkl() {
    mkl ??= all.some((x) => (x.uses ?? []).some((u) => MKL_MODULE.test(u.module)));
    return mkl;
  }
}

/** At most n characters (code points, so a surrogate pair is never split), cut at a word when one is near. */
function clip(s, n = 300) {
  const cps = Array.from(s);
  if (cps.length <= n) return s;
  const cut = cps.slice(0, n).join('');
  const sp = cut.lastIndexOf(' ');
  return `${sp > n / 2 ? cut.slice(0, sp) : cut}…`;
}

/**
 * The front matter: the title, the description, and `fortran` for the site: the page's kind, `split: true` on a split
 * page's index page or `part` (the unit's slug) on its parts, what each heading's anchor is (`toc`, for the kind
 * letters in the table of contents) and the search level (`search`, which withFortran follows). Every string is a
 * double-quoted YAML scalar.
 * @param {{ split?: boolean, part?: string }} [place] where the page is in a split unit
 */
function frontMatter(title, desc, kind, toc, search, place = {}) {
  const entries = toc.length ? `\n${toc.map(([a, k]) => `    ${yamlString(a)}: ${yamlString(k)}`).join('\n')}` : ' {}';
  const description = desc ? `description: ${yamlString(clip(desc))}\n` : '';
  const level = search ? `  search: ${yamlString(search)}\n` : '';
  const split = place.split ? '  split: true\n' : place.part ? `  part: ${yamlString(place.part)}\n` : '';
  const fortran = `fortran:\n  kind: ${yamlString(kind)}\n${split}  toc:${entries}\n${level}`;
  return `---\ntitle: ${yamlString(title)}\n${description}${fortran}---\n`;
}

/** The bytes of a text in UTF-8. */
const bytes = (s) => Buffer.byteLength(s, 'utf8');

/**
 * Kind cards once per table: a name's ref carries its card (title, detail, note) in the first row that has it; in
 * later rows it is a plain link (`{ href }`), and a ref without a page (a kind parameter, a library name without one)
 * is left out. Returns new rows; the refs are not changed.
 */
function cardsOnce(rows) {
  const seen = new Set();
  return rows.map((r) => {
    if (!r.refs) return r;
    const refs = {};
    for (const [name, ref] of Object.entries(r.refs)) {
      const key = `${name.toLowerCase()}\0${ref.href ?? ''}\0${ref.title ?? ''}`;
      if (!seen.has(key)) {
        seen.add(key);
        refs[name] = ref;
      } else if (ref.href) refs[name] = { href: ref.href };
    }
    return { ...r, refs: Object.keys(refs).length ? refs : undefined };
  });
}

/**
 * A bold label and a doc body: on one line only when the body starts as a paragraph. A Callout, a fence, a $$ block,
 * a list, a quote, a table or other block after a label would be read as text, its closing line opening a block
 * that runs to the end of the page.
 */
function labelled(label, body, colon = '') {
  if (!body) return label;
  const [first, second = ''] = body.split('\n');
  const block = /^[ \t]*(<|`{3,}|~{3,}|\$\$|[-*+][ \t]|\d+[.)][ \t]|>|\||#|([-*_])[ \t]*\2[ \t]*\2)/.test(first)
    || /^[ \t]*\|?[ \t]*:?-+:?[ \t]*(\|[ \t]*:?-+:?[ \t]*)+\|?[ \t]*$/.test(second);
  return block ? `${label}\n\n${body}` : `${label}${colon} ${body}`;
}

/** A type as written, with a blank after each top-level comma: `class(banded_matrix(k=dp, kl=*, ku=*))`. */
export function prettyType(t) {
  if (!t) return undefined;
  return t.text.replace(/,(?!\s)/g, ', ') + (t.implicit ? ' (implicit)' : '');
}

/** `defined(USE_MPI)` reads as USE_MPI, `!defined(X)` as "not X". */
export function prettyCond(terms) {
  return terms.map((t) => t.replace(/^defined\((\w+)\)$/, '$1').replace(/^!defined\((\w+)\)$/, 'not $1')).join(' and ');
}

function attrsText(a, forDecl = false) {
  const list = [...(a.attrs ?? [])];
  if (!forDecl && a.init !== undefined) list.push(`${a.pointerInit ? '=>' : '='} ${a.init}`);
  return list.join(', ');
}

/**
 * A variable's declaration as Fortran: the type, intent, optional, value and the other attributes, then the name with
 * its dimensions, codimensions and initial value: `real(dp), intent(in), optional :: x(:)`. A type the implicit rules
 * give is written out, with a comment that says so. Empty when nothing is declared.
 */
function declOf(a, extra = []) {
  const implicit = !!a.type?.implicit;
  const parts = [
    prettyType(implicit ? { ...a.type, implicit: false } : a.type), a.intent && `intent(${a.intent})`,
    a.optional && 'optional', a.value && 'value', ...(a.attrs ?? []), ...extra,
  ].filter(Boolean);
  if (!parts.length) return '';
  return `${declaration(parts, a)}${implicit ? ' ! implicitly typed' : ''}`;
}

/**
 * The type and attributes, then the entity. An initial value in the old style of F77 and GNU Fortran (`x /0/`) is
 * Fortran only in a declaration without `::`: it is written so where the declaration has only its type, and left out
 * where an attribute needs `::`.
 */
function declaration(parts, v) {
  const old = v.init !== undefined && !v.pointerInit && v.init.startsWith('/');
  if (old && parts.length === 1 && /^\/[\s\S]*\/$/.test(v.init)) return `${parts[0]} ${entityText(v)}`;
  return `${parts.join(', ')} :: ${entityText(old ? { ...v, init: undefined } : v)}`;
}

/** A declared name with its dimensions, codimensions and initial value: `x(:,:)[*] = 0`, or `x /0/` in the old style. */
function entityText(v) {
  const init = v.init === undefined ? '' : v.pointerInit ? ` => ${v.init}` : v.init.startsWith('/') ? ` ${v.init}`
    : ` = ${v.init}`;
  return `${v.name}${v.dims ? `(${v.dims.join(',')})` : ''}${v.codims ? `[${v.codims.join(',')}]` : ''}${init}`;
}

/** A component's declaration: a private one says so. */
function componentDecl(c) {
  return declOf(c, [c.access === 'private' && 'private']);
}

/** A derived type's statement: `type, extends(abstract_matrix) :: dense_matrix`. */
function typeDecl(t) {
  const bind = t.bind !== undefined && `bind(${t.bind || 'c'})`;
  const attrs = ['type', t.abstract && 'abstract', t.extends && `extends(${t.extends})`, bind].filter(Boolean);
  const params = t.params?.length ? `(${t.params.map((p) => p.name).join(', ')})` : '';
  return `${attrs.join(', ')} :: ${t.name}${params}`;
}

/** A module variable's declaration: `integer, parameter :: max_order = 64`. */
function varDecl(v) {
  const attrs = [prettyType(v.type) ?? 'real', v.parameter && 'parameter', attrsText(v, true)].filter(Boolean);
  return declaration(attrs, v);
}

/** One FortranArg: the props as today, then result, decl and refs (an object, as a JS expression). */
function argRow(r) {
  const props = attr('name', r.name) + attr('type', r.type) + attr('dims', r.dims) + attr('codims', r.codims)
    + attr('intent', r.intent) + attr('optional', !!r.optional) + attr('value', !!r.value) + attr('attrs', r.attrs)
    + attr('cond', r.cond) + attr('result', !!r.result) + attr('decl', r.decl)
    + (r.refs ? ` refs={${JSON.stringify(r.refs)}}` : '');
  return r.doc ? `<FortranArg${props}>\n\n${r.doc}\n\n</FortranArg>` : `<FortranArg${props} />`;
}

function fence(code) {
  let f = '```';
  while (code.includes(f)) f += '`';
  return `${f}f90\n${code}\n${f}`;
}

function escapeHeading(s) {
  return escapeText(s);
}
