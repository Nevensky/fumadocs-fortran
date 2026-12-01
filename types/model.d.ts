// fumadocs-fortran: the intermediate model (IR) that extract() returns and the pages are built from. Its types are
// re-exported by types/index.d.ts.

/** The intermediate model's version. Readers refuse a major version they do not know. */
export declare const IR_VERSION: string;

export interface FortranIR {
  irVersion: string;
  generator: { name: string; version: string };
  options?: { macros?: Record<string, string | number | boolean>; keepAllBranches?: boolean };
  files: SourceFile[];
  /** Every entity under its ID, in source order. */
  entities: Record<string, Entity>;
  diagnostics: Diagnostic[];
  /**
   * Only with the `explain` option: the doc comments attached to nothing, in the order of the files and lines, each with
   * its reason. Empty when every doc comment was attached.
   */
  unattached?: UnattachedBlock[];
}

export interface SourceFile {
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
  directives?: Directive[];
}

export interface Diagnostic {
  code: string;
  severity: 'error' | 'warning' | 'info';
  file: string;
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

export interface Variable {
  name: string;
  type?: FortranType | null;
  intent?: 'in' | 'out' | 'inout';
  optional?: boolean;
  value?: boolean;
  dims?: string[];
  codims?: string[];
  init?: string;
  pointerInit?: boolean;
  /** Other attributes as written: pointer, allocatable, target, contiguous, … */
  attrs?: string[];
  /** The cpp conditions it sits under, when they differ from its procedure's. */
  cond?: string[];
  doc?: Doc;
}

export interface Use {
  module: string;
  line: number;
  nature?: 'intrinsic' | 'non_intrinsic';
  only?: Array<{ name: string; local?: string }>;
  renames?: Array<{ name: string; local?: string }>;
  cond?: string[];
}

export interface Call {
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
  /** `parallel do`, `declare target`, `routine`, … */
  construct: string;
  line: number;
  lineEnd?: number;
  end?: boolean;
  clauses?: string;
  sentinel?: string;
  cond?: string[];
}

export interface Entity {
  id: string;
  kind: EntityKind;
  /** As spelled in the source; empty for unnamed interfaces, enums and main programs. */
  name: string;
  parent?: string;
  children?: string[];
  file: string;
  line: number;
  lineEnd?: number;
  /** The cpp conditions it sits under, such as `defined(USE_MPI)`. */
  cond?: string[];
  access?: 'public' | 'private';
  doc?: Doc;

  // procedures
  proc?: 'subroutine' | 'function' | 'procedure';
  /** external, module, internal, interface (an interface body), or separate (a separate module procedure) */
  scope?: 'external' | 'module' | 'internal' | 'interface' | 'separate';
  prefix?: string[];
  bind?: string;
  /** Absent for a separate module procedure that takes its arguments from its interface. */
  args?: Variable[];
  result?: Variable;
  separate?: boolean;
  uses?: Use[];
  calls?: Call[];
  /**
   * Names referenced with parentheses that are not local arrays: candidate procedure references. A reference through
   * components, such as a type-bound function's `a%b%f(…)`, is kept as its path, `a%b%f`.
   */
  refs?: string[];
  hpc?: { directives?: Directive[]; coarray?: boolean };
  commons?: Array<{ name: string; members: string[]; line: number }>;
  namelists?: Array<{ name: string; members: string[]; line: number }>;

  // interfaces
  ikind?: 'generic' | 'operator' | 'assignment' | 'dtio' | 'abstract' | 'explicit';
  procedures?: string[];

  // types
  extends?: string;
  abstract?: boolean;
  params?: Array<Variable & { attr?: 'kind' | 'len' }>;
  finals?: string[];
  sequence?: boolean;

  // bindings
  binding?: 'procedure' | 'generic';
  impl?: string;
  iface?: string;
  deferred?: boolean;
  nopass?: boolean;
  pass?: string | true;

  // submodules
  ancestor?: string;
  parentSubmodule?: string;

  // variables and components
  type?: FortranType | null;
  dims?: string[];
  codims?: string[];
  init?: string;
  parameter?: boolean;
  attrs?: string[];

  // enums
  enumerators?: Array<{ name: string; init?: string; access?: 'public' | 'private'; doc?: Doc }>;
}
