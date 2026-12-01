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

export interface RenderDocOptions {
  /**
   * The URL of a name the doc links to (FORD's `[[name]]` and `[[name:child]]`, Doxygen's `\ref` and `\see`), or null
   * when it is unknown; the name is then shown as code.
   */
  resolve?: (name: string, child?: string) => string | null;
  /** The style the doc is read in. Default: the one its text shows. */
  style?: 'ford' | 'doxygen' | 'lapack';
  /** The entity's name: a Doxygen `\brief` that only repeats it (BLAS's `\brief \b DGEMM`) is not the summary. */
  name?: string;
  /** `katex` (default) writes $…$ for remark-math; `code` shows maths as code. */
  math?: 'katex' | 'code';
  /** A prefix for the doc's footnote and link labels, unique on the page, so that two docs' labels do not clash. */
  ns?: string;
  /** Reads FORD's `{!file!}` includes; without it they are dropped. */
  include?: (file: string) => string | null;
  /** FORD's `|name|` aliases; a name not here stays as written. */
  aliases?: Record<string, string>;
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
  /** The output folder starts open in the sidebar. */
  defaultOpen?: boolean;
  /**
   * Reads FORD's `{!file!}` includes (`generate` and `buildOutputs` read them relative to `includeRoot`, by default the
   * project root, and only from under the root); without it they are dropped.
   */
  include?: (file: string) => string | null;
  /** FORD's `|name|` aliases; a name not here stays as written. */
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
   * argument (its name and the first sentence of its doc), `entities` only the headings and the doc text. `auto` (the
   * default) takes the richest level whose search index, projected from the pages' text as Fumadocs' static index
   * would hold it, is at most 8,000,000 bytes, else `entities`; `full`, `arguments` or `entities` sets one.
   */
  search?: 'auto' | 'full' | 'arguments' | 'entities';
  /**
   * The `hpc` page after the overview, which lists where the code uses OpenMP, OpenACC, MPI, BLAS, LAPACK, ScaLAPACK
   * and coarrays; `false` leaves it out. Default: `true`.
   */
  hpcPage?: boolean;
  /**
   * The overview's introduction: Markdown read as a FORD doc after the description, such as the body of a FORD
   * project file (without its `[TOC]`).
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
   * FORD's external projects, by name: the address of a site, or a folder, whose `modules.json` lists its entities.
   * Names in the docs, Uses, Calls and cards that the project does not define link to their pages there.
   */
  external?: Record<string, string>;
  /** FORD's `extra_mods`: a module from outside the project, and the URL its uses link to. */
  extraMods?: Record<string, string>;
  /** The folder FORD's `{!file!}` includes are read from (FORD's `md_base_dir`), under the root. Default: the root. */
  includeRoot?: string;
  /**
   * The site's address, such as `https://org.github.io/code`: with it, the reference's `modules.json`, which FORD
   * projects read as an external project, is written into `public`, with absolute URLs.
   */
  siteUrl?: string;
  /** The site's public folder, where `modules.json` goes, under the output folder's URL. */
  public?: string;
  /**
   * FORD's `page_dir` (`dir`): Markdown pages, with FORD's page metadata, converted to MDX pages under `out`, at
   * `baseUrl`; and FORD's `media_dir` (`media`), the files that pages and doc comments show, copied with them.
   */
  pages?: { dir?: string; out: string; baseUrl?: string; media?: string };
  /**
   * First deletes the files the output folder's manifest lists, and every `.mdx` file under the folder whose banner
   * says fumadocs-fortran generated it (for a folder whose manifest was lost).
   */
  clean?: boolean;
}

export interface HpcPageOptions {
  /**
   * The page a library name's card links to, by library. A name the chosen provider has no page for links where it
   * would by default (BLACS and the ScaLAPACK tools have no MKL pages, MPI's types no MPICH pages, OpenMP's kinds no
   * libgomp pages). A library or provider not listed here throws.
   */
  links?: LinkProviders;
  /**
   * `false` leaves library names as code: the library routines of "Calls:" lines, mpi_f08's types and omp_lib's kinds
   * get no cards (`--library-cards none`). The graphs keep their colours. Default: `true`.
   */
  cards?: boolean;
  /**
   * The project's own wrappers of library routines, by name, with the library each wraps: `{ mp_bcast: 'mpi' }`. A
   * call of a listed procedure gives its caller that library's badge, titled "via mp_bcast".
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
 * split, the parts they became and the passes that rendered the pages (1 when none is over the budget, at most 3:
 * a part that the parts' longer URLs took over the budget is packed again).
 */
export declare function buildPages(ir: FortranIR, options?: PageOptions): { pages: GeneratedPage[]; metas: Array<{ path: string; data: { title: string; defaultOpen?: boolean; pages: string[] } }>; diagnostics: Diagnostic[]; split: { pages: number; parts: number; passes: number } };

/**
 * Writes pages into a content folder, each only when its text changed, with the folder's manifest
 * (`.fumadocs-fortran.json`: the generator, its version and the folder's files), which lets later runs delete only
 * their own stale files. Paths are relative to `outDir`; the manifest is not among them.
 */
export declare function writePages(result: { pages: GeneratedPage[]; metas: Array<{ path: string; data: object }> }, outDir: string): { written: string[]; changed: string[]; removed: string[] };

/**
 * Reads the sources and builds every file `generate` writes, without writing any: `files` maps each path, relative to
 * the root (`../` when the output folder is outside it), to its text: the pages, the `meta.json` files and the output
 * folder's manifest (`.fumadocs-fortran.json`: `{ generator, version, files }`, the files relative to the folder).
 * Without `readSource`, the source blocks are read from the files the model lists (the sources and the files they
 * include) wherever they lie, and from any other file only under the root; without `include`, FORD's `{!file!}`
 * includes are read relative to `includeRoot`, and only from under the root. `diagnostics` holds a `no-sources`
 * warning (line 0) for each path of `sources` that does not exist or is a folder no file was read from, then the
 * model's diagnostics, then the pages' (`page-over-budget`, info); `pages` are the pages as `buildPages` gives them;
 * `log` the lines to print about the pages besides the diagnostics: `split 2 pages into 7 parts` when pages over the
 * budget were split.
 */
export declare function buildOutputs(options: ExtractOptions & PageOptions & { out: string }): Promise<{ ir: FortranIR; files: Map<string, string>; diagnostics: Diagnostic[]; pages: GeneratedPage[]; log: string[] }>;

/**
 * Reads the sources, builds the pages and writes them into `out`: `buildOutputs`, then each file whose text changed,
 * and the files the folder's old manifest lists and the new one does not are deleted, with the folders they leave
 * empty (a split page's, when it is whole again). With `clean`, the files the old manifest lists, and every `.mdx` file
 * under the folder whose banner says fumadocs-fortran generated it, are deleted first. `written`, `changed` and
 * `removed` are relative to `out`; `diagnostics` and `log` are `buildOutputs`'. A folder or file that cannot be written
 * throws an error whose `code` is `output-unwritable`.
 */
export declare function generate(options: ExtractOptions & PageOptions & { out: string }): Promise<{ ir: FortranIR; pages: GeneratedPage[]; written: string[]; changed: string[]; removed: string[]; diagnostics: Diagnostic[]; log: string[] }>;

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
 * for a site without rehype-katex.
 */
export declare function safeMarkdown(markdown: string, options?: { math?: 'katex' | 'code' }): string;
