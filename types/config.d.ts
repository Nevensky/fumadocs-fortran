// fumadocs-fortran: the configuration (fumadocs-fortran.config.mjs) and loadConfig, which merges it with the command
// line, fpm.toml and a FORD project file. Its declarations are re-exported by types/index.d.ts.

import type { ExtractOptions, Marks } from './extract.js';
import type { LinkProviders, PageOptions } from './pages.js';

/**
 * The configuration: the default export of `fumadocs-fortran.config.mjs` (or `.js`), which needs no import, and the
 * shape of `[extra.fumadocs-fortran]` in `fpm.toml`. `root` is against the file's folder and every other path in the
 * file against `root`. A key that is not one of these is an error.
 */
export interface Config {
  /** A FORD project file, against the root: its settings, and its text as the overview's introduction. */
  ford?: string;
  /** The project's top folder, against the config file's folder. Default: the config file's folder. */
  root?: string;
  /** The Fortran sources. */
  sources?: {
    /** Files and folders to read, as the command line's paths. Default: the root. */
    dirs?: string[];
    /** Globs, relative to the root, of files and folders to skip. */
    exclude?: string[];
    /** File extensions to read, without dots. */
    extensions?: string[];
    /** Extensions read as fixed form. */
    fixedExtensions?: string[];
    /** Extensions read as free form. */
    freeExtensions?: string[];
    /** Read every file in one source form. */
    form?: 'free' | 'fixed';
    /** Fixed-form line length: 72 (default), 132, or 0 for no limit. */
    fixedLength?: number;
  };
  /** The C preprocessor: the built-in one's macros and include folders, or a command run instead of it. */
  cpp?: {
    macros?: Record<string, string | number | boolean>;
    includeDirs?: string[];
    keepAllBranches?: boolean;
    /** Run instead of the built-in cpp. Its `-D _OPENMP` or `-fopenmp` makes `!$` lines code in every file. */
    command?: string[] | string;
  };
  /** fypp, run on fypp sources. */
  fypp?: { command?: string[] | string; extensions?: string[] };
  /** Doc comments: their marks, FORD's `|name|` aliases, and the folder `{!file!}` includes are read from. */
  docs?: { marks?: Partial<Marks>; aliases?: Record<string, string>; includeRoot?: string };
  /** FORD's `page_dir`: Markdown pages converted to MDX pages under `out`, at `baseUrl`, with `media` copied. */
  pages?: { dir?: string; out?: string; baseUrl?: string; media?: string };
  /** The generated reference: where it goes and what its pages show. */
  output?: {
    dir?: string;
    baseUrl?: string;
    siteUrl?: string;
    public?: string;
    mode?: 'commit' | 'prebuild';
    title?: string;
    description?: string;
    intro?: string;
    defaultOpen?: boolean;
    display?: Array<'public' | 'protected' | 'private'>;
    math?: 'katex' | 'code';
    languages?: string[];
    source?: 'embed' | 'link';
    sourceMaxLines?: number;
    graphs?: 'mermaid' | 'none' | 'units' | boolean | { depth?: number; maxNodes?: number; calls?: boolean };
    split?: false | { maxBytes?: number };
    search?: 'auto' | 'full' | 'arguments' | 'entities';
    hpcPage?: boolean;
    project?: {
      version?: string;
      license?: string;
      authors?: string[];
      maintainers?: string[];
      copyright?: string;
      badges?: string[];
    };
  };
  /** The HPC registry in the pages: where cards link to, whether there are cards, and the project's wrappers. */
  hpc?: { links?: LinkProviders; cards?: boolean; wrappers?: Record<string, string> };
  /** The repository that entities link their lines in (GitHub's form, `URL/blob/REV/FILE#L10-L20`). */
  repo?: { url?: string; rev?: string; root?: string };
  /** FORD's external projects: name → the address (or folder) of their `modules.json`. */
  external?: Record<string, string>;
  /** FORD's `extra_mods`: a module from outside the project → the URL its uses link to. */
  extraMods?: Record<string, string>;
  /** A warning fails the command (exit 1), as an error does. Default: `false`. */
  strict?: boolean;
}

/** What loadConfig resolves, with every path absolute. */
export interface ResolvedConfig {
  /** The options of generate(), flat, as the JavaScript API takes them. */
  generate: ExtractOptions & PageOptions & { out: string };
  /** FORD's `page_dir` (`dir`) and `media_dir` (`media`), when either is configured. */
  pages?: { dir?: string; out: string; baseUrl: string; media?: string };
  /** `commit` (the default): the generated pages are committed; `prebuild`: the site writes them before it builds. */
  mode: 'commit' | 'prebuild';
  /** A warning fails the command, as an error does. */
  strict: boolean;
  /** FORD's external projects: name → the address (or folder) of their `modules.json`. */
  external: Record<string, string>;
  /** FORD's `extra_mods`: a module from outside the project → the URL its uses link to. */
  extraMods: Record<string, string>;
  /** The site's public folder. */
  publicDir?: string;
  /** The site's address. */
  siteUrl?: string;
  /** The files read: the config file, the FORD project file and `fpm.toml`. */
  files: { config?: string; ford?: string; fpm?: string };
  /** The keys of a FORD project file or `fpm.toml` that mean nothing here, each with the reason. */
  ignored: Array<{ file: string; key: string; reason: string }>;
  /** Where the reference may differ from FORD's, and values left out. */
  warnings: string[];
}

/** Returns its argument: for a config file in a folder that can import the package, which then has its types. */
export declare function defineConfig(config: Config): Config;

/**
 * Reads the configuration and merges its layers, highest first: `cli` (paths against `cwd`); the config file (`config`,
 * against `cwd`, else `fumadocs-fortran.config.mjs` or `.js` in `cwd` or the nearest folder above it, up to the
 * repository's root); `[extra.fumadocs-fortran]` of the root's `fpm.toml`; `[extra.ford]` of `fpm.toml`, or else the
 * FORD project file (`ford`, against `cwd`, or the config's `ford`), as FORD 7.0.13 chooses; `fpm.toml` itself; the
 * defaults. Objects merge key by key, and arrays replace, except that the command line's `sources.exclude` and
 * `cpp.includeDirs` add to the lists below them. Throws on an unknown key, a bad value or a file that cannot be read.
 */
export declare function loadConfig(options?: { cwd?: string; config?: string; ford?: string; cli?: Config }): Promise<ResolvedConfig>;
