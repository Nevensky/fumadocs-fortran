// From the IR to fumadocs pages: one MDX page per module, submodule and program, pages for external procedures
// (grouped by \ingroup, else by file), an overview page, and meta.json for the sidebar. Each entity gets a `###`
// heading with an explicit ID and no sub-headings, so fumadocs' <include>page.mdx#id</include> embeds exactly one.
// A page over the page budget becomes a folder: an index page at its URL, and part pages that hold its entities
// (split.js).

import path from 'node:path';
import { LINK_FALLBACK, LINK_KINDS, LINK_RANK, renderDoc } from '../docs/index.js';
import { externalIndex } from '../model/external.js';
import { splitTop } from '../parse/text.js';
import { apart, graphModel, nearest } from './graphs.js';
import { HPC_SLUG, hpcPage } from './hpc-page.js';
import { fordModules, INVENTORY_VERSION } from './inventory.js';
import { INTRINSIC_MODULES } from './kinds.js';
import { cardOf, classifyLibrary, directiveCard, familyLineOf, linkProviders, moduleName, routineHit, wrappersOf }
  from './library.js';
import { attr, decodeText, escapeText, inlineCode, plainText, safeInline, yamlString } from './mdx.js';
import { SEARCH_LEVELS, searchLevel } from './search.js';
import { budgetOf, clipText, MAX_PASSES, pack, rangeOf, RESERVE, slugger, splits, SUMMARY_LIMIT } from './split.js';
import { groupBodies, mergeArgs, orderVariants, precisionOf } from './variants.js';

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
 * @property {string[]} [languages] the languages of the docs' code blocks that a plugin of the site draws ('feynman'),
 *   kept as written; any other that fumadocs' highlighters lack becomes text (default none)
 * @property {boolean} [defaultOpen] the output folder starts open in the sidebar
 * @property {(file: string) => string|null} [include] reads FORD's {!file!} includes (generate reads them relative to
 *   includeRoot, and only from under the root); without it they are dropped
 * @property {Record<string, string>} [aliases] FORD's |name| aliases. As in FORD, the names of `external` stand for
 *   their addresses, and |url| (the output folder's URL), |page| (pages.baseUrl, with pages.dir; FORD's
 *   |page|/a/b.html becomes <pages.baseUrl>/a/b) and |media| (with pages.media: the path from each page to the media,
 *   which generate copies into <out>/media, FORD's place: ./media from <slug>.mdx and the overview, ../media from a
 *   split unit's pages; the inventory gives ./media, relative to the manifest's folder) are built in, over the others.
 *   A name that is none stays as written (alias-unknown, info)
 * @property {Record<string, string>} [external] FORD's external projects: a name → the address its modules.json is at
 *   (buildOutputs loads them into `externalProjects`); here only its addresses' aliases
 * @property {Array<{ name: string, url: string, entities: Array<{ name: string, kinds: string[], url: string,
 *   module: string, parent?: string, project: string }>, refused?: string[] }>} [externalProjects] the external
 *   projects' entities (and the names left out, their address not http or https), as
 *   buildOutputs loads them (src/model/external.js): links, Uses, Calls and the cards of the names a use of their
 *   modules gives link to them, after the project's own entities and before the HPC registry
 * @property {Record<string, string>} [extraMods] FORD's extra_mods: a module outside the project → the URL its uses
 *   link to (Uses lines, links, and the cards of the names a use of it gives)
 * @property {{ dir?: string, out?: string, baseUrl?: string, media?: string }} [pages] FORD's page_dir and media_dir:
 *   here, the URL of the converted pages (baseUrl, default /docs/guide), for [[name(page)]] and the aliases
 * @property {string[]} [mediaFiles] the files of pages.media, relative to it, as generate copies them into
 *   <out>/media: an image of a doc at |media|/<file> (and, in the overview's intro, a FORD project file's text, at
 *   media/<file>) whose file is one of them is kept, from the copy; any other image with a relative path shows as its
 *   alt text, as without this list
 * @property {Array<{ file: string, title?: string }>} [pageFiles] the Markdown files of pages.dir, relative to it, with
 *   their titles: [[name(page)]] links to <pages.baseUrl>/<file without .md> (an index.md to its folder); generate
 *   lists them
 * @property {string} [intro] Markdown after the overview's description, read as a FORD doc with its headings kept (a
 *   FORD project file's text)
 * @property {{ version?: string, license?: string, authors?: string[], maintainers?: string[], copyright?: string,
 *   badges?: string[] }} [project] the overview's line about the project, and its badges (FortranBadge kinds)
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
 * @property {boolean} [hpcPage] the hpc page (hpc-page.js), hpc.mdx after the overview, when the code uses any HPC
 *   feature; false leaves it out (default true). Its slug is reserved, as index is: a unit named hpc takes its kind
 *   (module-hpc)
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
 * @property {Record<string, string>} [wrappers] the project's wrappers of library routines, by name, and the library
 *   each wraps (mpi, openmp, openacc, cuda, coarray, blas, lapack or scalapack): `{ mp_bcast: 'mpi' }`. A call of one
 *   gives its caller that library's badge, titled "via mp_bcast", and the hpc page lists it under the library; any
 *   other library throws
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
// the HPC modules' badge kinds, as the hpc page's sections name them
const HPC_SECTION = { mpi: 'mpi', omp: 'omp', acc: 'acc', cuda: 'cuda' };
// what the MPI badge of a user of MPI's Fortran header says (mpifUsers, in buildPages), as MPI deprecates the header
const MPIF_TITLE = "include 'mpif.h' (deprecated: use mpi_f08)";
// a line that includes the header: Fortran's include, in free or fixed form, or cpp's #include
const MPIF_LINE = /^[ \t]*(?:#[ \t]*)?include[ \t]*(?:'mpif\.h'|"mpif\.h"|<mpif\.h>)/i;
// a lifted image of the copied media (lifter, in buildPages)
const LIFTED = /(\d+)/g;
// a Markdown image: its alt text, its destination and its title (as guides.js reads one)
const IMAGE = /!\[((?:[^\[\]\\]|\\.)*)\]\([ \t]*(<[^<>\n]*>|(?:[^\s()\\]|\\.|\([^\s()]*\))+)([ \t]+(?:"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'))?[ \t]*\)/g;

/** A unit's or entity's name, or for one without a name, what it is: `main program`, `block data`. */
const nameOf = (e) => e.name
  || (e.kind === 'program' ? 'main program' : e.kind === 'blockdata' ? 'block data' : e.kind);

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
 * Builds the page model. `diagnostics` holds, once each, a `link-unresolved` warning for each [[link]] that names
 * nothing (or a child its parent lacks), and an `alias-unknown` note (info) for each |name| that is no alias, at the
 * line of the doc block that holds it, a `duplicate-name` note (info) for each name several files define, at its first
 * copy, then a `page-over-budget` note (info) for each page still over the page budget;
 * `split` how many pages were split, into how many parts, and how many times the pages were rendered; `search` the
 * search level every page's front matter gives and, for `auto`, the bytes of search index projected at that level
 * (null for a level asked for, which needs no projection); `inventory` every entity a link or an embed can name (SPEC
 * §2.6), at its final URL; `modules` the modules as FORD's modules.json lists them (inventory.js); `resolve` the
 * project's link resolver, by the final URLs, for docs outside the reference (the converted pages of pages.dir):
 * renderDoc's `resolve`.
 * @param {import('../../types/index.d.ts').FortranIR} ir
 * @param {PageOptions} [opts]
 * @returns {{ pages: Array<{ path: string, url: string, title: string, mdx: string }>, metas: Array<{ path: string, data: object }>,
 *   diagnostics: Array<{ code: string, severity: 'warning'|'info', file: string, line: number, message: string }>,
 *   split: { pages: number, parts: number, passes: number },
 *   search: { level: 'full' | 'arguments' | 'entities', bytes: number | null },
 *   inventory: { version: number, aliases: Record<string, string>, entities: Array<{ ref: string, kind: string,
 *     name: string, url: string, file: string, anchor: string, summary?: string }> },
 *   modules: object[],
 *   resolve: (name: string, child?: string, how?: { kind?: string, childKind?: string }) => import('../docs/index.js').LinkTarget }}
 */
export function buildPages(ir, opts = {}) {
  const base = (opts.baseUrl ?? '/docs/api').replace(/\/$/, '');
  const display = new Set(opts.display ?? ['public', 'protected']);
  const E = ir.entities;
  const all = Object.values(E);
  const children = (e) => (e.children ?? []).map((id) => E[id]).filter(Boolean);
  const lc = (s) => String(s ?? '').toLowerCase();
  // the interface bodies of separate module procedures by lower-case name, in the IR's order (findInterface)
  let separateBodies = null;
  // for the cards of library routines: the names the project defines (ownNames), whether it uses MKL (usesMkl), the
  // dummy arguments each caller sees (dummiesOf)
  let projectNames = null;
  let mkl = null;
  const dummies = new Map();
  // the entities that include mpif.h (mpifUsers), and the users of each module (usersOf)
  let mpif = null;
  let moduleUsers = null;
  // the registry in the pages: the link providers the site chose (checked first, so that a wrong one throws before any
  // work), and whether library names have cards
  const links = linkProviders(opts.hpc?.links);
  if (opts.hpc?.cards !== undefined && typeof opts.hpc.cards !== 'boolean') {
    throw new TypeError(`hpc.cards takes true or false, not ${JSON.stringify(opts.hpc.cards)}`);
  }
  const cards = opts.hpc?.cards !== false;
  // the project's wrappers of library routines (hpc.wrappers): lower-case name -> [badge kind, label, its name]
  const wrappers = wrappersOf(opts.hpc?.wrappers);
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
  // a unit's slug: its name; a name another kind has taken takes its kind (a module and a program solver: solver,
  // solver-program), and a slug still taken a number after that, behind an underscore (solver-program_2), never one
  // number after another. Copies of one kind take their folder instead (below). A slug that has its kind already takes
  // only the number: a unit named index takes its kind first, as index is the folder's own page (module-index), and an
  // unnamed block data is named by its kind (blockdata). No slug ends in -<number>, which a group's name can (a file
  // fft-2.f90): fumadocs' search gives a page's records the ids <url>-0, <url>-1, …, so such a page could share its id
  // with another page's record, and the site's build would stop. Such a name takes its kind too (fft-2-procedures). The
  // parts of a split page are named by the same rule, in their folder (split.js). `hpc` is the hpc page's, so it is
  // reserved as index is: a unit named hpc takes its kind first (module-hpc), whether or not the page is written.
  const unitSlug = slugger();
  const slug = (name, kind) => unitSlug(
    lc(name || kind).replace(/[^a-z0-9_]+/g, '-') === HPC_SLUG && kind !== HPC_SLUG ? `${kind}-${HPC_SLUG}` : name, kind);
  // ---- same-named units: a name that two or more units of one kind share (modules, submodules, programs, block data,
  // or external procedures: one group of the sidebar), whatever its case, an unnamed program's or block data's shown
  // name included. Each copy is labelled `name · qualifier` wherever units are listed or titled: the qualifier is the
  // folder of its file as the source line shows it (a file at the top: its name); copies that share a folder take the
  // folder and the file, and copies that share that a counter, ` (2)`. The first copy in the sources keeps the plain
  // slug (or, on a page of external procedures, the plain anchor), and the others take the plain one, a hyphen and
  // the qualifier's (driver-bench), numbered after an underscore if that is taken. A name shared across kinds
  // only (a module and a program) keeps the kind's suffix and has no label. The model is not changed.
  const order = new Map(all.map((e, i) => [e.id, i]));
  const copyKey = (e) => `${e.kind === 'procedure' ? 'procedures' : e.kind}:${lc(nameOf(e))}`;
  const copiesOf = new Map();
  for (const e of all) {
    if (e.parent) continue;
    const k = copyKey(e);
    if (!copiesOf.has(k)) copiesOf.set(k, []);
    copiesOf.get(k).push(e);
  }
  const qualifierOf = new Map(); // id -> { text, base }: the label's qualifier, and the slug's (without the counter)
  for (const list of copiesOf.values()) {
    if (list.length < 2) continue;
    const shownFile = list.map((x) => shownPath(x.file));
    const folder = shownFile.map((f) => (path.posix.dirname(f) === '.' ? path.posix.basename(f) : path.posix.dirname(f)));
    const base = folder.map((q, i) => (folder.filter((x) => x === q).length > 1 ? shownFile[i] : q));
    const seen = new Map();
    list.forEach((x, i) => {
      const n = (seen.get(base[i]) ?? 0) + 1;
      seen.set(base[i], n);
      qualifierOf.set(x.id, { text: n > 1 ? `${base[i]} (${n})` : base[i], base: base[i] });
    });
  }
  /** A unit's or an external procedure's name as listed: `name · qualifier` for a copy of a shared name. */
  const labelOf = (e) => (qualifierOf.has(e.id) ? `${nameOf(e)} · ${qualifierOf.get(e.id).text}` : nameOf(e));
  /** The same in Markdown, after `code` (the name as code, as written where it is named): `` `name` · qualifier``. */
  const qualified = (e, code) => (e && qualifierOf.has(e.id)
    ? `${code} · ${escapeText(qualifierOf.get(e.id).text, { links: false })}` : code);
  // the qualifier as a slug's tail: lower case, a hyphen for each run of other characters than letters, digits and _
  const tail = (q) => lc(q).replace(/[^a-z0-9_]+/g, '-').replace(/^-+|-+$/g, '');
  // a copy's slug or anchor after the first's: the plain one, a hyphen and the qualifier's tail, if not taken already
  const copyName = (plain, e) => {
    const t = tail(qualifierOf.get(e.id).base);
    return t ? `${plain}-${t}` : plain;
  };
  // of one name, the copies in source order (so that the first keeps the plain slug), else by name
  const byName = (a, b) => (lc(nameOf(a)) === lc(nameOf(b)) ? order.get(a.id) - order.get(b.id)
    : a.name.localeCompare(b.name));
  // the slugs are given in two passes, so that a copy's never takes one a unit or a group would have had without it:
  // first the plain ones, in plan order (every unit but a shared name's later copies, then the groups), then the
  // later copies' (the first copy's slug, a hyphen and the qualifier's tail); the plan keeps the sidebar's order
  const later = (e) => qualifierOf.has(e.id) && copiesOf.get(copyKey(e))[0] !== e;
  const copySlug = (e, plain, kind) => {
    // a slug that would end in -<number> takes its kind, as the slugger's rule has it; a taken one a number after _
    let s = copyName(plain, e);
    if (/-\d+$/.test(s)) s = `${s}-${kind}`;
    return unitSlug(s, s);
  };
  const units = all.filter((e) => !e.parent && e.kind !== 'procedure');
  const RANK = { module: 0, submodule: 1, program: 2, blockdata: 3 };
  units.sort((a, b) => (RANK[a.kind] ?? 9) - (RANK[b.kind] ?? 9) || byName(a, b));
  const unitName = (u) => u.name || (u.kind === 'program' ? 'main' : u.kind);
  const slugFor = new Map(); // a unit's id -> its slug
  const plainSlug = new Map(); // a shared name's key -> its first copy's slug
  for (const u of units) {
    if (later(u)) continue;
    slugFor.set(u.id, slug(unitName(u), u.kind));
    if (qualifierOf.has(u.id)) plainSlug.set(copyKey(u), slugFor.get(u.id));
  }
  // external procedures: by \ingroup, else by file
  const groups = new Map();
  for (const e of all) {
    if (e.parent || e.kind !== 'procedure') continue;
    const group = renderDoc(e.doc?.blocks, { name: e.name }).group ?? path.basename(e.file).replace(/\.[^.]+$/, '');
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group).push(e);
  }
  const groupPlan = [];
  for (const [group, list] of [...groups].sort((a, b) => a[0].localeCompare(b[0]))) {
    list.sort(byName);
    groupPlan.push({ group, procs: list, slug: slug(group, 'procedures') });
  }
  for (const u of units) if (later(u)) slugFor.set(u.id, copySlug(u, plainSlug.get(copyKey(u)), u.kind));
  plan.push(...units.map((u) => ({ unit: u, slug: slugFor.get(u.id) })), ...groupPlan);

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
    const firstAnchor = new Map(); // a shared name's key -> the anchor its first copy on this page took
    for (const e of headed(p)) {
      const b = anchorOf(e);
      let a = b;
      const key = !p.unit && qualifierOf.has(e.id) ? copyKey(e) : null;
      if (key && firstAnchor.has(key)) {
        // a copy of a shared name after the first on a page of external procedures: the first's anchor and its
        // qualifier (#helper-b; #variables-procedure-b where the first took its kind after a section's slug)
        const q = copyName(firstAnchor.get(key), e);
        a = q;
        for (let k = 2; taken.has(a); k++) a = `${q}_${k}`;
      }
      if (taken.has(a) && taken.get(a) !== e.kind) a = `${b}-${e.kind}`;
      for (let k = 2; taken.has(a); k++) a = `${b}-${k}`;
      taken.set(a, e.kind);
      anchorFor.set(e.id, a);
      if (key && !firstAnchor.has(key)) firstAnchor.set(key, a);
    }
  }
  const anchor = (e) => anchorFor.get(e.id) ?? anchorOf(e);

  // ---- URLs: an entity's heading is on its unit's page, <base>/<slug>#<anchor>, or, once the page is split, on the
  // part that holds it, <base>/<slug>/<part>#<anchor>. The unit keeps its URL (its index page's), and a name's hits
  // keep the unit's URL as their page, which link resolution prefers. Each pass of the split sets them anew.
  for (const p of plan) p.url = `${base}/${p.slug}`;
  const partOf = new Map(); // id -> the slug of the part that holds the entity's heading
  // what the links look in, by the URLs of a pass: each scope's names, and the project's common blocks and namelists
  const scopes = new Map();
  const extras = new Map();
  const locate = () => {
    where.clear();
    index.clear();
    scopes.clear();
    extras.clear();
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

  // ---- links (SPEC §2.7). FORD's [[name]], [[name(kind)]], [[name:child]] and [[name(kind):child(kind)]] look in the
  // children of the entity whose doc holds them, then in its parent's (a unit's parent: the units and procedures of its
  // file), then in the project, then in the external projects (FORD's extra_mods first). Within one place FORD's order
  // decides between entities of one name (a module before a type, a type before an interface), then the page being
  // written. An entity without a heading of its own links to the heading that shows it: a component or a binding to its
  // type's, a generic's interface body or a procedure's internal procedure to its host's, and an argument, a type
  // parameter, a common block or a namelist to its procedure's or type's. A hidden entity links nowhere.
  const urlOf = (x) => {
    if (!x) return null;
    if (where.has(x.id)) return where.get(x.id);
    if (!shown(x)) return null;
    const p = E[x.parent];
    const under = x.kind === 'component' || x.kind === 'binding'
      || (x.kind === 'procedure' && (x.scope === 'interface' || x.scope === 'internal'));
    return under && p ? urlOf(p) : null;
  };
  // the kinds of entity an entity is, as LINK_KINDS names them
  const kindsOf = (x) => {
    if (x.kind === 'procedure') {
      const p = E[x.parent];
      if (x.scope === 'interface' && p?.kind === 'interface') {
        if (p.ikind === 'abstract') return ['absinterface', 'interface'];
        if (p.ikind === 'explicit') return ['interface', procKind(x)];
      }
      return [procKind(x)];
    }
    return x.kind === 'component' ? ['component', 'variable'] : [x.kind];
  };
  // a unit's parent scope: the units and external procedures of its file
  const topOf = new Map();
  for (const e of all) {
    if (e.parent) continue;
    if (!topOf.has(e.file)) topOf.set(e.file, []);
    topOf.get(e.file).push(e);
  }
  /** The names a scope holds (an entity, or `{ file }`), by lower-case name: [{ name, kinds, url, entity? }]. */
  const entriesOf = (x) => {
    const key = x.id ?? `\0${x.file}`;
    if (scopes.has(key)) return scopes.get(key);
    const names = new Map();
    scopes.set(key, names);
    const put = (name, kinds, url, entity) => {
      if (!name || !url) return;
      const k = lc(name);
      if (!names.has(k)) names.set(k, []);
      names.get(k).push({ name, kinds, url, entity });
    };
    for (const c of x.id ? children(x) : topOf.get(x.file) ?? []) {
      put(c.name, kindsOf(c), urlOf(c), c);
      if (c.kind !== 'enum') continue;
      for (const v of c.enumerators ?? []) if (!v.access || display.has(v.access)) put(v.name, ['enumerator', 'variable'], urlOf(c));
    }
    if (!x.id) return names;
    const here = urlOf(x);
    if (x.kind === 'procedure') {
      const from = x.args ? x : x.scope === 'separate' ? findInterface(x) ?? x : x;
      for (const a of [...(from.args ?? []), ...(from.result ? [from.result] : [])]) put(a.name, ['variable'], here);
    }
    if (x.kind === 'type') {
      for (const p of x.params ?? []) put(p.name, ['variable'], here);
      for (const f of x.finals ?? []) put(f, ['final'], resolve(f) ?? here);
    }
    for (const c of x.commons ?? []) put(c.name, ['common'], here);
    for (const n of x.namelists ?? []) put(n.name, ['namelist'], here);
    return names;
  };
  /** The project's entities of a lower-case name, with its common blocks and namelists. */
  const projectHits = (key) => {
    // built once a pass, by the pass's URLs; the empty name marks it built
    if (!extras.size) {
      extras.set('', []);
      for (const e of all) {
        for (const [list, kind] of [[e.commons, 'common'], [e.namelists, 'namelist']]) {
          for (const c of list ?? []) {
            const url = c.name ? urlOf(e) : null;
            if (!url) continue;
            if (!extras.has(lc(c.name))) extras.set(lc(c.name), []);
            extras.get(lc(c.name)).push({ name: c.name, kinds: [kind], url });
          }
        }
      }
    }
    const out = (index.get(key) ?? []).map((h) => (h.kind === 'enumerator'
      ? { name: key, kinds: ['enumerator', 'variable'], url: h.url, page: h.page }
      : { name: key, kinds: kindsOf(E[h.id]), url: h.url, page: h.page, entity: E[h.id] }));
    return [...out, ...(extras.get(key) ?? [])];
  };
  // outside the project: FORD's extra_mods, then the external projects' entities (src/model/external.js)
  const ext = externalIndex(opts.externalProjects ?? []);
  const extraMods = new Map(Object.entries(opts.extraMods ?? {})
    .filter(([, v]) => typeof v === 'string' && v).map(([k, v]) => [lc(k), v]));
  const externalHits = (key) => [
    ...(extraMods.has(key) ? [{ name: key, kinds: ['module'], url: extraMods.get(key) }] : []),
    ...ext.find(key).map((e) => ({ name: e.name, kinds: e.kinds, url: e.url, ext: e })),
  ];
  /**
   * The candidates that fit the kinds wanted, best first: by FORD's order of kinds (LINK_RANK, by which a site's pages
   * choose too), then on the page being written, then, of a name several files define, the nearest `from` (the file
   * of the doc that links): the same file, the same folder, then the fewest folders apart.
   */
  const choose = (cands, want, from) => {
    const fit = want ? cands.filter((c) => c.kinds.some((k) => want.includes(k))) : cands;
    const rank = (c) => Math.min(...c.kinds.map((k) => (Object.hasOwn(LINK_RANK, k) ? LINK_RANK[k] : 99)));
    const far = (c) => (from === undefined || !c.entity ? 0 : apart(from, c.entity.file));
    return fit.map((c, i) => ({ c, r: rank(c), here: c.page === current ? 0 : 1, d: far(c), i }))
      .sort((a, b) => a.r - b.r || a.here - b.here || a.d - b.d || a.i - b.i).map((x) => x.c);
  };
  // the places a doc's links look in first: an entity's own children and its parent's; a variable's host's
  const scopesOf = (ctx) => {
    if (!ctx) return [];
    if (ctx.host) return [ctx.host];
    const e = ctx.entity;
    return [e, e.parent ? E[e.parent] : { file: e.file }].filter(Boolean);
  };
  const candidates = (name, want, ctx) => {
    const key = lc(name);
    const out = [];
    for (const s of scopesOf(ctx)) out.push(...choose(entriesOf(s).get(key) ?? [], want));
    const from = ctx ? (ctx.host ?? ctx.entity)?.file : undefined;
    out.push(...choose(projectHits(key), want, from), ...choose(externalHits(key), want));
    return out;
  };
  const childOf = (c, child, want) => {
    const key = lc(child);
    const list = c.entity ? entriesOf(c.entity).get(key) ?? []
      : c.ext ? (ext.members(c.ext).get(key) ?? []).map((e) => ({ name: e.name, kinds: e.kinds, url: e.url, ext: e })) : [];
    return choose(list, want)[0]?.url ?? null;
  };
  // [[file.f90]] and [[name(sourcefile)]]: a source file, by its path or its name
  const sourceFiles = new Map();
  for (const f of ir.files) {
    for (const k of [lc(f.path), lc(path.posix.basename(f.path))]) if (!sourceFiles.has(k)) sourceFiles.set(k, f);
  }
  // [[name(page)]]: a page of pages.dir, by its file's name
  const pagesBase = String(opts.pages?.baseUrl ?? '/docs/guide').replace(/\/$/, '');
  const guides = (opts.pageFiles ?? []).map((g) => ({
    ...g, url: `${pagesBase}/${g.file.replace(/\.md$/i, '').replace(/(^|\/)index$/i, '')}`.replace(/\/$/, '') || '/',
  }));
  const beyond = ext.size || extraMods.size ? ' or its external projects' : '';
  /**
   * The link resolver of a doc: `ctx` is `{ entity }` for an entity's doc, `{ host }` for a variable's (an argument's,
   * a result's, a type parameter's, an enumerator's), or null (the project, then the external projects).
   */
  const linker = (ctx) => (name, child, how = {}) => {
    const { kind, childKind } = how;
    const written = `[[${name}${kind ? `(${kind})` : ''}${child ? `:${child}${childKind ? `(${childKind})` : ''}` : ''}]]`;
    for (const k of [kind, childKind]) {
      if (k && !Object.hasOwn(LINK_KINDS, k)) return { unresolved: `${written} links to nothing: ${k} is no kind of entity FORD links to` };
    }
    if (kind === 'sourcefile' || kind === 'file' || (!kind && name.includes('.'))) {
      const f = sourceFiles.get(lc(name));
      if (!f) return { unresolved: `${written} links to nothing: no source file ${name}` };
      return opts.repo?.url ? { url: fileHref(f.path), label: name } : { label: shownPath(f.path) };
    }
    if (kind === 'page') {
      const g = guides.find((x) => [lc(path.posix.basename(x.file)), lc(path.posix.basename(x.file).replace(/\.md$/i, ''))]
        .includes(lc(name)));
      if (!g) return { unresolved: `${written} links to nothing: ${guides.length ? `no page ${name} in` : 'no page from'} pages.dir` };
      return { url: g.url, label: g.title || name };
    }
    let hits = candidates(name, kind && LINK_KINDS[kind], ctx);
    // [[name(subroutine)]] and [[name(function)]] that find none of that kind take any procedure, as FORD does
    if (!hits.length && kind && Object.hasOwn(LINK_FALLBACK, kind)) {
      hits = candidates(name, LINK_KINDS[LINK_FALLBACK[kind]], ctx);
    }
    if (!hits.length) {
      // a name an external project has, whose address was refused (not http or https)
      const refused = ext.refused(name);
      if (refused !== null) return { unresolved: `${written} links to nothing: ${name} in ${refused} has no http(s) address` };
      return { unresolved: `${written} links to nothing: no ${kind ? `${kind} ` : ''}${name} in the project${beyond}` };
    }
    if (!child) return hits[0].url;
    const want = childKind && LINK_KINDS[childKind];
    for (const c of hits) {
      const url = childOf(c, child, want);
      if (url) return url;
    }
    return { url: hits[0].url, unresolved: `${written} links to ${name}, which has no ${childKind ? `${childKind} ` : ''}${child}` };
  };
  const projectLink = linker(null);
  /** A name's URL, in the project or else outside it: for the names the pages write themselves (and Doxygen's \ref). */
  const resolve = (name, child) => {
    const r = projectLink(name, child);
    return typeof r === 'string' ? r : r?.url ?? null;
  };
  /**
   * The page of a module a use statement in `file` names: the project's module of the name nearest the file (the same
   * file, the same folder, then the fewest folders apart), else FORD's extra_mods, else an external project's.
   */
  const moduleUrl = (name, file) => {
    const m = names.module(name, file);
    if (m) return urlOf(m);
    return extraMods.get(lc(name)) ?? ext.module(name)?.url ?? null;
  };
  /**
   * The heading of what a CALL in e names (`isCall`; else a function reference), as e's call graph resolves it
   * (graphs.js, names.call): the names in e's scopes and their use statements, then the project's external procedures
   * of the name, the nearest. A variable of the name (a procedure pointer) gives its own heading; a dummy argument
   * nothing; a routine outside the project its interface body's heading, else an external project's procedure of the
   * name. Null for one the pages hide.
   */
  const callUrl = (e, name, isCall = true) => {
    const r = names.call(e, name, isCall);
    if (r?.variable) return urlOf(r.variable);
    if (r?.none) return null;
    if (r?.node && (!r.node.library || r.node.url)) return r.node.url ?? null;
    return choose(externalHits(lc(name)), LINK_KINDS.procedure)[0]?.url ?? null;
  };
  /** The entity of a type or a kind name that an external project's module gives, or null. */
  const externalMember = (mod, name, want) => {
    const m = ext.module(mod);
    if (!m) return null;
    const kinds = want === 'type' ? ['type'] : ['variable'];
    return (ext.members(m).get(lc(name)) ?? []).find((e) => e.kinds.some((k) => kinds.includes(k))) ?? null;
  };
  // the diagnostics of the links and aliases, once each (the split renders a page up to MAX_PASSES times)
  const found = new Map();
  const note = (d) => {
    const key = `${d.code}\0${d.file}\0${d.line}\0${d.message}`;
    if (!found.has(key)) found.set(key, { code: d.code, severity: d.severity, file: d.file, line: d.line, message: d.message });
  };
  // a name several files define (a module in three folders, programs of one name, copies of an external procedure):
  // a note (info) at its first copy, with the files, which --strict does not fail on; links, the Calls, Uses and Used
  // by lines and the graphs take the copy nearest the file that names it
  const definedIn = new Map();
  for (const e of all) {
    if (e.parent || !e.name) continue;
    const key = `${e.kind}:${e.kind === 'submodule' ? `${lc(e.ancestor)}:` : ''}${lc(e.name)}`;
    if (!definedIn.has(key)) definedIn.set(key, []);
    definedIn.get(key).push(e);
  }
  for (const [first, ...rest] of definedIn.values()) {
    const files = [...new Set([first, ...rest].map((x) => x.file))];
    if (files.length < 2) continue;
    const what = first.kind === 'procedure' ? (first.proc === 'function' ? 'function' : 'subroutine')
      : first.kind === 'blockdata' ? 'block data' : first.kind;
    note({ code: 'duplicate-name', severity: 'info', file: first.file, line: first.line ?? 0,
      message: `${what} ${first.name} is defined in ${files.length} files (${files.join(', ')}): each copy is labelled by `
        + 'its folder, and links and graphs take the copy nearest the file that names it' });
  }
  // FORD's aliases: the site's own, the external projects' addresses, then the built-in url, page and media
  const aliases = { ...(opts.aliases ?? {}) };
  for (const [k, v] of Object.entries(opts.external ?? {})) {
    if (typeof v === 'string' && /^https?:\/\//i.test(v)) aliases[k] = v.replace(/\/$/, '');
  }
  aliases.url = base;
  if (opts.pages?.dir) aliases.page = pagesBase;
  // |media|: the path from the page being written to <out>/media, where generate copies the media (render sets it for
  // each page; the inventory's is relative to the manifest's folder)
  const MEDIA = './media';
  if (opts.pages?.media) aliases.media = MEDIA;
  // what every doc is rendered with
  const docOptions = { math: opts.math, languages: opts.languages, include: opts.include, aliases };
  // the copied media's files, for the images kept (lifter, below)
  const mediaFiles = new Set((Array.isArray(opts.mediaFiles) ? opts.mediaFiles : [])
    .filter((f) => typeof f === 'string' && f).map((f) => f.replace(/\\/g, '/').replace(/^(?:\.\/)+/, '')));

  /**
   * The images of a doc that show a file of the copied media: renderDoc shows an image with a relative path as its alt
   * text (its file would not import), so those at |media|/<file> (and, with `bare`, at media/<file>, as a FORD project
   * file writes them), whose file generate copies, are lifted out of the doc's lines while it renders and put back
   * after, from the copy (as guides.js does with a page's images). An HTML image of one becomes a Markdown image, which
   * a site's remark-image imports. `lines` lifts them from a block's lines; `restore` puts them back in a rendered doc.
   */
  const lifter = (bare = false) => {
    const found = [];
    const put = (s) => (found.length && typeof s === 'string' ? s.replace(LIFTED, (m, n) => found[Number(n)] ?? '') : s);
    const active = mediaFiles.size > 0 && aliases.media !== undefined;
    const restore = (doc) => (!found.length || !doc ? doc : {
      ...doc, summary: put(doc.summary), body: put(doc.body), returns: put(doc.returns),
      params: Object.fromEntries(Object.entries(doc.params ?? {}).map(([k, v]) => [k, put(v)])),
    });
    const fileOf = (dest) => {
      const m = (bare ? /^(?:\|media\||(?:\.\/)?media)\/([^?#]+)$/ : /^\|media\|\/([^?#]+)$/).exec(dest);
      if (!m) return null;
      let file = m[1];
      try {
        file = decodeURI(file);
      } catch {
        // as written
      }
      return mediaFiles.has(file) ? file : null;
    };
    // code spans keep what they hold
    const spansOf = (line) => [...line.matchAll(/(`+)[\s\S]*?\1/g)].map((m) => [m.index, m.index + m[0].length]);
    const inSpans = (spans, at) => spans.some(([a, b]) => at >= a && at < b);
    const liftLine = (line) => {
      const html = line.replace(/<img\b([^>]*?)\/?>/gi, (m, attrs, at) => {
        const src = /\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(attrs);
        const file = src && !inSpans(spansOf(line), at) ? fileOf(src[1] ?? src[2]) : null;
        if (!file) return m;
        const alt = /\balt\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(attrs);
        const dest = /[\s<>()]/.test(file) ? `<|media|/${file}>` : `|media|/${file}`;
        return `![${(alt?.[1] ?? alt?.[2] ?? '').replace(/[[\]\\]/g, '\\$&')}](${dest})`;
      });
      const spans = spansOf(html);
      return html.replace(IMAGE, (m, alt, dest, title, at) => {
        if (inSpans(spans, at)) return m;
        const file = fileOf(dest.startsWith('<') ? dest.slice(1, -1) : dest);
        if (!file) return m;
        const url = `${aliases.media}/${file}`;
        found.push(`![${safeInline(alt)}](${/[\s<>]/.test(url) ? `<${url}>` : url}${title ?? ''})`);
        return `\uE050${found.length - 1}\uE051`;
      });
    };
    /** A block's lines with its images of the copied media lifted out; code blocks keep theirs. */
    const lines = (list) => {
      if (!active || !Array.isArray(list)) return list;
      let fence = null;
      return list.map((line) => {
        const open = /^ {0,3}(`{3,}|~{3,})/.exec(line);
        if (fence) {
          if (open && open[1][0] === fence[0] && open[1].length >= fence.length && !line.slice(open[0].length).trim()) {
            fence = null;
          }
          return line;
        }
        if (open) {
          fence = open[1];
          return line;
        }
        return /!\[|<img\b/i.test(line) ? liftLine(line) : line;
      });
    };
    return { active, lines, restore };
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
  // how the graphs resolve names, which the Calls, Uses and Used by lines follow, with or without graphs
  let names = null;
  // drawn anew for each pass of the split, as the graphs keep the URLs of the nodes they have drawn
  const drawGraphs = () => {
    const model = graphModel(ir, { url: graphUrl, shown, classify, depth: graphOpts.depth, maxNodes: graphOpts.maxNodes,
      label: (e) => (qualifierOf.has(e.id) ? labelOf(e) : null) });
    names = model.names;
    graphs = opts.graphs === false ? null : model.graphs;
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
  // an entity, its hosts and its unit; after a submodule, its parent submodules and its module, whose names it sees
  // (of several of a name, the nearest, as the graphs find them)
  const scopeChain = (e) => {
    const chain = [];
    const seen = new Set();
    let x = e;
    while (x && !seen.has(x.id)) {
      seen.add(x.id);
      chain.push(x);
      if (x.parent) x = E[x.parent];
      else x = x.kind === 'submodule' ? names.parent(x) : null;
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
      const project = u.nature === 'intrinsic' ? undefined : names.module(mod, x.file) ?? undefined;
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
        // an external project's module: the name it gives (after the project, before the registry)
        const external = externalMember(mod, remote, want);
        if (external) return { external, renamed: !!item?.local, use: u, at: x };
        // a plain use of mpi_f08 or omp_lib gives the names the registry lists for it, as an only list does; so does
        // `use, intrinsic :: omp_lib`, as gfortran keeps its OpenMP modules with the intrinsic ones
        const library = cards ? moduleName(mod, remote, want, { links }) : null;
        if (library) return { library, renamed: !!item?.local, use: u, at: x };
        if (item) return { outside: mod, name: item.name, renamed: !!item.local, use: u, at: x };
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
      const how = { ...docOptions, resolve, name: x.name };
      const s = x.doc?.blocks?.length ? plainText(renderDoc(x.doc.blocks, how).summary) : '';
      summaries.set(x, s ? clip(s, 200) : '');
    }
    return summaries.get(x);
  };
  // the whole summary as plain text, for an index row and the description of a part of a group
  const plainSummaries = new WeakMap();
  const plainSummary = (x) => {
    if (!plainSummaries.has(x)) {
      const how = { ...docOptions, resolve, name: x.name };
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
  // a name of an intrinsic module: the compiler's page of the module, or the one FORD's extra_mods gives it
  const intrinsicRef = (written, hit) => {
    const mod = INTRINSIC_MODULES[hit.intrinsic];
    const key = lc(hit.name);
    const meaning = Object.hasOwn(mod.names, key) ? mod.names[key] : null;
    return {
      href: extraMods.get(lc(hit.intrinsic)) ?? mod.url,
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
  // a type or a kind an external project's module gives: its page there
  const externalRef = (written, hit) => {
    const e = hit.external;
    return {
      href: e.url,
      title: lc(written) === lc(e.name) ? written : `${written} ⇒ ${e.name}`,
      detail: `${e.kinds.includes('type') ? 'A derived type' : 'A variable'} of ${e.module}, in the external project ${e.project}`,
      note: `${hit.renamed ? 'Renamed in' : 'From'} the use of ${hit.use.module} at ${shownPath(hit.at.file)}:${hit.use.line}`,
    };
  };
  // a name an only list or a rename gives from a module outside the project: the URL FORD's extra_mods gives the
  // module, or no card
  const outsideRef = (written, hit) => {
    const href = extraMods.get(lc(hit.outside));
    if (!href) return null;
    return {
      href,
      title: lc(written) === lc(hit.name) ? written : `${written} ⇒ ${hit.name}`,
      note: `${hit.renamed ? 'Renamed in' : 'From'} the use of ${hit.use.module} at ${shownPath(hit.at.file)}:${hit.use.line}`,
    };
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
    else if (hit?.external) ref = externalRef(name, hit);
    else if (hit?.library) ref = libraryRef(name, hit);
    else if (hit?.outside) ref = outsideRef(name, hit);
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
  // a doc on its page: its links look in the entity's children and its parent's first (a variable's in its host's),
  // and what does not resolve is reported at the doc's lines
  const docOf = (x, name, host) => {
    const file = (x?.id ? x : host)?.file ?? '';
    // the images of the copied media are kept (lifter)
    const lift = lifter();
    const blocks = lift.active ? x?.doc?.blocks?.map((b) => ({ ...b, lines: lift.lines(b.lines) })) : x?.doc?.blocks;
    return lift.restore(renderDoc(blocks, {
      ...docOptions, resolve: linker(x?.id ? { entity: x } : host ? { host } : null), name, ns: `n${++seq}`,
      report: (d) => note({ ...d, file }),
    }));
  };
  const repoHref = (e) => {
    if (!opts.repo?.url) return undefined;
    const lines = e.lineEnd && e.lineEnd !== e.line ? `#L${e.line}-L${e.lineEnd}` : `#L${e.line}`;
    return `${fileHref(e.file)}${lines}`;
  };
  function shownPath(file) {
    return [opts.sourceRoot, file].filter(Boolean).join('/');
  }
  /**
   * A source file's page in the repository ([[file.f90]], and the source boxes' links), with `repo`: each segment of
   * repo.rev, of repo.root, and of the file's path percent-encoded, the slashes kept (`my src/a b.f90` gives
   * `my%20src/a%20b.f90`, and a rev `fix#12` gives `fix%2312`). repo.rev and repo.root, which a person writes, keep a
   * %XX they already hold (`my%20lib` stays); the file's path, read from disk, is encoded whole, a `%` in it as `%25`.
   */
  function fileHref(file) {
    const segments = (s, encode) => String(s).split('/').filter(Boolean).map(encode);
    const rel = [...segments(opts.repo.root ?? '', encodeGiven), ...segments(file, encodeURIComponent)].join('/');
    const rev = segments(opts.repo.rev ?? 'main', encodeGiven).join('/');
    return `${opts.repo.url.replace(/\/$/, '')}/blob/${rev}/${rel}`;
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
  // a module (or submodule) itself, a copy of a shared name with its qualifier
  const modLink = (m) => {
    const url = qualifierOf.has(m.id) ? urlOf(m) : null;
    return url ? `[${qualified(m, inlineCode(m.name))}](${url})` : link(m.name);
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
    // |media| from this page: a split page's index and parts are one folder down
    if (aliases.media !== undefined) aliases.media = parts.has(p) ? `.${MEDIA}` : MEDIA;
    const { head, sections } = p.unit ? unitPage(p.unit) : groupPage(p);
    const title = p.unit ? labelOf(p.unit) : p.group;
    const desc = p.unit ? plainText(docOf(p.unit, p.unit.name).summary)
      : p.procs.length === 1 ? plainText(docOf(p.procs[0], p.procs[0].name).summary) || `The external procedure ${labelOf(p.procs[0])}`
        : `External procedures: ${p.procs.map(labelOf).join(', ')}`;
    // the entities in page order, each with its section's title ('' on a page of external procedures)
    const items = sections.flatMap((s) => s.items.map((x) => ({ ...x, section: s.title })));
    return { head, sections, items, title, desc };
  };

  // ---- the split (SPEC §1.1). Pass 1 renders every page with the URLs of whole pages, and the entities of a page
  // over the budget are packed into parts by those sizes, up to the budget less RESERVE. Pass 2 renders with the parts'
  // URLs, which are longer: a unit with a part over the budget is packed again by these sizes, keeping free the room
  // its parts take besides their entities as measured and RESERVE on top, for the new parts' names lengthen the links
  // again; and a page they took over the budget is split. Pass 3 renders those, and a part still over the budget is
  // packed again with more room kept free, by as much as it is over, up to MAX_PASSES; what is still over the budget
  // is then reported (page-over-budget). A reference with no page over the budget renders once.
  const parts = new Map(); // plan entry -> [{ slug, items: indices into its entities in page order }]
  let rendered = plan.map(render);
  let passes = 1;
  if (budget) {
    // a page as written, with the longest search level while the reference's is not known
    const sized = (d) => bytes(`${d.front(search === 'auto' ? 'arguments' : search)}\n${d.mdx}`);
    // an entity's share of a page: its section, the blank line before it and its line in the front matter's toc
    const share = (x) => bytes(x.text) + 2 + bytes(tocLine(x.e));
    // what a unit packed again keeps free besides its entities' shares; it only grows, so its parts only shrink
    const reserves = new Map();
    for (let pass = 1; pass < MAX_PASSES; pass++) {
      let moved = false;
      plan.forEach((p, k) => {
        const r = rendered[k];
        if (!r.items.length) return;
        const now = parts.get(p);
        let reserve = RESERVE;
        if (!now) {
          if (!splits(r.items.length, sized(wholePage(p, r)), budget)) return;
        } else {
          // a part of one entity over the budget is reported, not packed again: no packing makes it smaller
          const onParts = partPages(p, r, now);
          const over = onParts.filter((d) => d.items.length > 1 && sized(d) > budget);
          if (!over.length) return;
          // the room the parts take besides their entities, as measured, and RESERVE again on top; on a unit packed
          // again before, its last room and as much again as its parts are over, if that is more
          const most = Math.max(...onParts.map((d) => sized(d) - d.items.reduce((n, x) => n + share(x), 0)));
          const before = reserves.get(p);
          reserve = Math.max(most + RESERVE, before === undefined ? 0 : before + Math.max(...over.map(sized)) - budget);
          reserves.set(p, reserve);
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
  if (aliases.media !== undefined) aliases.media = MEDIA;
  // the hpc page, after the overview, when the code uses an HPC feature (hpc-page.js)
  const hpc = opts.hpcPage === false ? null : hpcPage(hpcUses(), { base });
  if (hpc) drafts.unshift(hpc);
  drafts.unshift(overviewPage());
  // every page's fortran.search: the level asked for, or the richest within the search index's budget (search.js)
  const { level, projection } = searchLevel(drafts, search);
  const pages = drafts.map((d) => ({ path: d.path, url: d.url, title: d.title, mdx: `${d.front(level)}\n${d.mdx}` }));
  // the links' and aliases' diagnostics, by file and line, then what is over the budget at the end: a part of one
  // entity, which is never split, and what the passes left
  const diagnostics = [...found.values()].sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : a.line - b.line));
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
      pages: ['index', ...(hpc ? [HPC_SLUG] : []), ...sectionOf(['module'], 'Modules'), ...sectionOf(['submodule'], 'Submodules'), ...sectionOf(['program'], 'Programs'), ...sectionOf(['blockdata'], 'Block data'), ...sectionOf(['procedures'], 'Procedures')],
    },
  }];
  // a split page's folder lists its parts in order; its index page is the folder's own page (sidebar option B)
  plan.forEach((p, k) => {
    const list = parts.get(p);
    if (list) metas.push({ path: `${p.slug}/meta.json`, data: { title: rendered[k].title, pages: list.map((x) => x.slug) } });
  });
  const split = { pages: parts.size, parts: [...parts.values()].reduce((n, list) => n + list.length, 0), passes };
  // the level, and for auto the bytes of index projected at it, for generate's log line
  const searched = { level, bytes: projection ? projection[level] : null };
  return { pages, metas, diagnostics, split, search: searched, inventory: inventoryOf(), modules: modulesOf(),
    resolve: projectLink };

  // ------------------------------------------------------------ the inventory and modules.json (SPEC §2.6)

  /** A unit's file: its page, or its index page once split. */
  function unitFile(p) {
    return parts.has(p) ? `${p.slug}/index.mdx` : `${p.slug}.mdx`;
  }

  /** The file that holds an entity's section: its part's, once its unit is split, else its unit's page. */
  function entityFile(p, e) {
    return partOf.has(e.id) ? `${p.slug}/${partOf.get(e.id)}.mdx` : `${p.slug}.mdx`;
  }

  /**
   * Every entity a link or an embed can name, in page order, at its final URL (a part's, for an entity of a split
   * unit): each unit (`linalg`, its file its page or its index page, no anchor), each headed entity (`linalg::solve`; a
   * bare name for an external procedure) with the file that holds its section and its anchor, each type's components
   * and bindings (`linalg::dense_matrix%solve`) and each enum's enumerators, at their type's or enum's heading. Kinds:
   * module, submodule, program, blockdata, type, interface (a generic), absinterface, subroutine, function (an explicit
   * interface's body among them), variable, enum, component, binding, enumerator. `summary` is the doc's first
   * paragraph as plain text, at most 200 characters.
   */
  function inventoryOf() {
    const entities = [];
    const item = (ref, kind, name, url, file, anchorText, summary) => {
      const x = { ref, kind, name: name ?? '', url, file, anchor: anchorText };
      if (summary) x.summary = clip(summary, 200);
      entities.push(x);
    };
    for (const p of plan) {
      const unit = p.unit ? p.unit.name || (p.unit.kind === 'program' ? 'main' : p.unit.kind) : '';
      if (p.unit) item(unit, p.unit.kind, p.unit.name, p.url, unitFile(p), '', plainSummary(p.unit));
      for (const e of headed(p)) {
        const url = where.get(e.id);
        if (!url) continue;
        const ref = p.unit ? `${unit}::${e.name || anchor(e)}` : e.name;
        const file = entityFile(p, e);
        const kind = e.kind === 'procedure' ? (kindsOf(e)[0] === 'absinterface' ? 'absinterface' : procKind(e)) : e.kind;
        item(ref, kind, e.name, url, file, anchor(e), indexSummary(e));
        if (e.kind === 'type') {
          for (const c of children(e)) {
            if ((c.kind === 'component' || c.kind === 'binding') && shown(c)) {
              item(`${ref}%${c.name}`, c.kind, c.name, url, file, anchor(e), plainSummary(c));
            }
          }
        }
        if (e.kind === 'enum') {
          for (const x of e.enumerators ?? []) {
            if (!x.access || display.has(x.access)) item(p.unit ? `${unit}::${x.name}` : x.name, 'enumerator', x.name, url, file, anchor(e));
          }
        }
      }
    }
    return { version: INVENTORY_VERSION, aliases: { ...aliases }, entities };
  }

  /**
   * The modules as FORD's modules.json lists them (fordModules in inventory.js): each module's procedures, generic,
   * explicit and abstract interfaces, types (with their components and bindings) and variables that the pages show,
   * at their final URLs, relative to the output folder's.
   */
  function modulesOf() {
    const access = (x) => accessOf(x) ?? 'public';
    const list = plan.filter((p) => p.unit?.kind === 'module').map((p) => {
      const members = [];
      for (const c of children(p.unit)) {
        if (c.kind === 'procedure' && c.scope !== 'internal' && where.has(c.id)) {
          members.push({ name: c.name, kind: procKind(c), url: where.get(c.id), access: access(c) });
        } else if (c.kind === 'interface' && (c.ikind === 'abstract' || c.ikind === 'explicit')) {
          for (const b of children(c)) {
            if (b.kind !== 'procedure' || !where.has(b.id)) continue;
            members.push({ name: b.name, kind: c.ikind === 'abstract' ? 'absinterface' : 'interface', url: where.get(b.id),
              access: access(b), generic: false });
          }
        } else if (c.kind === 'interface' && where.has(c.id)) {
          members.push({ name: c.name, kind: 'interface', url: where.get(c.id), access: access(c), generic: true });
        } else if (c.kind === 'type' && where.has(c.id)) {
          const kids = children(c).filter(shown);
          members.push({
            name: c.name, kind: 'type', url: where.get(c.id), access: access(c), attribs: c.abstract ? ['abstract'] : [],
            components: kids.filter((x) => x.kind === 'component').map((x) => ({
              name: x.name, vartype: x.type?.base ?? '', access: access(x), attribs: [...(x.attrs ?? [])],
            })),
            bindings: kids.filter((x) => x.kind === 'binding').map((x) => ({
              name: x.name, access: access(x), deferred: !!x.deferred, generic: x.binding === 'generic',
              attribs: [x.nopass && 'nopass', typeof x.pass === 'string' && `pass(${x.pass})`,
                x.nonOverridable && 'non_overridable'].filter(Boolean),
            })),
          });
        } else if (c.kind === 'variable' && where.has(c.id)) {
          members.push({ name: c.name, kind: 'variable', url: where.get(c.id), access: access(c), vartype: c.type?.base ?? '',
            attribs: [...(c.parameter ? ['parameter'] : []), ...(c.attrs ?? [])] });
        }
      }
      return { name: p.unit.name, url: p.url, members };
    });
    return fordModules(list, base);
  }

  // ------------------------------------------------------------ the hpc page (SPEC §3.6, hpc-page.js)

  /**
   * The entity that stands for `x` on the pages, for the hpc page: `x` at its heading (an internal procedure or an
   * interface body at its host's), else, for one the pages hide, its nearest host that is shown, up to its unit's page.
   */
  function userOf(x) {
    // a copy of a shared name, or an entity inside one, takes the copy's qualifier (`refine` · solvers)
    let top = x;
    while (top.parent && E[top.parent]) top = E[top.parent];
    const q = qualifierOf.get(top.id)?.text;
    for (let y = x; y; y = y.parent ? E[y.parent] : null) {
      const url = urlOf(y);
      if (url) return { name: nameOf(y), url, ...(q ? { qualifier: q } : {}) };
    }
    return null;
  }

  /** The hpc page's section of a library routine (routineHit's answer); null for an intrinsic procedure. */
  function sectionOfHit(hit) {
    if (hit.lib === 'lapack') return hit.library === 'blas' ? 'blas' : 'lapack';
    return { scalapack: 'scalapack', mpi: 'mpi', openmp: 'omp', openacc: 'acc' }[hit.lib] ?? null;
  }

  /**
   * Where the code uses each HPC feature (hpc-page.js's HpcUse), with the final URLs, in page order: every entity of
   * each page's unit or group, all the way down, shown or not, each at userOf's place. Per entity:
   * - its OpenMP, OpenACC and CUDA Fortran directives (but end directives), by construct;
   * - the library routines it calls and the library functions it references, as the "Calls:" lines find them (the
   *   project's names win), with their cards (but with hpc.cards false), BLAS's and LAPACK's with their family lines; a
   *   BLAS routine or an `mpi_` routine the registry lacks without a card; intrinsic procedures are left out;
   * - the calls of the project's wrappers (hpc.wrappers), under the library each wraps;
   * - the HPC modules it uses (mpi, mpi_f08, omp_lib, openacc, cudafor, …) and include 'mpif.h';
   * - whether it uses coarrays.
   */
  function hpcUses() {
    const uses = [];
    const seen = new Set();
    const cond = (c) => (c?.length ? prettyCond(c) : '');
    const routine = (e, name, called, c, user) => {
      const w = wrappers.get(lc(name));
      if (w) {
        const href = callUrl(e, name, called);
        uses.push({ section: w.kind, kind: 'wrapper', label: w.name, ...(href ? { href } : {}), aside: 'wrapper', user,
          cond: cond(c) });
        return;
      }
      if (callUrl(e, name, called)) return;
      const r = libraryCall(e, name, called);
      if (!r) return;
      const { hit, own } = r;
      if (hit && (called || hit.entry.kind === 'function')) {
        const section = sectionOfHit(hit);
        if (!section) return;
        const family = familyLineOf(hit);
        uses.push({ section, kind: 'routine', label: hit.name, card: cards ? cardOf(hit, { mkl: usesMkl(), links }) : null,
          ...(family ? { family } : {}), user, cond: cond(c) });
      } else if (!hit && called) {
        // what the registry lacks, named as the badges and the graphs tell it: an extension of BLAS, an MPI routine
        const section = classifyLibrary(own, { subroutine: true }) === 'blas' ? 'blas' : /^mpi_/i.test(own) ? 'mpi' : null;
        if (section) uses.push({ section, kind: 'routine', label: name, card: null, user, cond: cond(c) });
      }
    };
    const visit = (e) => {
      if (!e || seen.has(e.id)) return;
      seen.add(e.id);
      const user = userOf(e);
      if (user) {
        for (const d of e.hpc?.directives ?? []) {
          const section = { omp: 'omp', acc: 'acc', cuf: 'cuda' }[d.family];
          if (d.end || !d.construct || !section) continue;
          uses.push({ section, kind: 'directive', label: `!$${d.family} ${d.construct}`,
            card: cards ? directiveCard(d.family, d.construct, { links }) : null, user, cond: cond(d.cond) });
        }
        for (const c of e.calls ?? []) if (!c.local) routine(e, c.name, true, c.cond, user);
        for (const r of e.refs ?? []) if (!r.includes('%')) routine(e, r, false, null, user);
        for (const u of e.uses ?? []) {
          const k = Object.hasOwn(HPC_MODULES, lc(u.module)) ? HPC_MODULES[lc(u.module)] : null;
          if (k && HPC_SECTION[k]) {
            uses.push({ section: HPC_SECTION[k], kind: 'module', label: `use ${u.module}`, card: null, user,
              cond: cond(u.cond) });
          }
        }
        if (mpifUsers().has(e.id)) {
          uses.push({ section: 'mpi', kind: 'include', label: "include 'mpif.h'", card: null,
            aside: 'deprecated: use mpi_f08', user, cond: '' });
        }
        if (e.hpc?.coarray) uses.push({ section: 'coarray', kind: 'user', label: '', card: null, user, cond: '' });
      }
      for (const c of children(e)) visit(c);
    };
    for (const p of plan) for (const e of p.unit ? [p.unit] : p.procs) visit(e);
    return uses;
  }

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
      subject: r.items.length === 1 ? r.items[0].e : p.unit ?? p.procs[0],
      alone: r.items.length === 1 ? titleOf(r.items[0].e) : '',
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
      // a copy of a shared name: the qualifier after the code, as the lists have it
      const text = qualified(e, inlineCode(qualifierOf.has(e.id) ? nameOf(e) : titleOf(e)));
      const cells = [`<span id="${anchor(e)}" />[${text}](${where.get(e.id)})`, kindWord(e)];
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
      const unit = p.unit ? qualified(p.unit, inlineCode(nameOf(p.unit))) : inlineCode(r.title);
      const blocks = [`Part of [${unit}](${p.url}): ${escapeText(range, { links: false })}.`];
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

  /**
   * An entity's heading as written: its name, an external procedure of a shared name's with its qualifier; an unnamed
   * enum is titled by its enumerators.
   */
  function titleOf(e) {
    if (e.kind === 'enum' && !e.name) return e.enumerators.map((x) => x.name).join(', ') || 'enumeration';
    return qualifierOf.has(e.id) ? labelOf(e) : e.name;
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
    if (procs.length === 1) return plainSummary(procs[0]) || `The external procedure ${labelOf(procs[0])}`;
    return `External procedures: ${procs.map(labelOf).join(', ')}`;
  }

  // ------------------------------------------------------------ page bodies

  function overviewPage() {
    const card = (p) => {
      const summary = p.unit ? plainText(docOf(p.unit, p.unit.name).summary) : `${p.procs.length} external procedure${p.procs.length > 1 ? 's' : ''}: ${p.procs.map(labelOf).join(', ')}`;
      const title = p.unit ? labelOf(p.unit) : p.group;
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
    // after the description: the project's badges and line, then the introduction, a FORD doc whose headings stay
    // headings (ids apart from the sections' own)
    const head = [projectLine(opts.project)];
    if (typeof opts.intro === 'string' && opts.intro.trim()) {
      const ids = new Set(['modules', 'submodules', 'programs', 'block-data', 'procedures', 'dependencies']);
      // the images of the copied media, at |media|/x or, as a FORD project file writes them, at media/x, are kept
      const lift = lifter(true);
      const lines = introLines(opts.intro.replace(/\r/g, '').split('\n'));
      head.push(lift.restore(renderDoc([{ dir: 'before', line: 1, lines: lift.lines(lines) }], {
        ...docOptions, style: 'ford', resolve: projectLink, ns: 'intro', headings: { ids },
        report: (d) => note({ ...d, file: 'output.intro' }),
      })).body);
    }
    return {
      path: 'index.mdx',
      url: base,
      title,
      description,
      // the overview's fortran has the search level only: it is no unit's page
      front: (level) => `---\ntitle: ${yamlString(title)}\ndescription: ${yamlString(description)}\n`
        + `fortran:\n  search: ${yamlString(level)}\n---\n`,
      mdx: `{/* Generated by fumadocs-fortran. Do not edit. */}\n\n${[...head, ...parts].filter(Boolean).join('\n\n')}\n`,
    };
  }

  /**
   * A FORD project file's text as the overview's intro reads it, outside code blocks: its links to FORD's pages
   * relative to FORD's output top (`page/a/b.html`, `./page/a/b.html`) read as |page|/a/b.html, which renderDoc makes
   * the converted page's URL, when pages.dir is set; and Python-Markdown's abbreviation definitions (`*[API]: …`),
   * which FORD's page does not show, are left out.
   */
  function introLines(lines) {
    let fence = null;
    const out = [];
    for (const line of lines) {
      const open = /^ {0,3}(`{3,}|~{3,})/.exec(line);
      if (fence || open) {
        if (!fence) fence = open[1];
        else if (open && open[1][0] === fence[0] && open[1].length >= fence.length && !line.slice(open[0].length).trim()) {
          fence = null;
        }
        out.push(line);
        continue;
      }
      if (/^ {0,3}\*\[[^\]\n]+\]:/.test(line)) continue;
      out.push(aliases.page === undefined ? line
        : line.replace(/(\]\(\s*<?|\bhref\s*=\s*["'])(?:\.\/)?page\/(?=[^\s)"'<>]*\.html)/g, '$1|page|/'));
    }
    return out;
  }

  /**
   * What the overview says about the project (`project`, from fpm.toml): its badges, then a quiet line with its version,
   * licence, authors, maintainers and copyright.
   */
  function projectLine(project) {
    if (!project || typeof project !== 'object') return '';
    const out = [];
    const kinds = (project.badges ?? []).filter((k) => typeof k === 'string' && k);
    if (kinds.length) out.push(badges(kinds.map((kind) => ({ kind }))));
    const names = (list) => {
      const xs = (Array.isArray(list) ? list : []).filter((x) => typeof x === 'string' && x.trim());
      return xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`;
    };
    const items = [
      ['Version', project.version], ['Licence', project.license],
      [project.authors?.length > 1 ? 'Authors' : 'Author', names(project.authors)],
      [project.maintainers?.length > 1 ? 'Maintainers' : 'Maintainer', names(project.maintainers)],
      ['Copyright', project.copyright],
    ].filter(([, v]) => typeof v === 'string' && v.trim()).map(([k, v]) => `${k}: ${escapeText(v.trim(), { links: false })}`);
    if (items.length) out.push(`<small>${items.join(' · ')}</small>`);
    return out.join('\n\n');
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
    if (u.kind === 'submodule') {
      // its module and parent submodule as the graphs find them: of several of a name, the nearest
      const to = (name, x) => {
        const url = x ? urlOf(x) : resolve(name);
        return url ? `[${qualified(x, inlineCode(name))}](${url})` : inlineCode(name);
      };
      const parent = u.parentSubmodule ? names.parent(u) : null;
      head.push(`Submodule of ${to(u.ancestor, names.module(u.ancestor, u.file))}`
        + `${u.parentSubmodule ? `, a descendant of ${to(u.parentSubmodule, parent)}` : ''}.`);
    }
    const uses = usesLine(u);
    if (uses) head.push(uses);
    const usedBy = usedByLine(u);
    if (usedBy) head.push(usedBy);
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

  /**
   * A page of external procedures: its head (with two or more procedures, the strip of their variants first, then the
   * files they are from), and one untitled section of them.
   */
  function groupPage(p) {
    const head = [variantStrip(p.procs),
      `External procedure${p.procs.length > 1 ? 's' : ''} from ${[...new Set(p.procs.map((e) => inlineCode(e.file)))].join(', ')}.`];
    return { head: head.filter(Boolean), sections: [{ title: '', items: p.procs.map((e) => ({ e, text: procSection(e) })) }] };
  }

  /**
   * The strip of a group page's procedures (SPEC §1.8), when it has two or more: a FortranVariant a procedure, in
   * variant order (s, d, c, z, ds, zc, then others: variants.js), its name as written, its precision letters in lower
   * case (its BLAS or LAPACK family's, or a one-letter prefix it shares with the others), and a link to its heading:
   * its anchor on this page, or its part's URL once the page is split. Self-closing, with no text, so that it gives
   * the search index nothing.
   */
  function variantStrip(procs) {
    if (procs.length < 2) return '';
    const names = procs.map((e) => e.name);
    const pool = [...procs];
    const ordered = orderVariants(names).map((n) => pool.splice(pool.findIndex((e) => e.name === n), 1)[0]);
    const line = (e) => `<FortranVariant${attr('name', titleOf(e))}`
      + `${attr('href', partOf.has(e.id) ? where.get(e.id) : `#${anchor(e)}`)}`
      + `${attr('precision', precisionOf(e.name, names))} />`;
    return `<FortranVariants>\n${ordered.map(line).join('\n')}\n</FortranVariants>`;
  }

  // ------------------------------------------------------------ sections

  function heading(e, text = titleOf(e)) {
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
      const of = block?.name ? `the interface ${link(block.name)} of ` : '';
      out.push(`Implements ${inlineCode(iface.name)}, declared in ${of}${mod ? modLink(mod) : 'its module'}.`);
    }
    // argument docs: the procedure's own, else its interface's (by name), else \param
    const inherited = {};
    for (const a of iface?.args ?? []) {
      const d = docOf(a, a.name, iface).body;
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
    // the body in the submodule's ancestor module: of several modules of that name, the nearest; in a module, the body
    // in that module itself (a module several files define has an ID of its own in each)
    const ancestor = E[e.parent]?.ancestor?.toLowerCase();
    const bodies = separateBodies.get(String(e.name ?? '').toLowerCase()) ?? [];
    if (!ancestor) return bodies.find((x) => E[E[x.parent]?.parent] === E[e.parent]) ?? null;
    return nearest(bodies.filter((x) => {
      const m = E[x.parent]?.parent ? E[E[x.parent].parent] : null;
      return m?.kind === 'module' && lc(m.name) === ancestor;
    }), e.file);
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
    let doc = docOf(a, a.name, scope).body || (Object.hasOwn(params, key) ? params[key] : '') || '';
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
      // the name as the type statement writes it, linked to the heading of the type it names, or to its page in an
      // external project
      const parent = parentOf(t);
      const url = parent ? where.get(parent.id) : lookupName(t.extends, 'type', t)?.external?.url;
      out.push(`Extends ${url ? `[${inlineCode(t.extends)}](${url})` : inlineCode(t.extends)}.`);
    }
    if (params.length) {
      // the row reads as the declaration `integer, kind :: k = dp` does: the type "integer, kind" and one pill
      // "default dp"; the declaration says it as Fortran
      out.push(argsTable('Type parameters', params.map((p) => {
        const type = p.attr ? `${prettyType(p.type) ?? 'integer'}, ${p.attr}` : prettyType(p.type);
        const attrs = p.init !== undefined ? `default ${p.init}` : '';
        const decl = declOf({ ...p, attrs: p.attr ? [p.attr] : [] });
        return varRow({ ...p, init: undefined }, t, { type, attrs, decl, doc: docOf(p, p.name, t).body });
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
    const how = { ...docOptions, resolve, ns: 'v' };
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
      doc: docOf(x, x.name, en).body,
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
    // the project's wrappers of a library (hpc.wrappers): a call of one gives the caller the library's badge, titled
    // "via mp_bcast", or adds that to the badge it has
    if (wrappers.size) {
      const via = new Map();
      for (const c of [...(e.calls ?? []), ...(e.refs ?? []).filter((r) => !r.includes('%')).map((name) => ({ name }))]) {
        const w = wrappers.get(lc(c.name));
        if (!w) continue;
        if (!via.has(w.kind)) via.set(w.kind, { label: w.label, items: [], names: new Set() });
        via.get(w.kind).items.push(c);
        via.get(w.kind).names.add(w.name);
      }
      for (const [kind, v] of via) {
        const title = `via ${[...v.names].join(', ')}`;
        const had = b.find((x) => x.kind === kind);
        if (!had) b.push({ kind, label: v.label, conditional: when(v.items), title });
        else {
          had.title = [had.title, title].filter(Boolean).join('; ');
          if (had.conditional !== when(v.items)) had.conditional = undefined;
        }
      }
    }
    // MPI's Fortran header, which MPI deprecates: the MPI badge says so
    if (mpifUsers().has(e.id)) {
      const had = b.find((x) => x.kind === 'mpi');
      if (had) had.title = [had.title, MPIF_TITLE].filter(Boolean).join('; ');
      else b.push({ kind: 'mpi', label: 'MPI', title: MPIF_TITLE });
      (had ?? b[b.length - 1]).deprecated = true;
    }
    return b;
  }

  /**
   * The entities that include MPI's Fortran header, mpif.h, whose use MPI deprecates: the innermost procedure or unit
   * that holds an include line of it, where the include was not found (an include-missing diagnostic, as where mpif.h
   * comes with the MPI library) or, in a file whose includes list it, where the source shows the line (read as the
   * source blocks are, with readSource); and the procedure or unit whose declarations it brought.
   */
  function mpifUsers() {
    if (mpif) return mpif;
    mpif = new Set();
    const owners = all.filter((x) => x.kind === 'procedure' || UNITS.has(x.kind));
    const mark = (file, line) => {
      let best = null;
      for (const x of owners) {
        if (x.file !== file || !(x.line <= line) || !((x.lineEnd ?? x.line) >= line)) continue;
        if (!best || x.line >= best.line) best = x;
      }
      if (best) mpif.add(best.id);
    };
    for (const d of ir.diagnostics ?? []) {
      if (d.code === 'include-missing' && /\bmpif\.h$/i.test(d.message ?? '')) mark(d.file, d.line);
    }
    if (typeof opts.readSource === 'function') {
      for (const f of ir.files ?? []) {
        if (!(f.includes ?? []).some((p) => /(?:^|\/)mpif\.h$/i.test(p))) continue;
        (linesOf(f.path) ?? []).forEach((l, i) => {
          if (MPIF_LINE.test(l)) mark(f.path, i + 1);
        });
      }
    }
    for (const x of all) {
      if (x.parent && /(?:^|\/)mpif\.h$/i.test(x.file ?? '') && E[x.parent] && E[x.parent].file !== x.file) {
        mpif.add(x.parent);
      }
    }
    return mpif;
  }

  /** A unit's badges: the HPC use of its procedures, and the HPC modules it uses. */
  function rollup(u) {
    const seen = new Map();
    // a unit's badge has no title, but that its code includes the deprecated mpif.h
    const note = (b) => {
      const prev = seen.get(b.kind);
      if (!prev) {
        seen.set(b.kind, { ...b, title: b.deprecated ? MPIF_TITLE : undefined,
          label: { omp: 'OpenMP', acc: 'OpenACC' }[b.kind] ?? b.label });
      } else {
        if (prev.conditional !== b.conditional) prev.conditional = undefined;
        if (b.deprecated) prev.title = MPIF_TITLE;
      }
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
      const url = moduleUrl(u.module, e.file);
      // a module of a shared name with its qualifier: the copy the name finds
      const text = qualified(names.module(u.module, e.file), inlineCode(u.module));
      const target = url ? `[${text}](${url})` : text;
      return `${target}${only ? ` (${only})` : ''}${u.cond ? ` when ${escapeText(prettyCond(u.cond))}` : ''}`;
    });
    return `**Uses:** ${items.join('; ')}`;
  }

  /**
   * A module's users, after its Uses line: each unit and external procedure whose code uses the module (its own use
   * statements, or those of anything in it), as its dependency graph draws them, in page order, linked to its page or
   * heading, with the condition all its uses stand under. Empty for any other unit, and for a module no unit uses.
   */
  function usedByLine(u) {
    if (u.kind !== 'module') return '';
    const items = [];
    for (const { t, conds } of usersOf(lc(u.name))) {
      // a user of the name whose use statements find another module of it (nearer its file) is that one's
      if (t === u || !shown(t) || names.module(u.name, t.file) !== u) continue;
      const url = urlOf(t);
      const name = qualified(t, inlineCode(nameOf(t)));
      const cond = conds.size === 1 && !conds.has('') ? ` when ${escapeText([...conds][0])}` : '';
      items.push(`${url ? `[${name}](${url})` : name}${cond}`);
    }
    return items.length ? `**Used by:** ${items.join(', ')}` : '';
  }

  /**
   * The units and external procedures that use a module, by its lower-case name, in page order: { t, conds }, conds
   * the conditions of their uses of it ('' for one without). Built once, from every use statement but intrinsic ones.
   */
  function usersOf(key) {
    if (!moduleUsers) {
      moduleUsers = new Map();
      for (const p of plan) {
        for (const t of p.unit ? [p.unit] : p.procs) {
          const found = new Map();
          const visit = (x) => {
            for (const use of x.uses ?? []) {
              if (use.nature === 'intrinsic') continue;
              const m = lc(use.module);
              if (!found.has(m)) found.set(m, new Set());
              found.get(m).add(use.cond ? prettyCond(use.cond) : '');
            }
            for (const c of children(x)) visit(c);
          };
          visit(t);
          for (const [m, conds] of found) {
            if (!moduleUsers.has(m)) moduleUsers.set(m, []);
            moduleUsers.get(m).push({ t, conds });
          }
        }
      }
    }
    return moduleUsers.get(key) ?? [];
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
   * A name a procedure or program calls: a link to the project's heading for it (a procedure's first), else to an
   * external project's procedure; a library routine's card (the registry's title, summary and page), when neither has
   * the name and not every call of it goes through a procedure pointer the caller declares (`local`); else the name as
   * code.
   */
  function callee(e, name, local = false) {
    // a call through a procedure pointer the caller declares goes where the pointer points, which the IR does not know
    const url = local ? null : callUrl(e, name);
    // an external procedure of a shared name with the qualifier of the copy the call finds
    const copy = url ? (copiesOf.get(`procedures:${lc(name)}`) ?? []).find((x) => urlOf(x) === url) : null;
    if (url) return `[${qualified(copy, inlineCode(name))}](${url})`;
    const hit = local || !cards ? null : libraryCall(e, name)?.hit;
    const card = hit ? cardOf(hit, { mkl: usesMkl(), links }) : null;
    if (!card) return inlineCode(name);
    return `<FortranRef${attr('href', card.href)}${attr('title', card.title)}${attr('detail', card.detail)}`
      + `${attr('note', card.note)}>${inlineCode(name)}</FortranRef>`;
  }

  /**
   * A library routine `e` calls (`called`: a CALL names it; else a function reference), as the registry knows it:
   * { own, hit }, `own` the routine's own name and `hit` routineHit's answer, null when the registry has no routine of
   * the name; null when the name is the project's. The project wins: a procedure, generic interface or variable of
   * the name anywhere in it (shown or not), or a dummy argument in scope, is no library routine, nor is a procedure
   * pointer `e` declares (callee asks for none); an interface body that only describes the routine (a hidden explicit
   * interface for dgesv) does not count. A use statement in scope that names it (only, or a rename) gives the routine's
   * own name; an intrinsic's name that a module other than an intrinsic one gives is that module's procedure; a
   * function's name is some other subroutine's. Both hold unless the registry has a subroutine of the name, which a
   * CALL names: `call reshape` is ScaLAPACK's reshape, a use statement's reshape too.
   */
  function libraryCall(e, name, called = true) {
    const key = lc(name);
    if (ownNames().has(key) || dummiesOf(e).has(key)) return null;
    const bound = useOf(e, key);
    const own = bound ? lc(bound.item.name) : key;
    if (own !== key && ownNames().has(own)) return null;
    const fortran = !bound || bound.use.nature === 'intrinsic' || FORTRAN_MODULES.has(lc(bound.use.module));
    return { own, hit: routineHit(own, { intrinsic: fortran, called }) };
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

/** A segment of a URL that a person wrote, percent-encoded, keeping each %XX it already holds as it is. */
const encodeGiven = (s) => s.split(/(%[0-9A-Fa-f]{2})/).map((p, i) => (i % 2 ? p : encodeURIComponent(p))).join('');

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
