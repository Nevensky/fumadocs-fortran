// fumadocs-fortran: reading the sources (files, form, cpp, doc-comment marks) into the model. Its declarations are
// re-exported by types/index.d.ts.

import type { FortranIR } from './model.js';

/** File extensions read by default, without the dot. */
export declare const EXTENSIONS: string[];

export interface ExtractOptions {
  /** The project folder; paths in the model are relative to it. Default: the current folder. */
  root?: string;
  /** Files and folders to read. Default: the root. */
  sources?: string[];
  /** Globs, relative to the root, of files and folders to skip. */
  exclude?: string[];
  /** File extensions to read, without dots. Default: {@link EXTENSIONS}. */
  extensions?: string[];
  cpp?: {
    /** Macros, as `-D` would define them: `{ _OPENMP: 1, USE_MPI: true, 'F(x)': 'x' }`. */
    macros?: Record<string, string | number | boolean>;
    /** Folders searched for `#include` and Fortran `include` files, after the including file's own folder. */
    includeDirs?: string[];
    /** Keep every `#if` branch instead of evaluating them (FORD's behaviour without preprocessing). */
    keepAllBranches?: boolean;
    /**
     * A preprocessor run instead of the built-in cpp on the files with preprocessor directives (FORD's
     * `preprocessor`): an argument list, or a string split at blanks. `command <file>` runs from the root, with the
     * file relative to it, and its output, read from standard output, must carry line markers
     * (`cpp -traditional-cpp -E`); `macros` are not applied to it again. A non-zero exit skips the file with a
     * `cpp-failed` warning (the first line of standard error); a command that cannot be started gives one
     * `preprocessor-missing` error. Only `extract()` and `generate()` run it, at most as many at a time as Node may use
     * CPUs. An empty command runs none. Its `-D _OPENMP` or `-fopenmp` (`-qopenmp`, `-fiopenmp`, `-mp`) makes OpenMP's
     * `!$` lines code in every file of the run.
     */
    command?: string[] | string;
  };
  /**
   * fypp, run on the files with these extensions (default `['fypp']`), on `.fypp` files and on any other file written
   * in fypp's syntax, which are then never given to `cpp.command`: `command <file>` runs from the root, with the file
   * relative to it and `--line-numbering` added unless the command has it (or `-n`), so that entities point at the fypp
   * source's lines. Folders are then searched for the files with these extensions too. A non-zero exit skips the file
   * with a `fypp-failed` warning (the first line of standard error); a command that cannot be started gives one
   * `preprocessor-missing` error. Without it, fypp sources are skipped with a `fypp` warning. Only `extract()` and
   * `generate()` run it, at most as many at a time as Node may use CPUs. An empty command runs none.
   */
  fypp?: { command: string[] | string; extensions?: string[] };
  /** Read every file in one source form. */
  form?: 'free' | 'fixed';
  /** Extensions read as fixed form (FORD's `fixed_extensions`). */
  fixedExtensions?: string[];
  /** Extensions read as free form. */
  freeExtensions?: string[];
  /** Fixed-form line length: 72 (default), 132, or 0 for no limit. */
  fixedLength?: number;
  /** Doc-comment marks, each the character after a comment's `!`; an empty string switches one off. */
  marks?: Partial<Marks>;
  /**
   * Records why each doc comment went where it did: the rule and the mark on each block (and its file, where it is not
   * its entity's), and the blocks that document nothing, with their reason, in the model's `unattached` (for `dump
   * --explain` and `doctor`). Without it, the model is unchanged.
   */
  explain?: boolean;
}

/**
 * The doc-comment marks: each is the one character that follows a comment's `!`, as FORD's settings of the same names
 * are, so `docmark: '!'` reads `!!` comments. A fixed-form comment line (`C`, `c` or `*` in column 1) is a doc comment
 * only as Doxygen's `C>` or `C<`, whatever the marks.
 */
export interface Marks {
  /** `'!'` by default, for `!!`: documents the item before it. */
  docmark: string;
  /** `'>'` by default, for `!>`: documents the item after it. */
  predocmark: string;
  /** `'*'` by default, for `!*`: like docmark, and absorbs the plain comment lines that follow. */
  docmarkAlt: string;
  /** `'|'` by default, for `!|`: like predocmark, and absorbs the plain comment lines that follow. */
  predocmarkAlt: string;
  /** `'<'` by default, for Doxygen's `!<`: documents the item before it. */
  postmark: string;
}

export declare const DEFAULT_MARKS: Marks;

/**
 * Reads every source and returns the model. The preprocessor commands of `fypp` and `cpp.command` run first, on the
 * files that need them, and those files are read from their output.
 */
export declare function extract(options?: ExtractOptions): Promise<FortranIR>;

/**
 * Reads the given files and returns the model. `read` replaces reading from disk (for sources held in memory). It runs
 * no preprocessor command: without one, fypp sources are skipped with a `fypp` warning.
 */
export declare function extractFiles(files: string[], options?: ExtractOptions, read?: (file: string) => string): FortranIR;

/** Parses one in-memory source; `path` names it (default `input.f90`) and decides its form. It runs no command. */
export declare function parseSource(text: string, options?: ExtractOptions & { path?: string }): FortranIR;

/**
 * Lists the Fortran sources under the given files and folders. With `fypp` (fypp runs on the sources), the files with
 * its extensions (default `['fypp']`) are found too.
 */
export declare function discover(paths: string[], options?: { root?: string; extensions?: string[]; exclude?: string[]; fypp?: { extensions?: string[] } }): string[];

/** Reads a source as UTF-8, or Latin-1 when it is not valid UTF-8. */
export declare function readText(file: string): string;

/** Decides the source form from the text. */
export declare function detectForm(text: string, fallback?: 'free' | 'fixed'): 'free' | 'fixed';

/** The form an extension implies, or null when the text must decide (`.F`, `.fpp`). */
export declare function formFromPath(path: string, options?: { fixedExtensions?: string[]; freeExtensions?: string[] }): 'free' | 'fixed' | null;

/** The form of one file: the configured form, the extension's, or the text's. */
export declare function resolveForm(path: string, text: string, options?: { form?: 'free' | 'fixed'; fixedExtensions?: string[]; freeExtensions?: string[] }): 'free' | 'fixed';

/** Evaluates an integer constant expression of the C preprocessor. */
export declare function evaluate(expression: string): number;

/** Names the construct of a compiler directive. */
export declare function parseDirective(sentinel: string, text: string): { family: string; construct: string; end: boolean; clauses: string };
