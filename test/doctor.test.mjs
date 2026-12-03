// doctor (SPEC §2.12): the coverage of what the pages show, by kind and by file, against a hand count of a fixture; the
// undocumented entities and arguments; the doc comments not used, by reason; the skipped files, missing includes,
// unresolved links and unreachable external projects; the JSON shape; --strict and the exit codes.
import fs from 'node:fs';
import path from 'node:path';
import { extractFiles } from '../src/index.js';
import { doctorReport, doctorText } from '../src/check/doctor.js';
import { UNATTACHED_REASONS } from '../src/parse/parser.js';
import { main } from '../src/cli/index.js';

// What the pages show, by default (public and protected), and what is documented (✓) or not (✗):
// module geometry ✓; type point ✓, its components x ✓ and y ✗, its bindings norm ✓ and shift ✗; type polygon ✗ and its
// component vertex ✗; the operator(+) interface ✓; the variables origin ✓ and shapes_count ✗; the procedures area ✓,
// perimeter ✗, scale ✓ and unit_square ✗. Not shown: hidden_count, point_norm, point_shift and add_points, which are
// private. The arguments: area's p ✓ (by \param), perimeter's p ✓ and closed ✗, scale's p ✗ and factor ✗. Not used:
// the doc on the local tmp (line 47) and the one trailing an assignment (line 50).
const GEOMETRY = [
  '!> The geometry module.', //                                         1
  'module geometry', //                                                 2
  '  implicit none',
  '  private',
  '  public :: point, area, perimeter, scale, origin, shapes_count, polygon, unit_square',
  '  public :: operator(+)',
  '',
  '  !> A point in the plane.', //                                       8
  '  type :: point',
  '    real :: x !! abscissa', //                                       10
  '    real :: y',
  '  contains',
  '    procedure :: norm => point_norm !! its distance to the origin', // 13
  '    procedure :: shift => point_shift',
  '  end type point',
  '',
  '  type :: polygon', //                                                17
  '    type(point), allocatable :: vertex(:)',
  '  end type polygon',
  '',
  '  !> Adds two points.', //                                           21
  '  interface operator(+)',
  '    module procedure add_points',
  '  end interface',
  '',
  '  real, parameter :: origin(2) = 0.0 !! the origin', //              26
  '  integer :: shapes_count', //                                        27
  '  integer, private :: hidden_count !! private: not shown', //        28
  '',
  'contains',
  '',
  '  !> The area of a polygon.', //                                     32
  '  !> \\param[in] p the polygon',
  '  function area(p) result(a)',
  '    type(polygon), intent(in) :: p',
  '    real :: a',
  '  end function area',
  '',
  '  function perimeter(p, closed)', //                                 39
  '    type(polygon), intent(in) :: p !! the polygon',
  '    logical, intent(in) :: closed',
  '    real :: perimeter',
  '  end function perimeter',
  '',
  '  subroutine scale(p, factor)', //                                   45
  '    !! Scales a polygon.',
  '    real :: tmp !! a local: not used', //                            47
  '    type(polygon), intent(inout) :: p',
  '    real, intent(in) :: factor',
  '    p%vertex%x = factor * p%vertex%x !! executable: not used', //    50
  '  end subroutine scale',
  '',
  '  function point_norm(self) result(r)', //                           53
  '    class(point), intent(in) :: self',
  '    real :: r',
  '  end function point_norm',
  '',
  '  subroutine point_shift(self, dx)', //                              58
  '    class(point), intent(inout) :: self',
  '    real, intent(in) :: dx',
  '  end subroutine point_shift',
  '',
  '  function add_points(a, b) result(c)', //                           63
  '    type(point), intent(in) :: a, b',
  '    type(point) :: c',
  '  end function add_points',
  '',
  '  function unit_square() result(p)', //                              68
  '    type(polygon) :: p',
  '  end function unit_square',
  'end module geometry',
  '',
].join('\n');
// an external procedure with no doc, and an INCLUDE that is not there
const LEGACY = '      SUBROUTINE LEGACY(N)\n      INTEGER N\n      INCLUDE \'missing.inc\'\n      END\n';
// a fypp source, skipped without a fypp command
const GEN = '#:set KINDS = ["sp", "dp"]\nmodule gen\nend module gen\n';
// docs through an abstract interface block and through a separate module procedure's interface body
const SHAPES = [
  'module shapes',
  '  implicit none',
  '  !> Callbacks of the solver.',
  '  abstract interface',
  '    subroutine callback(t)',
  '      real, intent(in) :: t',
  '    end subroutine callback',
  '  end interface',
  '  interface',
  '    !> Advances the state.',
  '    module subroutine advance(dt)',
  '      real, intent(in) :: dt !! the time step',
  '    end subroutine advance',
  '  end interface',
  'end module shapes',
  '',
  'submodule (shapes) shapes_impl',
  'contains',
  '  module procedure advance',
  '  end procedure advance',
  'end submodule shapes_impl',
  '',
].join('\n');

export default async function ({ ok, eq, out }) {
  let trees = 0;
  const tree = (files) => {
    const dir = path.join(out, 'doctor', `t${++trees}`);
    fs.mkdirSync(path.join(dir, '.git'), { recursive: true });
    for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), text);
    return dir;
  };
  const run = async (cwd, ...argv) => {
    let stdout = '';
    let stderr = '';
    const io = { cwd, stdout: { write: (s) => { stdout += s; } }, stderr: { write: (s) => { stderr += s; } } };
    return { code: await main(argv, io), stdout, stderr };
  };
  // the diagnostics a test can count on: info notes are the pages' business
  const notInfo = (list) => list.filter((d) => d.severity !== 'info');

  // ---- the figures against the hand count
  const base = tree({ 'geometry.f90': GEOMETRY, 'legacy.f': LEGACY, 'gen.F90': GEN });
  const json = await run(base, 'doctor', '--json');
  eq([json.code, json.stderr], [0, ''], 'doctor --json: exit 0 (warnings fail only with --strict)');
  let r = null;
  try {
    r = JSON.parse(json.stdout);
  } catch {
    // checked below
  }
  ok(r !== null, `doctor --json prints JSON: ${json.stdout.slice(0, 200)}`);
  r ??= {};
  eq(Object.keys(r), ['sources', 'coverage', 'undocumented', 'undocumentedArguments', 'unattached', 'unresolvedLinks',
    'duplicateNames', 'skippedFiles', 'missingIncludes', 'unreachableExternals', 'otherDiagnostics'], 'the JSON shape: its keys');
  eq(Object.keys(r.coverage ?? {}), ['entities', 'arguments', 'kinds', 'files'], 'the JSON shape: the coverage');
  eq(r.sources, 3, 'three source files read');
  eq([r.coverage?.entities, r.coverage?.arguments], [{ documented: 8, total: 16 }, { documented: 2, total: 6 }],
    'the hand count: 8 of 16 entities and 2 of 6 arguments documented');
  eq(r.coverage?.kinds, [
    { kind: 'module', documented: 1, total: 1 },
    { kind: 'procedure', documented: 2, total: 5 },
    { kind: 'interface', documented: 1, total: 1 },
    { kind: 'type', documented: 1, total: 2 },
    { kind: 'component', documented: 1, total: 3 },
    { kind: 'binding', documented: 1, total: 2 },
    { kind: 'variable', documented: 1, total: 2 },
  ], 'by kind, in the order of the kinds');
  eq(r.coverage?.files, [{ file: 'legacy.f', documented: 0, total: 1 }, { file: 'geometry.f90', documented: 8, total: 15 }],
    'by file, the least documented first; a skipped file has no entity');
  eq(r.undocumented?.map((e) => `${e.file}:${e.line} ${e.kind} ${e.ref}`), [
    'geometry.f90:11 component geometry::point%y',
    'geometry.f90:14 binding geometry::point%shift',
    'geometry.f90:17 type geometry::polygon',
    'geometry.f90:18 component geometry::polygon%vertex',
    'geometry.f90:27 variable geometry::shapes_count',
    'geometry.f90:39 procedure geometry::perimeter',
    'geometry.f90:68 procedure geometry::unit_square',
    'legacy.f:1 procedure LEGACY',
  ], 'the undocumented entities the pages show, in the order of the model, with file and line');
  eq(Object.keys(r.undocumented?.[0] ?? {}), ['id', 'kind', 'name', 'ref', 'file', 'line'], 'an undocumented entity: its fields');
  eq(r.undocumentedArguments?.map((a) => `${a.ref} ${a.name}`),
    ['geometry::perimeter closed', 'geometry::scale p', 'geometry::scale factor', 'LEGACY N'],
    'the arguments without docs: \\param and an own doc count');
  eq(Object.keys(r.undocumentedArguments?.[0] ?? {}), ['name', 'procedure', 'ref', 'file', 'line'], 'an argument: its fields');
  eq([r.unattached?.blocks, r.unattached?.lines, r.unattached?.reasons, r.unattached?.list?.map((u) => `${u.line} ${u.reason}`)],
    [2, 2, [{ reason: 'executable', blocks: 1, lines: 1, marks: ['!!'] }, { reason: 'local', blocks: 1, lines: 1, marks: ['!!'] }],
      ['47 local', '50 executable']], 'the doc comments not used, by reason, and each with its line');
  eq(r.skippedFiles, [{ file: 'gen.F90', reason: 'fypp', message: 'fypp source skipped: run fypp first, and give '
    + 'fumadocs-fortran the Fortran it writes' }], 'the skipped files, with why');
  eq(r.missingIncludes?.map((d) => `${d.file}:${d.line} ${d.message}`), ['legacy.f:3 include file not found: missing.inc'],
    'the missing includes');
  eq([r.unresolvedLinks, r.unreachableExternals, notInfo(r.otherDiagnostics ?? [])], [[], [], []],
    'no link unresolved, no external project, no other warning');

  // ---- the text: the same figures, each list's rows
  const text = await run(base, 'doctor');
  eq([text.code, text.stderr], [0, ''], 'doctor: exit 0');
  const lines = text.stdout.split('\n');
  eq(lines[0], 'Doc coverage of what the pages show, from 3 source files: 8 of 16 entities (50%) and 2 of 6 arguments '
    + '(33%) documented', 'the text: the coverage first');
  const after = (title, n) => lines.slice(lines.indexOf(title) + 1, lines.indexOf(title) + 1 + n);
  eq(after('By kind:', 2), ['  module     1 of 1  100%', '  procedure  2 of 5   40%'], 'the text: by kind, aligned');
  eq(after('By file, the least documented first:', 2), ['  legacy.f      0 of 1     0%', '  geometry.f90  8 of 15   53%'],
    'the text: by file');
  eq(after('Undocumented entities: 8', 1), ['  geometry.f90:11  component  geometry::point%y'], 'the text: an entity, aligned');
  eq(after('Arguments without docs: 4', 4).at(-1), '  legacy.f:1       LEGACY               N', 'the text: an argument');
  eq(after('Doc comments not used: 2 (2 lines)', 4), [
    `  executable  1 (1 line; !!)  ${UNATTACHED_REASONS.executable}`,
    `  local       1 (1 line; !!)  ${UNATTACHED_REASONS.local}`,
    '  geometry.f90:47  !!  local',
    '  geometry.f90:50  !!  executable',
  ], 'the text: the doc comments not used, by reason, then each');
  ok(lines.includes('Skipped files: 1') && lines.includes('  gen.F90: fypp (fypp source skipped: run fypp first, and give '
    + 'fumadocs-fortran the Fortran it writes)') && lines.includes('Missing includes: 1')
    && lines.includes('  legacy.f:3: include file not found: missing.inc') && lines.includes('Unresolved links: none')
    && lines.includes('Unreachable external projects: none'), `the text: the other sections: ${text.stdout}`);

  // ---- --strict: a warning fails the run; a clean tree does not
  const strict = await run(base, 'doctor', '--strict');
  eq([strict.code, strict.stdout === text.stdout], [1, true], 'doctor --strict: the warnings (fypp, include-missing) fail it, '
    + 'exit 1, the report printed');
  const clean = tree({ 'geometry.f90': GEOMETRY });
  const cleanRun = await run(clean, 'doctor', '--strict');
  ok(cleanRun.code === 0 && cleanRun.stdout.startsWith('Doc coverage of what the pages show, from 1 source file: 8 of 15 '
    + 'entities (53%) and 2 of 5 arguments (40%) documented\n'), `doctor --strict with no warning: exit 0: ${cleanRun.stdout}`);
  const paths = await run(base, 'doctor', 'geometry.f90', '--json');
  eq(JSON.parse(paths.stdout).coverage.entities, { documented: 8, total: 15 }, 'doctor PATHS: only those read');

  // ---- output.display: the private entities are shown too
  const priv = tree({
    'geometry.f90': GEOMETRY,
    'fumadocs-fortran.config.mjs': 'export default { output: { display: [\'public\', \'protected\', \'private\'] } };\n',
  });
  const all = JSON.parse((await run(priv, 'doctor', '--json')).stdout);
  eq([all.coverage.entities, all.coverage.arguments], [{ documented: 9, total: 19 }, { documented: 2, total: 10 }],
    'output.display with private: hidden_count, point_norm, point_shift and add_points, and their 5 arguments');

  // ---- a usage or setup error: exit 2
  eq((await run(base, 'doctor', '--config', 'missing.mjs')).code, 2, 'a config file named that is missing: exit 2');
  eq((await run(base, 'doctor', '--title', 'X')).code, 2, 'an option doctor does not take: exit 2');
  const help = (await run(base, 'doctor', '--help')).stdout;
  ok(help.startsWith('Usage: fumadocs-fortran doctor [paths…] [options]\n') && /\n {2}--json +print the report as JSON/.test(help)
    && /\n {2}--strict /.test(help) && /\n {2}-D NAME\[=VALUE\] /.test(help), 'doctor --help: --json, the reading and config options');

  // ---- docs through an interface: a separate module procedure, the procedures of an abstract interface block
  {
    const dir = tree({ 'shapes.f90': SHAPES });
    const ir = extractFiles([path.join(dir, 'shapes.f90')], { root: dir, explain: true });
    const rep = doctorReport(ir);
    eq(rep.undocumented.map((e) => e.ref), ['shapes', 'shapes_impl'],
      'callback by its abstract interface block\'s doc, advance by its interface body\'s: documented');
    eq([rep.coverage.entities, rep.coverage.arguments, rep.undocumentedArguments.map((a) => `${a.ref} ${a.name}`)],
      [{ documented: 3, total: 5 }, { documented: 2, total: 3 }, ['shapes::callback t']],
      'a separate module procedure takes its interface body\'s arguments and their docs');
  }

  // ---- unresolved links, end to end: doctor builds the pages, whose links report a [[link]] that names nothing
  // (link-unresolved), and lists it in its section, with the doc's file and line
  {
    const dir = tree({ 'linked.f90': 'module linked\n  !! See [[nowhere]], and [[linked]] itself.\nend module linked\n' });
    const text = await run(dir, 'doctor');
    const json = await run(dir, 'doctor', '--json');
    const strict = await run(dir, 'doctor', '--strict');
    const links = JSON.parse(json.stdout).unresolvedLinks;
    const MESSAGE = '[[nowhere]] links to nothing: no nowhere in the project';
    eq(links.map((d) => [d.code, d.severity, d.file, d.message]), [['link-unresolved', 'warning', 'linked.f90', MESSAGE]],
      'doctor --json: the one link that names nothing, from the pages, in unresolvedLinks');
    const lines = text.stdout.split('\n');
    ok(text.code === 0 && lines.includes('Unresolved links: 1') && lines.includes(`  linked.f90:${links[0]?.line}: ${MESSAGE}`)
      && links[0]?.line >= 1, `doctor: its section, a line for the link at the doc's file and line: ${text.stdout}`);
    eq([strict.code, strict.stdout === text.stdout], [1, true], 'doctor --strict: the unresolved link fails it, exit 1');
  }

  // ---- the sections of the diagnostics other tasks give (links, external projects), by code
  {
    const ir = extractFiles([path.join(base, 'geometry.f90')], { root: base, explain: true });
    const link = { code: 'link-unresolved', severity: 'warning', file: 'geometry.f90', line: 8, message: '[[nowhere]] does not resolve' };
    const ext = { code: 'external-unreachable', severity: 'warning', file: 'fumadocs-fortran.config.mjs', line: 0,
      message: 'cannot fetch https://example.org/modules.json, and no cache' };
    const other = { code: 'unclosed', severity: 'warning', file: 'geometry.f90', line: 2, message: 'module geometry has no end statement' };
    const rep = doctorReport(ir, [...ir.diagnostics, link, ext, other]);
    eq([rep.unresolvedLinks, rep.unreachableExternals, rep.otherDiagnostics], [[link], [ext], [other]],
      'link-unresolved and external-unreachable have their sections; the rest are other diagnostics');
    const t = doctorText(rep, { files: 1, rows: 1 }).split('\n');
    ok(t.includes('Unresolved links: 1') && t.includes('  geometry.f90:8: [[nowhere]] does not resolve')
      && t.includes('Unreachable external projects: 1')
      && t.includes('  fumadocs-fortran.config.mjs: cannot fetch https://example.org/modules.json, and no cache')
      && t.includes('  geometry.f90:2: warning: module geometry has no end statement [unclosed]'),
    `the text of those sections: ${t.join('\n')}`);
    ok(t.includes('  … and 6 more (--json lists them all)') && t.includes('By file, the least documented first:'),
      'each list shows its first rows, and says how many more');
    const without = doctorReport(extractFiles([path.join(base, 'geometry.f90')], { root: base }));
    eq([without.unattached.blocks, without.coverage.entities.total], [0, 15], 'a model read without explain: nothing unattached');
  }
}
