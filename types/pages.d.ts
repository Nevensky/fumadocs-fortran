// fumadocs-fortran: from the model to the pages (docs, pages, graphs, generate, the page and HPC options, the
// pages' front matter). Its declarations are re-exported by types/index.d.ts.

import type { ExtractOptions } from './extract.js';
import type { Diagnostic, DocBlock, Entity, FortranIR, FortranType } from './model.js';

/** An entity's documentation, rendered as MDX-safe Markdown. */
export interface RenderedDoc {
  style: 'ford' | 'doxygen' | 'lapack' | 'none';
  /** The first paragraph. */
  summary: string;
  /** The whole documentation, summary included. */
  body: string;
  /** Argument docs from Doxygen's \param, by lower-case name. */
  params: Record<string, string>;
  /** The intents \param[in|out|in,out] states, by lower-case name. */
  paramIntents: Record<string, 'in' | 'out' | 'inout'>;
  /** The "X is DOUBLE PRECISION array, …" lines of LAPACK argument docs. */
  paramTypes: Record<string, string>;
  returns?: string;
  meta: Record<string, string>;
  /** Doxygen's \ingroup. */
  group?: string;
  deprecated?: boolean;
}

/** Renders the raw doc blocks of one entity in the style they were written in (FORD, Doxygen or LAPACK). */
export declare function renderDoc(blocks: DocBlock[] | undefined, options?: RenderDocOptions): RenderedDoc;

/**
 * What a link resolver gives for a name: its URL; or an object, `url` the link (none: the name stays as code), `label`
 * the text shown instead of the name as written, and `unresolved` the message of a `link-unresolved` diagnostic (a
 * link that names nothing, or a child its parent lacks while it links to the parent); or null: the name names nothing.
 */
export type LinkTarget = string | { url?: string; label?: string; unresolved?: string } | null;

/** A diagnostic of a doc's links and aliases, at the line of the doc block that holds the text. */
export interface DocDiagnostic {
  /** `link-unresolved` (a warning): a `[[link]]` that names nothing; `alias-unknown` (info): a `|name|` that is no alias. */
  code: 'link-unresolved' | 'alias-unknown';
  severity: 'warning' | 'info';
  message: string;
  line: number;
}

export interface RenderDocOptions {
  /**
   * The link of a name the doc names: FORD's `[[name]]`, `[[name(kind)]]`, `[[name:child]]` and
   * `[[name(kind):child(kind)]]` (with `how`, the kinds as written, in lower case: module, submodule, type, interface,
   * absinterface, procedure, subroutine, function, variable, program, blockdata, common, namelist, enum, sourcefile,
   * page, and FORD's proc, block, file, bound, final, constructor and modproc), and Doxygen's `\ref` and `\see`. A name
   * that does not resolve is shown as code.
   */
  resolve?: (name: string, child?: string, how?: { kind?: string; childKind?: string }) => LinkTarget;
  /** The style the doc is read in. Default: the one its text shows. */
  style?: 'ford' | 'doxygen' | 'lapack';
  /** The entity's name: a Doxygen `\brief` that only repeats it (BLAS's `\brief \b DGEMM`) is not the summary. */
  name?: string;
  /** `katex` (default) writes $…$ for remark-math; `code` shows maths as code. */
  math?: 'katex' | 'code';
  /**
   * The languages of code blocks that a plugin of the site draws, kept as written. Any other that Fumadocs 16 or 17
   * cannot highlight becomes `text`.
   */
  languages?: string[];
  /** A prefix for the doc's footnote and link labels, unique on the page, so that two docs' labels do not clash. */
  ns?: string;
  /** Reads FORD's `{!file!}` includes; without it they are dropped. */
  include?: (file: string) => string | null;
  /**
   * FORD's `|name|` aliases; a name not here stays as written. When `page` is one, FORD's `|page|/a/b.html` becomes
   * `<page>/a/b` (`|page|/a/index.html`: `<page>/a`), and so does a link to `../page/a/b.html`.
   */
  aliases?: Record<string, string>;
  /**
   * Markdown headings stay headings, each with a unique id written `[#id]`: the one the author gives it, as in
   * `## Title {#id}`, else as FORD's toc makes it (lower case, punctuation dropped, a hyphen for each space; `_1`, `_2`
   * after a repeated one). Without, they are bold paragraphs. `ids` holds the ids taken already on the page, and gets
   * the doc's.
   */
  headings?: boolean | { ids?: Set<string> };
  /** Called for each `[[link]]` that names nothing (`link-unresolved`) and each `|name|` that is no alias (`alias-unknown`). */
  report?: (diagnostic: DocDiagnostic) => void;
}

/** An entity of an external project, as `buildOutputs` reads it from the project's modules.json. */
export interface ExternalEntity {
  name: string;
  /**
   * What it is: module, subroutine, function, interface, absinterface, type, variable, component (`variable` too) or
   * binding.
   */
  kinds: string[];
  /** Its page, absolute. */
  url: string;
  /** The module whose entry lists it. */
  module: string;
  /** A component's or a binding's type. */
  parent?: string;
  /** The external project's name. */
  project: string;
}

/** An external project (FORD's `external`), loaded. */
export interface ExternalProject {
  name: string;
  /** The address of the folder of its modules.json, ending in `/`. */
  url: string;
  entities: ExternalEntity[];
  /** The names left out of `entities` because their address is not http or https: a link to one says so. */
  refused?: string[];
}

/** An entity of the inventory, in the manifest. */
export interface InventoryEntity {
  /**
   * The readable reference: `linalg` for a unit, `linalg::solve` for its entities, `linalg::dense_matrix%solve` for a
   * component or a binding, a bare name for an external procedure.
   */
  ref: string;
  /**
   * module, submodule, program, blockdata, type, interface (a generic), absinterface, subroutine, function, variable,
   * enum, component, binding or enumerator.
   */
  kind: string;
  name: string;
  /** Its URL: its part's, for an entity of a split unit. */
  url: string;
  /**
   * The MDX file that holds its section, relative to the output folder: `<slug>.mdx`, `<slug>/<part>.mdx` in a split
   * unit, `<slug>/index.mdx` for a split unit itself.
   */
  file: string;
  /** Its heading's id (a component's, a binding's and an enumerator's: their type's or enum's); empty for a unit. */
  anchor: string;
  /** Its doc's first paragraph, as plain text, at most 200 characters. */
  summary?: string;
}

/** The reference's inventory: every entity a link or an embed can name. */
export interface FortranInventory {
  version: 1;
  /** The reference's aliases: `docs.aliases`, the external projects' addresses, and the built-in url, page and media. */
  aliases: Record<string, string>;
  entities: InventoryEntity[];
}

/** An output folder's manifest, `.fumadocs-fortran.json`. */
export interface FortranManifest {
  generator: 'fumadocs-fortran';
  version: string;
  /** The output folder's URL. */
  baseUrl?: string;
  repo?: { url: string; rev: string; root?: string };
  /** The folder's files, relative to it, sorted, itself left out. */
  files: string[];
  inventory?: FortranInventory;
}

export interface PageOptions {
  /** The URL of the output folder. Default: `/docs/api`. */
  baseUrl?: string;
  /** The overview page's title. Default: "API reference". */
  title?: string;
  /** The overview page's description. */
  description?: string;
  /** The access levels to show. Default: public and protected, as FORD. */
  display?: Array<'public' | 'protected' | 'private'>;
  /** Links each entity to its lines: `url` like https://github.com/org/code, `rev` a branch, tag or commit, `root` the IR's root inside the repository. */
  repo?: { url: string; rev?: string; root?: string };
  /** Shown before file paths. */
  sourceRoot?: string;
  /** `katex` (default) writes $…$ for remark-math; `code` shows maths as code, for a site without remark-math. */
  math?: 'katex' | 'code';
  /**
   * The languages of the docs' code blocks that a plugin of the site draws, such as `feynman`, kept as written here.
   * Any other that Fumadocs 16 or 17 cannot highlight becomes `text`, as a site does not build with it. Default: none.
   */
  languages?: string[];
  /** The output folder starts open in the sidebar. */
  defaultOpen?: boolean;
  /**
   * Reads FORD's `{!file!}` includes (`generate` and `buildOutputs` read them relative to `includeRoot`, by default the
   * project root, and only from under the root); without it they are dropped.
   */
  include?: (file: string) => string | null;
  /**
   * FORD's `|name|` aliases. As in FORD, the names of `external` stand for their addresses, and `|url|` (the output
   * folder's URL), `|page|` (`pages.baseUrl`, with `pages.dir`; FORD's `|page|/a/b.html` becomes
   * `<pages.baseUrl>/a/b`) and `|media|` (with `pages.media`: the path from the page to `<out>/media`, where `generate`
   * copies the media, `./media`, or `../media` from a split unit's pages; the inventory gives `./media`, relative to its
   * manifest's folder) are built in, over the others. A name that is none stays as written, with an `alias-unknown`
   * diagnostic (info).
   */
  aliases?: Record<string, string>;
  /**
   * Reads a source file, by its path in the model (relative to the project root), for the source blocks. `generate`
   * reads the files the model lists (the sources and the files they include) wherever they lie, and any other file
   * (one a `#line` marker names) only from under the root. Without it, entities only link to their lines.
   */
  readSource?: (file: string) => string | null;
  /**
   * `embed` (the default when `readSource` is given): each procedure, type, interface, variable and enum shows its
   * source lines in a collapsible block under it; `link`: only a link to them. Modules, submodules and programs only
   * ever link.
   */
  source?: 'embed' | 'link';
  /** The most lines an entity may span for its source to be embedded. Default: 400. */
  sourceMaxLines?: number;
  /**
   * The graphs, as ```` ```mermaid ```` blocks for fumadocs' `remarkMdxMermaid` (default on): each unit's
   * dependencies, each type's inheritance, each procedure's and generic's calls, and the overview's modules. `false`
   * leaves them out; an object sets how far they go and names the libraries of routines called by name. Without a
   * `classify`, the HPC registry's is used: BLAS (first), LAPACK, ScaLAPACK (with PBLAS, BLACS, its tools and REDIST),
   * MPI, OpenMP and OpenACC. A `classify` replaces it. A routine the project defines is the project's either way.
   * `calls: false` leaves out the procedures' and generics' call graphs (`--graphs units`), and keeps the dependency
   * and inheritance graphs, the overview's and a program's call graph.
   */
  graphs?: boolean | (Pick<GraphOptions, 'depth' | 'maxNodes' | 'classify'> & { calls?: boolean });
  /** The HPC registry in the pages: where library names' cards link to, and whether they have cards at all. */
  hpc?: HpcPageOptions;
  /**
   * The page budget: a unit's page, or a page of external procedures, whose MDX is over `maxBytes` bytes becomes a
   * folder (`<slug>/`) of an index page at the page's URL (`<slug>/index.mdx`) and part pages that hold its entities,
   * packed in page order up to `maxBytes` less 2,048 bytes each, with the folder's `meta.json` listing the parts. An
   * entity's URL becomes `<baseUrl>/<slug>/<part>#<anchor>`; the index page keeps each old anchor as the id of the
   * entity's row, which links to it. An entity larger than the budget has a part of its own, and a page still over the
   * budget gets a `page-over-budget` diagnostic (info). `false` never splits. Default: `{ maxBytes: 262144 }`.
   */
  split?: false | { maxBytes?: number };
  /**
   * The search level written into the front matter of every generated page, the overview's too (`fortran.search`),
   * which `withFortran` follows: `full` records the components' text (the arguments' docs), `arguments` one record per
   * documented argument (its name and the first sentence of its doc), `entities` only the headings and the doc text.
   * `auto` (the default) takes the richest level whose search index, projected from the pages' text as Fumadocs'
   * static index would hold it, is at most 8,000,000 bytes, else `entities`; `full`, `arguments` or `entities` sets
   * one.
   */
  search?: 'auto' | 'full' | 'arguments' | 'entities';
  /**
   * The `hpc` page after the overview, which lists where the code uses OpenMP, OpenACC, MPI, BLAS, LAPACK, ScaLAPACK
   * and coarrays; `false` leaves it out. Default: `true`. The slug `hpc` is reserved: a unit or group of that name
   * gets `<kind>-hpc` (`module-hpc`, `program-hpc`, `procedures-hpc`).
   */
  hpcPage?: boolean;
  /**
   * The overview's introduction: Markdown read as a FORD doc after the description (and the project's line), with its
   * headings kept as headings, such as the body of a FORD project file (without its `[TOC]`). Its diagnostics are at
   * `output.intro`.
   */
  intro?: string;
  /**
   * What the overview says about the project, from `fpm.toml`: its version, licence, authors, maintainers and
   * copyright, and badges (`FortranBadge` kinds, such as `omp`, `mpi` and `blas`, for fpm's metapackages).
   */
  project?: {
    version?: string;
    license?: string;
    authors?: string[];
    maintainers?: string[];
    copyright?: string;
    badges?: string[];
  };
  /**
   * FORD's external projects, by name: the address of a site (whose `<address>/modules.json` is fetched, and kept in
   * `.fumadocs-fortran-cache/external/<name>.json` under the root for when it cannot be), or a folder holding a
   * modules.json that fumadocs-fortran wrote. `buildOutputs` and `generate` load them into `externalProjects`: names
   * in the docs' links, Uses and Calls lines, and the cards of the types and kinds a use of their modules gives, that
   * the project does not define link to their pages there, before the HPC registry's. A project that cannot be loaded
   * is left out with an `external-unreachable` warning; a kept copy is used with an `external-cached` warning.
   */
  external?: Record<string, string>;
  /** The external projects' entities, as `buildOutputs` loads them from `external`. */
  externalProjects?: ExternalProject[];
  /**
   * FORD's `extra_mods`: a module from outside the project, and the URL its uses link to: in Uses lines and links,
   * and in the cards of the names a use of it gives (an intrinsic module's names too).
   */
  extraMods?: Record<string, string>;
  /**
   * The Markdown files of `pages.dir`, relative to it, with their titles: `[[name(page)]]` links to
   * `<pages.baseUrl>/<file without .md>` (an `index.md` to its folder), titled. A link to a page that is not listed,
   * `|page|/a/b.html` or `../page/a/b.html`, is `link-unresolved`. `generate` lists them.
   */
  pageFiles?: Array<{ file: string; title?: string }>;
  /**
   * The files of `pages.media`, relative to it, as `generate` copies them into `<out>/media`: an image of a doc at
   * `|media|/<file>` (in the overview's introduction also `media/<file>`; an HTML `<img>` of one becomes a Markdown
   * image) whose file is listed is kept, from the copy; any other relative image shows its alt text. `buildOutputs`
   * and `generate` list them.
   */
  mediaFiles?: string[];
  /** The folder FORD's `{!file!}` includes are read from (FORD's `md_base_dir`), under the root. Default: the root. */
  includeRoot?: string;
  /**
   * The site's address, such as `https://org.github.io/code` (with the site's base path): with it and `public`, the
   * reference's `modules.json`, which FORD projects and other references read as an external project, is written to
   * `<public><baseUrl>/modules.json`, in FORD 7.0.13's format: each entity's `external_url` relative to its folder, as
   * FORD's reader needs, and the folder's address in `ford-metadata.url`. When only one of the two is set, or the
   * folder does not exist, a `modules-json` diagnostic (info) says why it is not written.
   */
  siteUrl?: string;
  /** The site's public folder, where `modules.json` goes, under the output folder's URL. */
  public?: string;
  /**
   * FORD's `page_dir` (`dir`): Markdown pages, with FORD's page metadata, converted to MDX pages under `out`, at
   * `baseUrl`, with the files copied with them; and FORD's `media_dir` (`media`), the files that pages and doc comments
   * show, copied as they are into the output folder's `media` folder, where FORD puts them (`<output_dir>/media`).
   * `buildOutputs` and `generate` default `out` to `content/docs/guide` (relative to the root) and `baseUrl` to
   * `/docs/guide`.
   */
  pages?: { dir?: string; out?: string; baseUrl?: string; media?: string };
  /**
   * First deletes the files the output folder's manifest lists, and every `.mdx` file under the folder whose banner
   * says fumadocs-fortran generated it (for a folder whose manifest was lost).
   */
  clean?: boolean;
}

export interface HpcPageOptions {
  /**
   * The page a library name's card links to, by library. A name the chosen provider has no page for links where it
   * would by default: oneMKL lacks some newer and older LAPACK routines, MPICH the MPI types, and libgomp OpenMP's
   * kinds. BLACS, REDIST and the ScaLAPACK tools link Netlib's pages with `mkl` too. A library or provider not listed
   * here throws.
   */
  links?: LinkProviders;
  /**
   * `false` leaves library names as code: the library routines of "Calls:" lines, mpi_f08's types and omp_lib's kinds
   * get no cards (`--library-cards none`). The graphs keep their colours. Default: `true`.
   */
  cards?: boolean;
  /**
   * The project's own wrappers of library routines, by name, with the library each wraps: `{ mp_bcast: 'mpi' }`. A
   * call of a listed procedure (or a reference of a listed function) gives its caller that library's badge, titled
   * "via mp_bcast", and the hpc page lists the wrapper under its library. The libraries are `mpi`, `openmp` (or `omp`),
   * `openacc` (or `acc`), `cuda`, `coarray`, `blas`, `lapack` and `scalapack`; any other throws a TypeError.
   */
  wrappers?: Record<string, string>;
}

/** The link providers of `hpc.links` (`--links lapack=mkl,mpi=mpich`); a library left out keeps its default. */
export interface LinkProviders {
  /**
   * BLAS and LAPACK: Netlib's pages, or Intel oneMKL's. Default: `mkl` when the code uses one of MKL's modules
   * (`lapack95`, `blas95`, `f95_precision`, `mkl_*`), else `netlib`.
   */
  lapack?: 'netlib' | 'mkl';
  /** ScaLAPACK, with PBLAS, BLACS, its tools and REDIST: as `lapack`, with the same default. */
  scalapack?: 'netlib' | 'mkl';
  /** MPI: Open MPI 5.0's manual (the default), MPICH's, or the MPI 5.0 standard (where MPI's types always link). */
  mpi?: 'openmpi' | 'mpich' | 'standard';
  /**
   * OpenMP: the specification of one version (default 5.2), or GCC's libgomp manual (for routines and environment
   * variables). What a version lacks links as by default: to 5.2's, else to the newest version that has it.
   */
  openmp?: '5.2' | '6.0' | '6.1' | 'libgomp';
  /** OpenACC: the OpenACC 3.4 specification (the default), or GCC's libgomp manual. */
  openacc?: 'spec' | 'libgomp';
  /** Intrinsic procedures: fortran-lang.org (the default), or gfortran's manual. */
  intrinsics?: 'fortran-lang' | 'gfortran';
}

export interface GraphOptions {
  /** The entity's page URL with its anchor; null for an entity without a heading (its node is not linked). */
  url?: (entity: Entity) => string | null;
  /**
   * The access filter: what it hides is not drawn, except what a page names anyway (a shown generic's specifics, a
   * shown binding's implementation, a type's ancestors). Default: every entity.
   */
  shown?: (entity: Entity) => boolean;
  /**
   * The library a routine called by name is from, by its lower-case name: a class such as `fdfLapack`, or a family
   * word such as `lapack`, `scalapack`, `blas` or `mpi`; null when the name is not known. It is asked only for names
   * the project does not define. `how.subroutine` says that a `CALL` names it, or an interface body declares it a
   * subroutine: a name can be a library's subroutine and an intrinsic function (ScaLAPACK's `reshape`). MPI, OpenMP,
   * OpenACC, CUDA (names starting with cuda, cublas, cufft, curand, cusparse or cusolver), coarray collectives and
   * BLAS are recognised without it; `buildPages` passes the HPC registry's, which knows LAPACK and ScaLAPACK too,
   * unless its `graphs` option gives one.
   */
  classify?: (name: string, how: { subroutine: boolean }) => string | null;
  /**
   * The most nodes a graph draws, the "… N more" node included (default 40; below 2 counts as 2, the subject and
   * "… N more"); for the overview, the most units (default 80). Past it, the routines from outside the project are
   * left out first (however many callers they have), the farthest first, then the farthest of the rest.
   */
  maxNodes?: number;
  /** How far uses and callees are followed (default 2). */
  depth?: number;
  /**
   * A project entity's node text; null or '' for its name. `buildPages` gives the units and external procedures of a
   * name that several of one kind share their labels, `name · folder`.
   */
  label?: (entity: Entity) => string | null;
}

/** Mermaid flowchart source (without a fence) for one IR's graphs; each method returns null when there is no graph. */
export interface FortranGraphs {
  /** What a unit uses (to `depth`), the units that use it, and its submodules and parents. */
  dependencies(unit: Entity | string): string | null;
  /** The types a type extends, up to the root, and those that extend it. */
  inheritance(type: Entity | string): string | null;
  /** A procedure's callees (to `depth`) and callers; also a program's callees and a generic's specifics. */
  calls(procedure: Entity | string): string | null;
  /** Every module, submodule and program, and the HPC libraries they use; null past `maxNodes` units. */
  overview(): string | null;
}

/** The graphs of an IR, as Mermaid flowcharts whose node classes `fumadocs-fortran/style.css` colours. */
export declare function buildGraphs(ir: FortranIR, options?: GraphOptions): FortranGraphs;

export interface GeneratedPage {
  /** Relative to the output folder. */
  path: string;
  url: string;
  title: string;
  mdx: string;
}

/**
 * The `fortran` field of a generated page's front matter. The overview page's has only `search`; an index page of a
 * split unit has `split`, and its part pages `part`.
 */
export interface FortranFrontmatter {
  /** The unit's kind, or `procedures` for a page of external procedures. Absent on the overview page. */
  kind?: 'module' | 'submodule' | 'program' | 'blockdata' | 'procedures';
  /**
   * What each `###` heading is, by its anchor (without `#`): for `fortranToc()` from `fumadocs-fortran/react`. Absent
   * on the overview page.
   */
  toc?: Record<string, 'type' | 'interface' | 'subroutine' | 'function' | 'variable' | 'parameter' | 'enum'>;
  /**
   * The index page of a unit split into parts (`<slug>/index.mdx`, at the unit's URL): its `FortranIndex` tables link
   * each entity to its part. Its `toc` is empty.
   */
  split?: true;
  /** A part page (`<slug>/<part>.mdx`): the slug of the unit it is part of. Its `toc` lists the part's entities. */
  part?: string;
  /** The page's search level, which `withFortran` follows (see `PageOptions.search`). */
  search?: 'full' | 'arguments' | 'entities';
}

/**
 * Builds the pages and sidebar files for an IR.
 *
 * Names from the HPC libraries carry hover cards from the package's registry (`registry/`, read the first time a
 * page needs it; when it cannot be read, the names are shown without cards, and the graphs colour only what names
 * tell, as `GraphOptions.classify` lists, leaving LAPACK and ScaLAPACK grey):
 * - in "Calls:" lines, a library subroutine the project does not define (no procedure, generic interface or variable
 *   of the name, shown or not, no dummy argument in scope, and no procedure pointer the caller declares through which
 *   every call of the name goes, `Call.local`; an explicit interface that only describes the routine, when it has no
 *   heading to link to, does not count) is a `FortranRef` with a title such as
 *   `subroutine MPI_Allreduce (MPI)`, the registry's summary where it has one, and a link where there is one: Netlib
 *   for BLAS, LAPACK and ScaLAPACK (Intel oneMKL's pages when the code uses MKL's modules: lapack95, blas95,
 *   f95_precision, mkl_*), Open MPI 5.0's manual (its development manual for a procedure 5.0 lacks), the OpenMP 5.2
 *   specification (a later one for a routine 5.2 lacks), the OpenACC 3.4 specification, and fortran-lang.org for an
 *   intrinsic subroutine (gfortran's manual for random_init and split; tokenize and MPI's predefined callbacks have
 *   no page, and their cards no href). A routine renamed by a use statement is looked up by its own name.
 *   A CALL of a function's name, or of an intrinsic's name that another module's use statement gives, is some other
 *   subroutine and has no card, unless the registry has a subroutine of that name (`call reshape` is ScaLAPACK's, not
 *   the intrinsic function); the project's procedures keep their links;
 * - in argument, result and component rows, mpi_f08's derived types (`type(MPI_Comm)`, `MPI_Status`, …) and omp_lib's
 *   kinds (`integer(omp_lock_kind)`) have cards when the declaration's scope sees the module (use, only, renames, host
 *   association, and through the project's modules; `use, intrinsic :: omp_lib` too, as gfortran keeps its OpenMP
 *   modules with the intrinsic ones): the registry's line on the name, the MPI 5.0 standard or the
 *   OpenMP specification, and the use statement it comes from. A project entity of the name wins; `use mpi`, whose
 *   handles are integers, gives none.
 *
 * `hpc.links` chooses other pages for the cards to link to, and `hpc.cards: false` leaves the names as code.
 *
 * A Calls card of a library routine also gives the registry's hints as its note (collective and nonblocking calls,
 * workspace queries, leading dimensions, INFO, array descriptors, mpi_f08's optional ierror), and a BLAS or LAPACK
 * routine's card its family line after the summary, on a line of its own (`?gesv: s [d] c z; ds zc`). A module's page
 * has a `**Used by:**` line after its Uses line: the units and external procedures that use it. A page of a group of
 * two or more procedures starts with a `FortranVariants` strip, a `FortranVariant` a procedure, in precision order.
 * With `hpcPage` (the default), `hpc.mdx`, after the overview, lists where the code uses OpenMP, OpenACC, CUDA Fortran,
 * MPI, BLAS, LAPACK, ScaLAPACK and coarrays, and who uses each.
 *
 * A type parameter's row reads as its declaration: the type `integer, kind` (or `integer, len`) and one attribute,
 * `default dp`, for `integer, kind :: k = dp`.
 *
 * In an argument, result, component, type-parameter or binding table, a name's card (its title, detail and note) is
 * given in the first row that names it; later rows of the table link the name without a card, and leave out a name
 * that has no page to link to (a kind parameter, a library name without one).
 *
 * The interface bodies of a generic that differ only in their arguments' and result's types and shapes (the same
 * procedure kind, argument names in order, intents, `optional` and `value` flags, other attributes and conditions, the
 * same result name and the same docs) are written once: a line `**N specific procedures:**` with their names, the
 * group's doc, and a table titled `Arguments of N specific procedures` (and `Result of N specific procedures`) whose
 * rows list the distinct types (`real(sp) | real(dp)`) and shapes (`(:), (:,:)`, a scalar as `scalar`), with no
 * declaration. The signature block keeps every body.
 *
 * A page over the page budget (`split`) becomes a folder: an index page at its URL, with the unit's head (badges, doc,
 * Uses, Calls, source and graphs) and, under each section's heading, a `FortranIndex` table of its entities (Name,
 * Kind and Summary; no Summary column over 2,000 entities); part pages named after their first entity's anchor, titled
 * `<unit>: <first> to <last>`, each starting with a line `Part of <unit>: <first> to <last>.` and holding the sections
 * as the whole page would; and the folder's `meta.json`, `{ title, pages }`. Every link, card and graph node goes to
 * the part. `diagnostics` holds a `page-over-budget` diagnostic (info) for each page still over the budget: a part
 * of one entity, which is never split, an index page, or a page with no entity to move; `split` counts the pages
 * split, the parts they became and the passes that rendered the pages (1 when none is over the budget, at most 5:
 * a part that the parts' longer URLs took over the budget is packed again).
 *
 * Links (FORD's `[[name]]`, `[[name(kind)]]`, `[[name:child]]` and `[[name(kind):child(kind)]]`) look in the children of
 * the entity whose doc holds them, then in its parent's (a unit's parent: the units and external procedures of its
 * file; an argument's, a result's, a type parameter's or an enumerator's: its procedure's, type's or enum's), then in
 * the project, then in FORD's `extraMods` and the external projects. Between entities of one name in one place, FORD's
 * order decides (a module before a submodule, a type, a procedure or generic interface, an abstract interface, a
 * program, block data), then the page being written, then, of a name several files define, the copy nearest the doc's
 * file (the same file, the same folder, then the fewest folders apart). A kind narrows the search: `[[point(interface)]]` is the generic
 * of the type `point`'s name. `[[file.f90]]` and `[[name(sourcefile)]]` link to a source file's page in `repo`, or show
 * its path as code; `[[name(page)]]` to a page of `pageFiles`. An entity without a heading of its own links to the
 * heading that shows it (a component or a binding to its type's). A link that names nothing is code, with a
 * `link-unresolved` warning; `[[name:child]]` whose child its parent lacks links to the parent, with the warning, and
 * so does a link to a page's heading that the page lacks to the page (as `buildOutputs` knows the headings).
 * `diagnostics` holds these, and the `alias-unknown` notes (info), once each, at the doc block's file and line (the
 * overview's introduction's at `output.intro`), before the `page-over-budget` notes.
 *
 * A Calls line resolves each name as the call graphs do: the caller's scopes and their use statements, then the
 * project's external procedures of the name, the nearest copy. Uses and Used by lines, and a submodule's parent, take
 * the module of the name nearest the user's file. A name several files define (a module, a program, an external
 * procedure) gives one `duplicate-name` note (info), at its first copy, listing the files. Units of one kind that share
 * a name are titled and listed as `name · folder` (with the file where two share a folder); the first in the sources
 * keeps the plain slug, the others take their folder's (`driver-bench`). The model is not changed.
 *
 * `inventory` lists every entity a link or an embed can name, at its final URL (SPEC §2.6), and `modules` the modules
 * as FORD's modules.json lists them (each entity's `external_url` relative to the output folder's URL). `resolve` is
 * the reference's link resolver, by the final URLs (the project, then FORD's `extraMods` and the external projects),
 * for docs outside the reference, such as the converted pages of `pages.dir`: `renderDoc`'s `resolve`. `search` is the
 * search level the pages' front matter gives (the one `auto` chose, or the one set), with the bytes of the search index
 * projected for the level `auto` chose (null for a level set).
 */
export declare function buildPages(ir: FortranIR, options?: PageOptions): { pages: GeneratedPage[]; metas: Array<{ path: string; data: { title: string; defaultOpen?: boolean; pages: string[] } }>; diagnostics: Diagnostic[]; split: { pages: number; parts: number; passes: number }; inventory: FortranInventory; modules: Array<Record<string, unknown>>; resolve: NonNullable<RenderDocOptions['resolve']>; search: { level: 'full' | 'arguments' | 'entities'; bytes: number | null } };

/**
 * Writes pages into a content folder, each only when its text changed, with the folder's manifest
 * (`.fumadocs-fortran.json`: the generator, its version, the overview's URL, the folder's files and `result`'s
 * inventory when it has one), which lets later runs delete only their own stale files. Paths are relative to `outDir`;
 * the manifest is not among them.
 */
export declare function writePages(result: { pages: GeneratedPage[]; metas: Array<{ path: string; data: object }>; inventory?: FortranInventory }, outDir: string): { written: string[]; changed: string[]; removed: string[] };

/**
 * Reads the sources and builds every file `generate` writes, without writing any: `files` maps each path, relative to
 * the root (`../` when the output folder is outside it), to its text, or to its bytes (a `Uint8Array`) for a file
 * copied as it is: the pages, the `meta.json` files, the output folder's manifest (`.fumadocs-fortran.json`, a
 * `FortranManifest`: `{ generator, version, baseUrl, repo?, files, inventory }`, the files relative to the folder, the
 * inventory an entity a line), with `siteUrl` and an existing `public` folder `<public><baseUrl>/modules.json`, and
 * FORD's pages and media: with `pages.media`, its files copied into `<out>/media` (FORD's `<output_dir>/media`) and
 * listed in the output folder's manifest; with `pages.dir`, its pages converted to MDX pages under `pages.out`
 * (default `content/docs/guide`), with a `meta.json` for each folder of pages, the files copied with them, and that
 * folder's own manifest (`{ generator, version, baseUrl, files }`). Without `readSource`, the source blocks are read
 * from the files the model lists (the sources and the files they include) wherever they lie, and from any other file
 * only under the root; without `include`, FORD's `{!file!}` includes are read relative to `includeRoot`, and only from
 * under the root (a converted page's also from its own folder). The external projects of `external` are loaded first;
 * a fetched modules.json is kept under the root, in `.fumadocs-fortran-cache/external/`, the only file this writes.
 * `[[name(page)]]` links to the pages of `pages.dir`. `diagnostics` holds a `no-sources` warning (line 0) for each path
 * of `sources` that does not exist or is a folder no file was read from, then the model's diagnostics, then the
 * external projects' (`external-unreachable`, `external-cached`; at `external.<name>`), then the pages'
 * (`link-unresolved`, `alias-unknown`, `duplicate-name`, `page-over-budget`), then FORD's pages' and media's (`pages-folder`,
 * `copy-skipped`, then the converted pages' `link-unresolved`, `alias-unknown`, `subpage-missing` and
 * `copy-skipped`), then a `modules-json` note (info) when `siteUrl` or `public` is set but modules.json is not written;
 * `pages` are the pages as `buildPages` gives them; `log` the lines to print about the pages besides the diagnostics:
 * `split 2 pages into 7 parts` when pages over the budget were split, and with `search: 'auto'` (the default) the level
 * it chose, `search: arguments (9.8 MB of index projected)`; `included` the files that the default `{!file!}` reader
 * read, as absolute paths, sorted.
 *
 * With `ir`, a model (as `dump` writes it: its JSON text, or the object that text parses to), no source is read and
 * the files are built from that model, whose version `readIR` checks (it throws on another major version): its paths
 * are relative to the root, the source blocks are read only from the files under the root (an entity whose file is
 * not there links to its lines), there are no `no-sources` warnings, and the reading options do nothing.
 */
export declare function buildOutputs(options: ExtractOptions & PageOptions & { out: string; ir?: FortranIR | string }): Promise<{ ir: FortranIR; files: Map<string, string | Uint8Array>; diagnostics: Diagnostic[]; pages: GeneratedPage[]; log: string[]; included: string[] }>;

/**
 * Reads the sources, builds the pages and writes them into `out`: `buildOutputs`, then each file whose text changed,
 * and the files the folder's old manifest lists and the new one does not are deleted, with the folders they leave
 * empty (a split page's, when it is whole again). With `clean`, the files the old manifest lists, and every `.mdx` file
 * under the folder whose banner says fumadocs-fortran generated it, are deleted first. `written`, `changed` and
 * `removed` are relative to `out`; `diagnostics` and `log` are `buildOutputs`'. A folder or file that cannot be written
 * throws an error whose `code` is `output-unwritable`. With `ir`, a model, the pages are built from it and no source is
 * read, as `buildOutputs` says (`generate --from-ir`).
 */
export declare function generate(options: ExtractOptions & PageOptions & { out: string; ir?: FortranIR | string }): Promise<{ ir: FortranIR; pages: GeneratedPage[]; written: string[]; changed: string[]; removed: string[]; diagnostics: Diagnostic[]; log: string[] }>;

/** The anchor of an entity on its page: its lower-case name; operators get fixed slugs such as `operator-plus`. */
export declare function anchorOf(entity: Pick<Entity, 'name' | 'kind' | 'id'>): string;

/** A type as written, with a blank after each top-level comma. */
export declare function prettyType(type: FortranType | null | undefined): string | undefined;

/** cpp conditions as words: `defined(USE_MPI)` reads as USE_MPI. */
export declare function prettyCond(conditions: string[]): string;


/**
 * Escapes plain text (Doxygen and LAPACK prose) for MDX. A bare URL becomes a link, unless `links` is false (for the
 * text of a link).
 */
export declare function escapeText(text: string, options?: { links?: boolean }): string;

/**
 * Makes Markdown safe for MDX while keeping it Markdown. `math: 'code'` makes a ```` ```math ```` block a text block,
 * for a site without rehype-katex; a block in one of `languages` keeps its language.
 */
export declare function safeMarkdown(markdown: string, options?: { math?: 'katex' | 'code'; languages?: string[] }): string;
