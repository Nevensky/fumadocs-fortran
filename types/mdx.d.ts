// fumadocs-fortran/mdx. Typed without fumadocs' and unified's types, so that it fits any version of them: the options
// are those of fumadocs-mdx's applyMdxPreset, and the schema a Standard Schema, as fumadocs-mdx takes a collection's.

import type { FortranFrontmatter } from './index.js';
import type { FortranLanguageOptions } from './shiki.js';

/**
 * What withFortran adds to the site's options: maths and graphs, which the pages can have, the grammars', the search
 * level of the pages that do not give theirs, the references the site's own pages use, and links in their code.
 */
export interface FortranMdxOptions {
  /**
   * Maths: the default exports of remark-math and rehype-katex, which the site installs, for the $…$ and $$…$$ of the
   * pages. KaTeX runs before fumadocs' code blocks, also in what the site's function for rehypePlugins makes, with
   * katexMacros under the macros of the site's own options (as `rehypeKatex: [rehypeKatex, { macros }]`, or a
   * rehype-katex in the site's own rehypePlugins, which moves there).
   */
  math?: { remarkMath: Pluggable; rehypeKatex: Pluggable };
  /**
   * Graphs: fumadocs-core's remarkMdxMermaid, which turns each ```mermaid block into `<Mermaid chart="…" />`, so the
   * site registers the Mermaid component of fumadocs-fortran/mermaid. Default false.
   */
  graphs?: boolean;
  /**
   * The options of the Fortran grammars in the code blocks, as getFortranLanguages takes them: `fixedLineLength: 132`
   * for fixed form compiled with -ffixed-line-length-132, and the directives and fypp switched off. Default: theirs.
   */
  grammars?: FortranLanguageOptions;
  /**
   * The search level of the pages whose front matter has no `fortran.search` (default `full`): `full` keeps the text
   * of every component; `arguments` gives each argument table one record per documented argument,
   * `<name>: <first sentence of its doc>`, in the place of its text; `entities` leaves argument tables out, keeping
   * headings and doc text. At every level an index page's tables (FortranIndex), source blocks (FortranSource) and
   * graphs (FortranGraph) give no records.
   */
  search?: 'full' | 'arguments' | 'entities';
  /**
   * The folders generate wrote, a folder or a list, relative to the current folder, whose inventories the site's own
   * pages use: [[links]] to their entities, FORD's |aliases|, {!file!} includes and <auto-fortran entity="…" /> embeds
   * (remarkFortran, of fumadocs-fortran/remark, with `{ api }`). It goes first among fumadocs' remark plugins, after
   * fumadocs-mdx's remarkInclude and before remarkHeading, so that the table of contents, the heading ids, images, the
   * search records and the site's own plugins see what it puts in; a remarkFortran in the site's own remarkPlugins, a
   * list or a function form, with its own options (aliases, root), moves there too, and gets this `api` unless it
   * names its own. A list then becomes a function form, which places the rest of it where applyMdxPreset places one.
   */
  api?: string | readonly string[];
  /**
   * Links in the site's own Fortran code blocks (transformerFortranLinks, of fumadocs-fortran/shiki, after the other
   * transformers): a name the code uses links to its page when it is an entity of the `api` folders' references, or
   * else a routine of BLAS, LAPACK, ScaLAPACK, MPI, OpenMP or OpenACC (the pages their cards link to), so that a
   * project's own dgemm links to the project's page. Names in comments, strings and directives stay plain. A remark
   * plugin goes into remarkPlugins with it: it makes each page with Fortran code depend on the folders' manifests,
   * so that a reference generated again updates the links. Default false; it throws a TypeError with preset
   * 'minimal' or `rehypeCodeOptions: false`, which leave out fumadocs' code blocks.
   */
  codeLinks?: boolean;
}

/**
 * The MDX options for fumadocs-mdx's applyMdxPreset (a collection's mdxOptions) or defineConfig's mdxOptions: the
 * site's own options, with the Fortran grammars (for Shiki, fumadocs 16's highlighter) and transformers added to
 * fumadocs' code blocks (rehypeCodeOptions, on fumadocs' defaults), a Fortran block's language in lower case, F90 as
 * f90 (a remark plugin, in remarkPlugins), the components' text, rather than their tags, in the search records (the
 * filterElement of remarkStructureOptions), as much of it as each page's search level keeps (a remark plugin right
 * before remark-structure), and, on request, maths, graphs, remarkFortran for the site's own pages (`api`, first in
 * remarkPlugins) and links in their Fortran code blocks (`codeLinks`). It throws a TypeError for a `search` other than
 * the three levels, for an `api` that is neither a folder nor a list of folders, and for a `codeLinks` other than true
 * or false.
 */
export declare function withFortran<T extends object = {}>(
  options?: T & FortranMdxOptions & OwnFunctions<T>,
): MdxOptions<T>;

/**
 * A page schema that validates as `base` does and keeps the `fortran` field of the generated pages, which a schema
 * such as fumadocs' pageSchema drops and a strict one refuses: `schema: fortranPageSchema(pageSchema)`. `base` is any
 * Standard Schema (Zod, Valibot, ArkType, …); extend it first, as the result is no Zod schema. A `fortran.search` other
 * than the three levels is an issue.
 */
export declare function fortranPageSchema<S extends StandardSchema<any, any>>(base: S): PageSchema<S>;

/** A remark or rehype plugin, or a plugin with its options. */
type Pluggable = ((...args: any[]) => any) | [(...args: any[]) => any, ...any[]];

/**
 * The site's own options that hold functions, as applyMdxPreset takes them, so that the parameters of one have a type:
 * its plugins, and those of the options of fumadocs' plugins. Those that T has are left out, and FortranMdxOptions has
 * none: a parameter that two types declare gets neither's, and a site's options can have applyMdxPreset's type, in
 * withFortran<DefaultMDXOptions>(…) or in a constant that is DefaultMDXOptions & FortranMdxOptions.
 */
type OwnFunctions<T> =
  & ('remarkPlugins' extends Keys<T> ? {} : {
    /**
     * The site's own remark plugins: a list, which goes among fumadocs' plugins, or a function that takes fumadocs'
     * list and returns the whole one, `(defaults) => [myPlugin, ...defaults]`.
     */
    remarkPlugins?: Plugins;
  })
  & ('rehypePlugins' extends Keys<T> ? {} : {
    /** The site's own rehype plugins, likewise. */
    rehypePlugins?: Plugins;
  })
  & Own<T, 'recmaPlugins'> & Own<T, 'rehypeCodeOptions'> & Own<T, 'remarkCodeTabOptions'> & Own<T, 'remarkHeadingOptions'>
  & Own<T, 'remarkImageOptions'> & Own<T, 'remarkNpmOptions'> & Own<T, 'remarkRehypeOptions'>
  & Own<T, 'remarkStructureOptions'>;

/** An option of the site's own, unless T has it. */
type Own<T, K extends string> = K extends Keys<T> ? {} : { [P in K]?: Value };

/** The options that T has, or that one type of a union has: applyMdxPreset's is one of its two presets. */
type Keys<T> = T extends unknown ? keyof T : never;

/** A list, whose entries can be conditions, or a function of fumadocs' list; MDX itself takes null and undefined. */
type Plugins = readonly Value[] | ((defaults: Pluggable[]) => readonly Value[]) | null | undefined;

/** Any value, where the parameters of a function, also of one that another returns or an object holds, are any. */
type Value =
  | ((this: any, ...args: any[]) => Value | void) | readonly Value[] | { readonly [option: string]: Value }
  | object | string | number | boolean | null | undefined;

/**
 * The site's options with withFortran's, typed loosely, as applyMdxPreset takes them: T has `boolean` for a `false`
 * and `string` for a `'minimal'`, which applyMdxPreset would refuse.
 */
type MdxOptions<T> = { [K in Exclude<keyof T, keyof FortranMdxOptions>]: any } & {
  remarkPlugins?: any;
  rehypePlugins?: any;
  rehypeCodeOptions?: any;
  remarkStructureOptions?: any;
};

/** A Standard Schema (https://standardschema.dev), as fumadocs-mdx takes a collection's schema. */
interface StandardSchema<Input, Output> {
  readonly '~standard': {
    readonly version: 1;
    readonly vendor: string;
    readonly validate: (value: unknown) => SchemaResult<Output> | Promise<SchemaResult<Output>>;
    readonly types?: { readonly input: Input; readonly output: Output } | undefined;
  };
}

type SchemaResult<Output> =
  | { readonly value: Output; readonly issues?: undefined }
  | {
    readonly issues: ReadonlyArray<{
      readonly message: string;
      readonly path?: ReadonlyArray<PropertyKey | { readonly key: PropertyKey }> | undefined;
    }>;
  };

/** The schema with the `fortran` field: what the page data has. */
type PageSchema<S> = S extends StandardSchema<infer I, infer O>
  ? StandardSchema<I & { fortran?: FortranFrontmatter }, O & { fortran?: FortranFrontmatter }>
  : never;

// only what is exported above is public
export {};
