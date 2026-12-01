// fumadocs-fortran: the intermediate model (IR) that extract() returns, dump prints and the pages are built from,
// frozen at version 1.0. schema/ir-1.json (JSON Schema 2020-12, `fumadocs-fortran/schema/ir-1.json`) describes it
// field for field. Its types are re-exported by types/index.d.ts.

/**
 * The model's version, `'1.0'`. A 1.x minor version only adds optional fields, so a reader takes any 1.x and ignores
 * the fields it does not know; it refuses another major version.
 */
export declare const IR_VERSION: string;

/**
 * Reads a model, as `dump` writes it or another producer of IR 1.x does: its JSON text, or the object that text parses
 * to. It checks the version and the model's lists, and returns the model as it is: the fields it does not know stay,
 * and nothing reads them. Throws an error whose `code` is `ir-version` for another major version (`IR version 2.0 is
 * not supported (this reader takes 1.x)`), or `ir-invalid` for text that is not JSON, or JSON that is no model (no
 * `irVersion`, or `files`, `entities` or `diagnostics` missing or not a list, an object and a list).
 */
export declare function readIR(json: string | object): FortranIR;

export interface FortranIR {
  /** The model's version: `'1.0'`, IR_VERSION. */
  irVersion: string;
  /** What wrote the model: `fumadocs-fortran` and its version. */
  generator: { name: string; version: string };
  /**
   * The cpp settings the model was read with, which decide the branches it holds: the macros defined, and whether every
   * branch was kept. fumadocs-fortran writes it always, empty when neither is set.
   */
  options?: { macros?: Record<string, string | number | boolean>; keepAllBranches?: boolean };
  /** The files read, in the order they were read. */
  files: SourceFile[];
  /** Every entity under its ID, in source order. */
  entities: Record<string, Entity>;
  /** What the reading found: unclosed units, includes not found, files skipped, … */
  diagnostics: Diagnostic[];
  /**
   * Only with the `explain` option: the doc comments attached to nothing, in the order of the files and lines, each with
   * its reason. Empty when every doc comment was attached.
   */
  unattached?: UnattachedBlock[];
}

export interface SourceFile {
  /** Relative to the project root, with `/` between folders. */
  path: string;
  /**
   * The preprocessor command run on the file: `'fypp'` (`fypp.command`) or `'command'` (`cpp.command`). Its output is
   * read in place of the file, its line markers mapping the output back to the file's own lines, unless `skipped`
   * says the command failed or could not be started.
   */
  preprocessor?: 'fypp' | 'command';
  form?: 'free' | 'fixed';
  /** The file's number of lines (of the file itself, where a preprocessor command ran on it). */
  lines?: number;
  /** The file has preprocessor directives (where fypp ran on it: cpp directives in fypp's output). */
  cpp?: boolean;
  /**
   * The files it includes: those `#include` and `include` lines read, and, where a preprocessor command ran on it, the
   * files its output's line markers name (not system headers).
   */
  includes?: string[];
  /** Lines in `#if` branches that are switched off. */
  inactiveLines?: number;
  /**
   * Why the file was not parsed: `fypp` (a fypp source, with no fypp command), `fypp-failed` or `cpp-failed` (the
   * command exited with a status other than 0), `preprocessor-missing` (the command could not be started).
   */
  skipped?: string;
  /** The directives outside every program unit. */
  directives?: Directive[];
}

export interface Diagnostic {
  code: string;
  severity: 'error' | 'warning' | 'info';
  /** The file, relative to the project root. */
  file: string;
  /** Its line; 0 for the whole file. */
  line: number;
  message: string;
}

export type EntityKind =
  | 'module' | 'submodule' | 'program' | 'blockdata' | 'procedure' | 'interface' | 'type' | 'component' | 'binding'
  | 'variable' | 'enum';

export interface FortranType {
  /** integer, real, complex, logical, character, double precision, double complex, byte, type, class, procedure, typeof, classof */
  base: string;
  /** The kind as written (`dp`, `c_int`, `8`), or the derived type, or the procedure's interface. */
  kind: string | null;
  /** The character length (`*`, `:`, `10`), the one written after the name when there is one. */
  len: string | null;
  /** The type parameters of a parameterised derived type: `k=dp,kl=*` in `class(banded_matrix(k=dp,kl=*))`. */
  params?: string;
  /**
   * The type specification as written, without blanks: `real(dp)`, `character(len=*)`. A length written after the
   * name is the type's, written as Fortran would declare the entity alone: after the type for `character` and
   * `character*…` (`character*(*)` for `character :: a*(*)`, `character*(n)`, `character*10`, and `character*16` for
   * `character*8 :: e*16`), and in the selector, with its kind, for a type that has one (`character(len=20)` for
   * `character(len=10) :: d*20`, `character(len=n,kind=ucs4)` for `character(kind=ucs4) :: d*(n)`).
   */
  text: string;
  /** Typed by the implicit rules, not declared. */
  implicit?: boolean;
}

export interface DocBlock {
  /** Which way the block points: it documents the item after it (`!>`) or before it (`!!`, `!<`). */
  dir: 'before' | 'after';
  line: number;
  /** The last line, when the block spans more than one (lines cpp removed may lie inside it). */
  end?: number;
  /** The comment lines after their mark, unprocessed. */
  lines: string[];
  /** A comment trailing the statement on its own line. */
  inline?: boolean;
  /**
   * Only with the `explain` option: the rule that attached the block. `before`: a before-block documents the next
   * statement. `after-unit`: an after-block on a header (of a unit, a procedure, a type, an interface block or an enum)
   * documents what the header opens. `after-decl`: on a declaration, every name it declares. `after-line`: on one line
   * of a continued statement, only the names on that line. `enclosing`: a block on a statement that declares nothing
   * joins the enclosing entity.
   */
  rule?: 'before' | 'after-unit' | 'after-decl' | 'after-line' | 'enclosing';
  /** Only with the `explain` option: the mark of the block's first line as written: `!>`, `!!`, `!<`, `C>`, `*>`, … */
  mark?: string;
  /** Only with the `explain` option, and only where it is not its entity's file: the file the block is in (an include). */
  file?: string;
}

/** A doc comment attached to nothing (the model's `unattached`, with the `explain` option), with its reason. */
export interface UnattachedBlock {
  file: string;
  /** The way its mark points, where the marks in force give it one. */
  dir?: 'before' | 'after';
  line: number;
  /** The last line, when it spans more than one. */
  end?: number;
  /** The comment lines after their mark, unprocessed. */
  lines: string[];
  /** A comment trailing a statement on its line. */
  inline?: boolean;
  /** The mark of its first line as written: `!>`, `!!`, `!<`, `C>`, … */
  mark: string;
  /**
   * Why it documents nothing. `directive`: a commented-out directive (`!!$omp …`). `commented-code`: commented-out code
   * (`!!$ …`). `banner`: a line of rule characters (`!!=====`). `executable`: in or next to executable code. `mark-off`:
   * written with a default mark that the marks in force switch off, so a plain comment. `local`: on a local variable,
   * which the model does not record. `no-item`: nothing to document (an after-block with no statement before it, a
   * before-block with none after it in its scope). `trailing-before`: a before-mark trailing a statement.
   */
  reason: 'directive' | 'commented-code' | 'banner' | 'executable' | 'mark-off' | 'local' | 'no-item' | 'trailing-before';
}

export interface Doc {
  blocks: DocBlock[];
}

/** A dummy argument, or a function's result. */
export interface Variable {
  name: string;
  /** Its type; null when no declaration gives one and `implicit none` is in force. */
  type?: FortranType | null;
  intent?: 'in' | 'out' | 'inout';
  optional?: boolean;
  value?: boolean;
  /** The array spec as written, a bound each: `[':', ':']`, `['n']`, `['*']`. */
  dims?: string[];
  /** The coarray spec as written, a cobound each: `['*']`. */
  codims?: string[];
  /** The initial value as written, without its `=` or `=>`. */
  init?: string;
  /** The initial value is a pointer's (`=> null()`). */
  pointerInit?: boolean;
  /** Other attributes as written: pointer, allocatable, target, contiguous, … */
  attrs?: string[];
  /** The cpp conditions it sits under, when they differ from its procedure's. */
  cond?: string[];
  doc?: Doc;
  /** On a function's result: its type is written in the function's header (`pure real(dp) function f(x)`). */
  typeInHeader?: boolean;
}

/** A type parameter of a parameterised derived type: `k` in `type :: matrix(k)`, with its declaration. */
export interface TypeParam {
  name: string;
  /** `kind` or `len`; absent when the type's statements do not declare it. */
  attr?: 'kind' | 'len';
  type?: FortranType;
  /** Its default value as written. */
  init?: string;
  doc?: Doc;
}

export interface Use {
  /** The module, as spelled. */
  module: string;
  line: number;
  nature?: 'intrinsic' | 'non_intrinsic';
  /** The names of `use m, only: …`, each with its local name when renamed (`local => name`). */
  only?: Array<{ name: string; local?: string }>;
  /** The renames of `use m, local => name` (without `only`). */
  renames?: Array<{ name: string; local?: string }>;
  cond?: string[];
}

export interface Call {
  /** The procedure, as written; through components, its path: `self%solver%run`. */
  name: string;
  line: number;
  cond?: string[];
  /**
   * The call goes through a procedure pointer the caller declares: in a BLOCK construct, in its own specification part
   * or in its host's (`procedure(i), pointer :: dgemm`, or POINTER with EXTERNAL, `procedure(i)` or an interface
   * body). It calls the project's target, not the routine of that name, so it gets no library card and the call graph
   * draws nothing for it.
   */
  local?: true;
}

export interface Directive {
  /** omp, acc, cuf, cond (an OpenMP `!$` line), or vendor */
  family: string;
  /** `parallel do`, `declare target`, `routine`, …; a vendor directive's sentinel; empty for a `!$` line. */
  construct: string;
  line: number;
  /** The last line of a continued directive. */
  lineEnd?: number;
  /** An end directive: `!$omp end parallel do`. */
  end?: boolean;
  /** The clauses as written; for a `!$` line or a vendor directive, the text after the sentinel. */
  clauses?: string;
  /** A vendor directive's sentinel: `dir`, `dec`, `gcc`, … */
  sentinel?: string;
  cond?: string[];
}

export interface Entity {
  /** Its ID, the key it has in `entities`: `module:json_value_module/type:json_core/binding:add_by_path`. */
  id: string;
  kind: EntityKind;
  /** As spelled in the source; empty for unnamed interfaces, enums and main programs. */
  name: string;
  /** The ID of the entity it is defined in; absent for a program unit and an external procedure. */
  parent?: string;
  /** The IDs of the entities defined in it, in source order. */
  children?: string[];
  /** The file it starts in, relative to the project root. */
  file: string;
  line: number;
  /** Its last line, where it spans more than one. */
  lineEnd?: number;
  /** The cpp conditions it sits under, such as `defined(USE_MPI)`. */
  cond?: string[];
  /**
   * What a module defines has one (the bodies of its interface blocks too), and so have a type's components and
   * bindings.
   */
  access?: 'public' | 'private';
  doc?: Doc;

  // programs
  /** A main program without a PROGRAM statement. */
  implicit?: boolean;

  // procedures (and programs: uses, calls, refs, hpc, commons and namelists)
  proc?: 'subroutine' | 'function' | 'procedure';
  /** external, module, internal, interface (an interface body), or separate (a separate module procedure) */
  scope?: 'external' | 'module' | 'internal' | 'interface' | 'separate';
  /** The prefixes as written: pure, elemental, recursive, …; module only on an interface body. */
  prefix?: string[];
  /** The text inside `bind(…)`: `c, name="f_"` for a procedure, `c` for a type or an enum. */
  bind?: string;
  /** Absent for a separate module procedure that takes its arguments from its interface. */
  args?: Variable[];
  result?: Variable;
  /** A separate module procedure (`module procedure f`), or its interface body (`module function f`). */
  separate?: boolean;
  uses?: Use[];
  calls?: Call[];
  /**
   * Names referenced with parentheses that are not local arrays: candidate procedure references. A reference through
   * components, such as a type-bound function's `a%b%f(…)`, is kept as its path, `a%b%f`.
   */
  refs?: string[];
  /** The directives in it, and whether it uses coarrays (an image selector, a sync statement, `co_sum`, …). */
  hpc?: { directives?: Directive[]; coarray?: boolean };
  /** Its common blocks: each one's name (empty for the blank common), members and line. */
  commons?: Array<{ name: string; members: string[]; line: number }>;
  namelists?: Array<{ name: string; members: string[]; line: number }>;

  // interfaces
  ikind?: 'generic' | 'operator' | 'assignment' | 'dtio' | 'abstract' | 'explicit';
  /**
   * The specific procedures of a generic interface's `module procedure` and `procedure` statements (its interface
   * bodies are its children), or of a generic binding.
   */
  procedures?: string[];
  /** A generic interface declared by a `generic ::` statement outside a type, not by an interface block. */
  statement?: boolean;

  // types
  extends?: string;
  abstract?: boolean;
  /** Its type parameters, in the order of the type's statement. */
  params?: TypeParam[];
  finals?: string[];
  sequence?: boolean;

  // bindings
  binding?: 'procedure' | 'generic';
  /** The procedure it binds, after `=>`. */
  impl?: string;
  /** The interface of `procedure(iface)`. */
  iface?: string;
  deferred?: boolean;
  nopass?: boolean;
  /** `pass(name)`'s name, or true for `pass` alone. */
  pass?: string | true;
  nonOverridable?: boolean;

  // submodules
  /** The module it extends. */
  ancestor?: string;
  /** The submodule it extends, when it extends one. */
  parentSubmodule?: string;

  // variables and components
  /** Its type; null for a name that only a PARAMETER statement gives. */
  type?: FortranType | null;
  dims?: string[];
  codims?: string[];
  init?: string;
  /** The initial value is a pointer's (`=> null()`). */
  pointerInit?: boolean;
  /** A named constant. */
  parameter?: boolean;
  /** Other attributes as written: pointer, allocatable, target, contiguous, … */
  attrs?: string[];
  /**
   * `intent`, `optional` and `value` as written on a variable or a component; Fortran allows them only on dummy
   * arguments, so valid code gives none.
   */
  intent?: 'in' | 'out' | 'inout';
  optional?: boolean;
  value?: boolean;

  // enums
  /** An enumeration type (`enumeration type :: colour`, Fortran 2023), not a C-interoperable `enum`. */
  enumeration?: boolean;
  enumerators?: Array<{ name: string; init?: string; access?: 'public' | 'private'; doc?: Doc }>;
}
