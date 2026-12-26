// fumadocs-fortran/shiki. Typed loosely, so that it fits any Shiki and fumadocs version without depending on their
// types: the grammars are Shiki LanguageRegistrations, the transformers ShikiTransformers.

/** A grammar as Shiki registers it. */
export interface FortranLanguage {
  name: string;
  scopeName: string;
  displayName?: string;
  aliases?: string[];
  embeddedLangs?: string[];
  embeddedLangsLazy?: string[];
  patterns: any[];
  repository: Record<string, any>;
  injections?: Record<string, any>;
  [key: string]: any;
}

export interface FortranLanguageOptions {
  /**
   * Where fixed-form lines end: 72 (the default), 132, or false for no limit. Text after it is a comment, as compilers
   * ignore it (sequence numbers in columns 73 to 80).
   */
  fixedLineLength?: number | false;
  /** Highlight OpenMP, OpenACC, CUDA Fortran and compiler directives, and !$ lines (default true). */
  directives?: boolean;
  /** Highlight fypp's directives and ${…}$ (default true). */
  fypp?: boolean;
}

/** The options of fortranRehypeCode: the grammars' own, and the highlighter they are for. */
export interface FortranRehypeCodeOptions extends FortranLanguageOptions {
  /**
   * The highlighter of the site's rehypeCode: `shiki`, which takes the grammars, as in fumadocs 16, or `highlights`, as
   * in fumadocs 17. Default: the one that fumadocs' rehypeCodeDefaultOptions in `base` tell, or `shiki` without them.
   */
  highlighter?: 'shiki' | 'highlights';
}

/** A Shiki transformer. */
export interface FortranTransformer {
  name: string;
  [hook: string]: any;
}

/**
 * The grammars, with the defaults of getFortranLanguages(): free form (`fortran`, also `fortran-free-form`, `f90` to
 * `f23`, `fpp` and `fypp`), fixed form (`fortran-fixed`, also `fortran-fixed-form`, `f`, `for`, `f77` and `ftn`),
 * and the directive and fypp grammars they bring in. Load them together.
 */
export const fortranLanguages: FortranLanguage[];

/** The grammars with other options, for `createHighlighter({ langs })` and the like. */
export function getFortranLanguages(options?: FortranLanguageOptions): FortranLanguage[];

/**
 * Options for fumadocs' rehypeCode, for fumadocs-mdx's `applyMdxPreset({ rehypeCodeOptions })`: `base` with the
 * grammars added to its `langs` and the two transformers to its `transformers`. Pass `rehypeCodeDefaultOptions` (from
 * fumadocs-core/mdx-plugins) or your own options as `base`, since rehypeCode replaces its default transformers with
 * the ones given. Shiki's `tokenizeTimeLimit` is 0, no limit, unless `base` sets it: a busy machine reaches the default
 * of 500 ms a line, and the rest of the line loses its colours.
 *
 * fumadocs 17 highlights with Highlights, which takes no TextMate grammars: there `langs` keeps only the languages made
 * for it, transformerFortranSyntax, before the other transformers, colours what its own Fortran leaves out, and
 * `langAlias` names a lexer for the fence names that it does not know.
 */
export function fortranRehypeCode<T extends object = {}>(
  base?: T,
  options?: FortranRehypeCodeOptions,
): WithoutKeys<T, 'langs' | 'transformers'> & {
  langs: any[];
  transformers: any[];
  langAlias?: Record<string, string>;
  tokenizeTimeLimit?: number;
};

/**
 * Omit for each member of a union: fumadocs' RehypeCodeOptions is one (a single theme or several), and a plain Omit
 * keeps only the keys its members share, which leaves out `theme` and `themes`.
 */
type WithoutKeys<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

/**
 * fumadocs' code notations in Fortran comments: `! [!code highlight]`, `[!code focus]`, `[!code ++]`, `[!code --]`
 * and `[!code word:name]`, each with an optional `:n`, and `C`, `c` or `*` comment lines in fixed form. Shiki's own
 * notation transformers do not know `!` comments.
 */
export function transformerFortranNotation(): FortranTransformer;

/**
 * Marks directive lines for a stylesheet: the line gets `className` (default `fdf-directive`), the HPC tone of
 * fumadocs-fortran's style.css (`fdf-kind-omp`, `fdf-kind-acc` or `fdf-kind-cuda`) and `data-directive` (`openmp`,
 * `openacc`, `cuf`, `conditional` for `!$` and `!@cuf` lines, or `compiler` for `!dir$` and its kin).
 */
export function transformerFortranDirectives(options?: { className?: string }): FortranTransformer;

/**
 * Colours what a highlighter without the package's grammars leaves whole or misreads in a Fortran block: directive and
 * conditional lines, fypp, and fixed form's debug lines, in the site's theme's colours. For Highlights, fumadocs 17's
 * highlighter, where fortranRehypeCode and withFortran add it; Shiki has the grammars instead.
 */
export function transformerFortranSyntax(options?: FortranLanguageOptions): FortranTransformer;

/**
 * A reference's inventory, as the manifest generate writes in its output folder (`.fumadocs-fortran.json`) holds it
 * (each entity's readable reference, `linalg::solve`, kind, name and page, `/docs/api/linalg#solve`), or the manifest:
 * looser than FortranInventory and FortranManifest (fumadocs-fortran), so that a manifest imported as JSON fits.
 */
type LinkedInventory =
  | { entities: ReadonlyArray<LinkedEntity>; [key: string]: unknown }
  | { inventory: { entities: ReadonlyArray<LinkedEntity>; [key: string]: unknown }; [key: string]: unknown };
type LinkedEntity = { ref: string; kind?: string; name?: string; url: string; [key: string]: unknown };

/** The options of transformerFortranLinks. */
export interface FortranLinksOptions {
  /**
   * The references whose entities' names link, the first that has a name winning: their inventories (or manifests),
   * or a function that returns them, asked for each code block, so that a reference generated again is read again.
   * A type's components and bindings, programs, files and pages do not link.
   */
  inventories?: ReadonlyArray<LinkedInventory> | (() => ReadonlyArray<LinkedInventory>);
  /**
   * The link of a name the inventories do not have, `{ href, title? }`, or null: library routines. `call` is true for
   * the name a CALL statement calls. withFortran's `codeLinks` gives the HPC registry's routines (BLAS, LAPACK,
   * ScaLAPACK, MPI, OpenMP and OpenACC), at the pages their cards link to.
   */
  routines?: (name: string, context: { call: boolean }) => { href: string; title?: string } | null | undefined;
  /** The class of each link (default `fdf-code-link`), which fumadocs-fortran's style.css underlines. */
  className?: string;
  /**
   * Where fixed-form lines end, as the grammars' option has it: 72 (the default), another column, or false for no
   * limit. What follows is a comment, whose names stay plain.
   */
  fixedLineLength?: number | false;
}

/**
 * Links in Fortran code blocks: a name the code uses becomes a link (`<a href title class>` around its tokens, which
 * keep their colours) to its page, when it is an entity of the references (`inventories`) or, failing that, a routine
 * `routines` knows, so that a project's own dgemm links to the project's page. Names in comments, strings, directive
 * and preprocessor lines stay plain, as do the language's keywords, a name after `%` or before `=>`, and a keyword
 * argument (`info=`).
 */
export function transformerFortranLinks(options?: FortranLinksOptions): FortranTransformer;

// only what is exported above is public (without this, a declaration file exports WithoutKeys too)
export {};
