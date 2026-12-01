// extract's explain option and dump --explain FILE:LINE (SPEC §2.13): the rule and mark of each doc block, one case per
// rule and per reason a doc comment is attached to nothing, the attachment fixtures of the suite explained with the rule
// their tests expect, the model unchanged without explain, and the command's output and exit codes.
import fs from 'node:fs';
import path from 'node:path';
import { extractFiles, parseSource, buildPages } from '../src/index.js';
import { DOC_RULES, UNATTACHED_REASONS } from '../src/parse/parser.js';
import { main } from '../src/cli/index.js';

export default async function ({ ok, eq, here, out }) {
  const repo = path.dirname(here);
  const dir = path.join(out, 'explain');
  fs.mkdirSync(dir, { recursive: true });
  const explain = (text, opts = {}) => parseSource(text, { root: dir, path: 'x.f90', explain: true, ...opts });
  // every doc block of a model: [owner, block], the owner an entity's ID, with `#name` for an argument, a result, a
  // type parameter or an enumerator
  const blocks = (ir) => {
    const all = [];
    for (const e of Object.values(ir.entities)) {
      for (const b of e.doc?.blocks ?? []) all.push([e.id, b]);
      for (const x of [...(e.args ?? []), ...(e.params ?? []), ...(e.enumerators ?? []), ...(e.result ? [e.result] : [])]) {
        for (const b of x.doc?.blocks ?? []) all.push([`${e.id}#${x.name}`, b]);
      }
    }
    return all;
  };
  // [owner, rule, mark, first line] of each block
  const rules = (ir) => blocks(ir).map(([o, b]) => [o, b.rule, b.mark, b.lines[0].trim()]);
  // [reason, mark, line, end?] of each comment attached to nothing
  const reasons = (ir) => (ir.unattached ?? []).map((u) => [u.reason, u.mark, u.line, ...(u.end ? [u.end] : [])]);

  // ---- one case per rule
  {
    const ir = explain([
      'module m', //                                   1
      '  !! the module', //                           2  after-unit: after a header
      '  implicit none !! more on the module', //     3  enclosing: on a statement that declares nothing
      '  !> before the use', //                       4  enclosing: before a statement that declares nothing
      '  use iso_fortran_env', //                     5
      '  real :: a, b !! a and b', //                 6  after-decl: every name it declares
      '  real :: c, & !! c only', //                  7  after-line: the names on its line
      '          d    !! d only', //                  8
      '  !> the procedure', //                        9  before
      'contains',
      '  subroutine s(x) !! s, on its header', //    11  after-unit, trailing
      '    real :: x', //                             12
      '  end subroutine s',
      'end module m',
    ].join('\n'));
    eq(rules(ir), [
      ['module:m', 'after-unit', '!!', 'the module'],
      ['module:m', 'enclosing', '!!', 'more on the module'],
      ['module:m', 'enclosing', '!>', 'before the use'],
      ['module:m', 'enclosing', '!>', 'the procedure'],
      ['module:m/variable:a', 'after-decl', '!!', 'a and b'],
      ['module:m/variable:b', 'after-decl', '!!', 'a and b'],
      ['module:m/variable:c', 'after-line', '!!', 'c only'],
      ['module:m/variable:d', 'after-line', '!!', 'd only'],
      ['module:m/procedure:s', 'after-unit', '!!', 's, on its header'],
    ], 'each rule: after-unit, enclosing (after and before), after-decl, after-line');
    eq(reasons(ir), [], 'every doc comment attached');
    const ir2 = explain('module m\ncontains\n  !> the routine\n  !! continued\n\n  subroutine s()\n  end subroutine s\nend module m\n');
    eq(rules(ir2), [['module:m/procedure:s', 'before', '!>', 'the routine']],
      'before, across a blank line; the mark is the first line\'s (`!>` continued by `!!`)');
    eq(Object.keys(DOC_RULES), ['before', 'after-unit', 'after-decl', 'after-line', 'enclosing'], 'the five rules');
  }

  // ---- one case per reason a doc comment documents nothing
  {
    const ir = explain([
      '!! before anything', //                          1  no-item: an after-block with no statement before it
      'module m', //                                    2
      'contains',
      '  subroutine s(n)', //                           4
      '    integer, intent(in) :: n !> trailing', //    5  trailing-before
      '    real :: t !! a local', //                    6  local
      '    !> before a local', //                       7  local
      '    real :: u', //                               8
      '    !!=====================', //                 9  banner
      '    !!---------------------', //                10  banner: the line next to it, one entry
      '    !!$omp parallel do', //                     11  directive
      '    !!$ call omp_set_num_threads(4)', //        12  commented-code
      '    t = 1 !! on an assignment', //              13  executable
      '    !! after an assignment', //                 14  executable
      '    !> before an assignment', //                15  executable
      '    u = t',
      '    !> before the end', //                      17  no-item
      '  end subroutine s',
      '  !! after the end', //                         19  no-item
      'end module m',
      '!> after everything', //                        21  no-item
    ].join('\n'));
    eq(reasons(ir), [
      ['no-item', '!!', 1],
      ['trailing-before', '!>', 5],
      ['local', '!!', 6],
      ['local', '!>', 7],
      ['banner', '!!', 9, 10],
      ['directive', '!!', 11],
      ['commented-code', '!!', 12],
      ['executable', '!!', 13],
      ['executable', '!!', 14],
      ['executable', '!>', 15],
      ['no-item', '!>', 17],
      ['no-item', '!!', 19],
      ['no-item', '!>', 21],
    ], 'each reason: no-item, trailing-before, local, banner, directive, commented-code, executable');
    eq(rules(ir), [], 'nothing attached');
    const u = ir.unattached;
    eq([u[1].inline, u[1].dir, u[1].lines, u[4].lines.length, u[5].dir, u[8].inline], [true, 'before', [' trailing'], 2,
      'after', undefined], 'an entry: inline when it trails a statement, its direction, its lines; a run of two banner lines');
    // marks switched off: `!<` with no postmark is a plain comment
    const off = explain('module m\n  integer :: n !< the count\n  !< more\n  ! a plain comment\nend module m\n',
      { marks: { postmark: '' } });
    eq(reasons(off), [['mark-off', '!<', 2], ['mark-off', '!<', 3]], 'mark-off: a mark the marks in force switch off');
    eq([off.unattached[0].dir, off.unattached[0].inline], [undefined, true], 'a mark switched off has no direction');
    const plain = explain('module m\n  integer :: n !< the count\nend module m\n');
    eq([reasons(plain), rules(plain)], [[], [['module:m/variable:n', 'after-decl', '!<', 'the count']]],
      'with the default marks, the same `!<` documents n');
    // a banner or commented-out line under a mark switched off is a plain comment, as any other
    const offBanner = explain('module m\n  !<=======\n  !<$omp x\nend module m\n', { marks: { postmark: '' } });
    eq(reasons(offBanner), [], 'a banner under a mark switched off is no doc comment at all');
    // inside a BLOCK construct, a doc comment documents nothing
    const block = explain('program p\n  block\n    !> inside\n    use iso_fortran_env\n  end block\nend program p\n');
    eq(reasons(block), [['executable', '!>', 3]], 'executable: in a BLOCK construct');
    ok(Object.keys(UNATTACHED_REASONS).length === 8 && Object.values(UNATTACHED_REASONS).every((s) => s && !/\.$/.test(s)),
      'eight reasons, each said in words');
  }

  // ---- a block in another file than its entity's (an include) names its file
  {
    fs.writeFileSync(path.join(dir, 'decls.inc'), '!> the counter, from an include\n');
    fs.writeFileSync(path.join(dir, 'main.f90'), "module inc\n  include 'decls.inc'\n  integer :: counter\nend module inc\n");
    const ir = extractFiles([path.join(dir, 'main.f90')], { root: dir, explain: true });
    const [, b] = blocks(ir)[0];
    eq([b.rule, b.file, b.line], ['before', 'decls.inc', 1], 'a block read from an include names its file');
    const same = blocks(explain('module m\n  integer :: x !! here\nend module m\n'))[0][1];
    ok(!('file' in same), 'a block in its entity\'s file names none');
  }

  // ---- the attachment fixtures explain with the rule their tests expect
  {
    // test/run.mjs: 13 `!>` blocks and 24 `!!` docs, a doc on the result variable
    const ford = extractFiles([path.join(here, 'fixtures/modern/modern_ford.F90')],
      { root: here, cpp: { macros: { USE_MPI: 1, _OPENMP: 1 } }, explain: true });
    const all = blocks(ford).map(([, b]) => b);
    const before = all.filter((b) => b.dir === 'before');
    const after = all.filter((b) => b.dir === 'after');
    eq([before.length, before.every((b) => b.rule === 'before' && b.mark === '!>')], [13, true],
      'modern_ford.F90: the 13 `!>` blocks, by rule before');
    eq([after.length, after.every((b) => ['after-unit', 'after-decl'].includes(b.rule) && b.mark === '!!')], [24, true],
      'modern_ford.F90: the 24 `!!` docs, after a header or a declaration');
    const count = (r) => all.filter((b) => b.rule === r).length;
    eq([count('after-unit'), count('after-decl')], [6, 18], 'modern_ford.F90: 6 after headers, 18 after declarations');
    const norm2 = Object.values(ford.entities).find((e) => e.name === 'norm2_parallel');
    eq([norm2.result.doc.blocks[0].rule, norm2.result.doc.blocks[0].inline], ['after-decl', true],
      'modern_ford.F90: the doc on the result variable, after its declaration');
    eq(ford.unattached, [], 'modern_ford.F90: every doc comment attached');
    // test/run.mjs: 3 `!>` blocks and 6 `!<` docs in the Doxygen fixture
    const doxy = extractFiles([path.join(here, 'fixtures/modern/modern_doxygen.f90')], { root: here, explain: true });
    const d = blocks(doxy).map(([, b]) => b);
    const first = (name) => Object.values(doxy.entities).find((e) => e.name === name).doc.blocks[0];
    eq(['eigen_wrappers', 'eigh', 'gemm_wrap'].map((x) => `${first(x).rule} ${first(x).mark}`), Array(3).fill('before !>'),
      'modern_doxygen.f90: the `!>` blocks of eigen_wrappers, eigh and gemm_wrap, by rule before');
    eq([d.filter((b) => b.rule === 'after-decl' && b.mark === '!<').length, d.length], [6, 10],
      'modern_doxygen.f90: the 6 `!<` docs after declarations (and the @file block, before the module too)');
    // test/docs.test.mjs: a `!>` line after a `!!` block documents the next item
    const two = explain('module m\n  integer :: a\n  !! doc for a\n  !> doc for b\n  integer :: b\nend module\n');
    eq(rules(two), [['module:m/variable:a', 'after-decl', '!!', 'doc for a'], ['module:m/variable:b', 'before', '!>', 'doc for b']],
      'docs.test.mjs: `!!` after a, `!>` before b');
    // the doc-comment snippets of the docs site
    const snip = (name) => extractFiles([path.join(repo, 'docs/snippets/doc-comments', name)], { root: repo, explain: true });
    const blocksF90 = snip('blocks.f90');
    eq([rules(blocksF90), reasons(blocksF90)], [[
      ['module:blocks/procedure:total', 'before', '!|', 'Sums the entries of a vector,'],
      ['module:blocks/procedure:total#x', 'after-decl', '!!', 'the vector'],
    ], [['banner', '!!', 4], ['directive', '!!', 13]]],
    'blocks.f90: the alternate mark absorbs plain lines; the banner and the commented-out directive document nothing');
    eq(rules(snip('marks.f90')).map(([o, r, m]) => `${o.split('/').pop()} ${r} ${m}`), [
      'procedure:scale before !>', 'procedure:scale#n after-decl !<', 'procedure:scale#x after-decl !!',
      'procedure:scale#alpha after-decl !!',
    ], 'marks.f90: `!>` continued by `!!` before, `!<` and `!!` after declarations');
    eq(rules(snip('fixed-form.f')).map(([o, r, m]) => `${o.split('/').pop()} ${r} ${m}`), [
      'procedure:sscalx before *>', 'procedure:sscalx#N after-decl C<', 'procedure:sscalx#SA after-decl c<',
      'procedure:sscalx#SX after-decl *<',
    ], 'fixed-form.f: `*>` before, `C<`, `c<` and `*<` after declarations');
    eq(rules(snip('ford-includes.f90')).map(([o, r]) => `${o.split('/').pop()} ${r}`),
      ['procedure:advance after-unit', 'procedure:advance#t after-decl', 'procedure:advance#dt after-decl'],
      'ford-includes.f90: a FORD `!!` block after the header documents the procedure');
  }

  // ---- without explain, the model is as before: the same model as with it, less the explain-only fields
  {
    const strip = (ir) => {
      const { unattached, ...rest } = ir;
      return JSON.parse(JSON.stringify(rest, (k, v) => (v && typeof v === 'object' && !Array.isArray(v) && 'lines' in v && 'dir' in v
        ? Object.fromEntries(Object.entries(v).filter(([key]) => !['rule', 'mark', 'file'].includes(key))) : v)));
    };
    const sets = [
      [['fixtures/modern/modern_ford.F90'], { cpp: { macros: { USE_MPI: 1, _OPENMP: 1 } } }],
      [['fixtures/modern/modern_doxygen.f90'], {}],
      [['fixtures/nasty/nasty.F90'], {}],
      [['../examples/modern/src/modern_ford.F90', '../examples/modern/src/modern_doxygen.f90', '../examples/modern/src/tridiag.f'], {}],
      [fs.readdirSync(path.join(repo, 'docs/snippets/doc-comments')).map((f) => `../docs/snippets/doc-comments/${f}`), {}],
      [['../docs/snippets/doc-comments/blocks.f90', 'fixtures/nasty/nasty.F90'],
        { marks: { predocmarkAlt: '>', predocmark: '<', docmarkAlt: '', docmark: '!' } }],
    ];
    for (const [files, o] of sets) {
      const abs = files.map((f) => path.join(here, f));
      const plain = extractFiles(abs, { root: here, ...o });
      const text = JSON.stringify(plain);
      const withExplain = extractFiles(abs, { root: here, ...o, explain: true });
      const name = files.length > 1 ? `${files.length} files from ${path.dirname(files[0])}` : files[0];
      ok(!/"(rule|mark|unattached)":/.test(text) && JSON.stringify(extractFiles(abs, { root: here, ...o, explain: false })) === text,
        `${name}: without explain (or with explain: false), no rule, mark or unattached`);
      eq(JSON.stringify(strip(withExplain)), text, `${name}: explain adds only rule, mark, file and unattached`);
      ok(Array.isArray(withExplain.unattached), `${name}: with explain, unattached is there, even empty`);
    }
    // the pages do not change with an explained model (doctor builds them from one)
    const src = ['modern_ford.F90', 'modern_doxygen.f90', 'tridiag.f'].map((f) => path.join(repo, 'examples/modern/src', f));
    const root = path.join(repo, 'examples/modern');
    const pages = (ir) => buildPages(ir).pages.map((p) => `${p.path}\n${p.mdx}`).join('\n');
    eq(pages(extractFiles(src, { root, explain: true })) === pages(extractFiles(src, { root })), true,
      'examples/modern: the same pages from the explained model');
  }

  // ---- dump --explain FILE:LINE
  {
    const run = async (cwd, ...argv) => {
      let stdout = '';
      let stderr = '';
      const io = { cwd, stdout: { write: (s) => { stdout += s; } }, stderr: { write: (s) => { stderr += s; } } };
      return { code: await main(argv, io), stdout, stderr };
    };
    const cli = path.join(out, 'explain-cli');
    fs.mkdirSync(path.join(cli, '.git'), { recursive: true });
    fs.mkdirSync(path.join(cli, 'src'), { recursive: true });
    fs.copyFileSync(path.join(repo, 'docs/snippets/doc-comments/blocks.f90'), path.join(cli, 'src/blocks.f90'));
    fs.writeFileSync(path.join(cli, 'src/decls.inc'), '!> the counter, from an include\n');
    fs.writeFileSync(path.join(cli, 'src/main.f90'), "module inc\n  include 'decls.inc'\n  integer :: counter\nend module inc\n");
    const covered = await run(cli, 'dump', '--explain', 'src/blocks.f90:7');
    eq([covered.code, covered.stderr], [0, ''], 'a doc comment covers the line: exit 0');
    eq(covered.stdout.split('\n'), [
      'src/blocks.f90:5-9: a !| block, for the item after it (5 lines)',
      '  | Sums the entries of a vector,',
      '  | in parallel where OpenMP is on.',
      '  |',
      '  | The order of the additions is not fixed, so the last bits of the sum',
      '  | can differ from one run to the next.',
      'Documents the subroutine total (module:blocks/procedure:total, src/blocks.f90:10).',
      `Rule before: ${DOC_RULES.before}.`,
      '',
    ], 'its lines, mark and direction, what it documents and the rule in a sentence');
    const arg = await run(cli, 'dump', '--explain=src/blocks.f90:11');
    ok(arg.code === 0 && arg.stdout.startsWith('src/blocks.f90:11: a !! comment trailing a statement, for the item before it\n')
      && arg.stdout.includes('\nDocuments the argument x of the subroutine total (module:blocks/procedure:total, src/blocks.f90:10).\n')
      && arg.stdout.endsWith(`\nRule after-decl: ${DOC_RULES['after-decl']}.\n`), `a trailing doc on an argument: ${arg.stdout}`);
    const banner = await run(cli, 'dump', '--explain', 'src/blocks.f90:4');
    eq([banner.code, banner.stdout.split('\n').pop() === '' && banner.stdout.split('\n').at(-2)], [0,
      `Not attached (banner): ${UNATTACHED_REASONS.banner}.`], 'a doc comment attached to nothing: not attached, and why');
    const none = await run(cli, 'dump', '--explain', 'src/blocks.f90:15');
    eq([none.code, none.stdout], [1, 'no doc comment covers src/blocks.f90:15; the nearest is the !! line at '
      + 'src/blocks.f90:13, 2 lines above\n'], 'no doc comment covers the line: exit 1, the nearest named');
    const inc = await run(cli, 'dump', '--explain', 'src/decls.inc:1');
    ok(inc.code === 0 && inc.stdout.includes('Documents the variable counter (module:inc/variable:counter, src/main.f90:3).'),
      `an include file: read through the sources that include it: ${inc.stdout}${inc.stderr}`);
    const plainFile = await run(cli, 'dump', '--explain', 'src/main.f90:3');
    eq([plainFile.code, plainFile.stdout], [1, 'no doc comment in src/main.f90\n'], 'a file with no doc comment: exit 1');
    fs.writeFileSync(path.join(cli, 'src/gen.fypp'), '#:set KINDS = ["sp", "dp"]\n!> a doc fypp hides\nmodule gen\nend module gen\n');
    const fyppFile = await run(cli, 'dump', '--explain', 'src/gen.fypp:2');
    eq([fyppFile.code, fyppFile.stdout], [1, 'no doc comment in src/gen.fypp: the file was skipped (fypp)\n'],
      'a file outside the sources is read alone; a skipped file says so: exit 1');
    const usage = [
      [['dump', '--explain', 'src/blocks.f90'], '--explain takes FILE:LINE, such as src/solver.f90:42, not src/blocks.f90'],
      [['dump', '--explain', 'src/blocks.f90:0'], '--explain takes FILE:LINE, such as src/solver.f90:42, not src/blocks.f90:0'],
      [['dump', '--explain', 'src/none.f90:3'], 'cannot explain src/none.f90:3: no such file'],
      [['dump', '--explain', 'src/blocks.f90:3', '--summary'], '--explain prints one doc comment, not the model: it takes no --summary'],
      [['dump', '--explain', 'src/blocks.f90:3', 'src/main.f90'],
        'cannot explain src/blocks.f90:3: the file is not among those read; give it, or a file that includes it, as a path'],
    ];
    for (const [argv, message] of usage) {
      const r = await run(cli, ...argv);
      eq([r.code, r.stderr, r.stdout], [2, `fumadocs-fortran: ${message}\n`, ''], `${argv.join(' ')}: exit 2`);
    }
    const help = (await run(cli, 'dump', '--help')).stdout;
    ok(/\n {2}--explain FILE:LINE +instead of the model, print the doc comment on that line/.test(help),
      'dump --help names --explain FILE:LINE');
  }
}
