// Units of one name in several files (a module each folder ships, programs of one name, copies of an external
// procedure): the Calls line, the call graph, the Uses and Used by lines and [[links]] all take the copy nearest the
// file that names it, and agree; a duplicate-name note (info) names the files once per name, and doctor lists them.
// Each copy is labelled by its folder (copies.test.mjs has the labels in full).
import path from 'node:path';
import { buildPages, extractFiles } from '../src/index.js';
import { doctorReport, doctorText } from '../src/check/doctor.js';
import { failed } from '../src/cli/report.js';

export default function ({ ok, eq, out }) {
  const files = {
    'a/shared.f90': ['module shared', 'contains', '  subroutine work()', '  end subroutine', 'end module'],
    'b/shared.f90': ['module shared', 'contains', '  subroutine work()', '  end subroutine', 'end module'],
    'a/helper.f90': ['subroutine helper()', 'end subroutine'],
    'b/helper.f90': ['subroutine helper()', 'end subroutine'],
    'c/deep/helper.f90': ['subroutine helper()', 'end subroutine'],
    'a/main.f90': ['program main', '  use shared', '  call work()', '  call helper()', 'end program'],
    'b/main.f90': ['!> Runs [[shared]].', 'program main', '  use shared', '  call work()', '  call helper()',
      'end program'],
    'c/other.f90': ['module other', 'contains', '  subroutine solo()', '    call work()', '    call helper()',
      '  end subroutine', 'end module'],
  };
  const ir = extractFiles(Object.keys(files), { root: out },
    (abs) => files[path.relative(out, abs).split(path.sep).join('/')].join('\n'));
  const r = buildPages(ir, {});
  const page = (url) => r.pages.find((p) => p.url === url)?.mdx ?? '';
  const line = (url, head) => page(url).split('\n').find((l) => l.startsWith(`**${head}:**`)) ?? '';
  // which shared and which main is which: the page whose comment names the file
  const of = (file) => r.pages.find((p) => p.mdx.includes(`from ${file}.`))?.url;
  const [sharedA, sharedB, mainA, mainB] = ['a/shared.f90', 'b/shared.f90', 'a/main.f90', 'b/main.f90'].map(of);
  ok(sharedA && sharedB && mainA && mainB && sharedA !== sharedB && mainA !== mainB,
    `each copy of a module and of a program has a page: ${[sharedA, sharedB, mainA, mainB]}`);
  // the copies of helper share a page, one heading each, in the order of their files: the first keeps the plain
  // anchor, the others take their folder's
  const helper = (file) => `/docs/api/helper#${['helper', 'helper-b', 'helper-c-deep'][['a', 'b', 'c'].indexOf(file[0])]}`;
  ok(['helper · a [#helper]', 'helper · b [#helper-b]', 'helper · c/deep [#helper-c-deep]']
    .every((a) => page('/docs/api/helper').includes(`### ${a}`)), 'the copies of helper');

  // ---- Uses, Calls and [[links]] from each copy: the copy in its own folder
  eq(line(mainA, 'Uses'), `**Uses:** [\`shared\` · a](${sharedA})`, "a's program uses a's module");
  eq(line(mainB, 'Uses'), `**Uses:** [\`shared\` · b](${sharedB})`, "b's program uses b's module, not the first one read");
  eq(line(mainB, 'Calls'), `**Calls:** [\`work\`](${sharedB}#work), [\`helper\` · b](${helper('b/helper.f90')})`,
    "b's program calls the procedure of the module it uses, and the external procedure beside it");
  eq(line(mainA, 'Calls'), `**Calls:** [\`work\`](${sharedA}#work), [\`helper\` · a](${helper('a/helper.f90')})`,
    "and a's program a's");
  ok(page(mainB).includes(`Runs [\`shared\`](${sharedB}).`),
    `a [[link]] takes the copy nearest the doc's file: ${page(mainB)}`);
  // a procedure of a module the caller does not use is no link; the nearest copy by folders is c/deep's
  eq(line(sharedA.replace(/\/[^/]+$/, '/other'), 'Calls'),
    `**Calls:** \`work\`, [\`helper\` · c/deep](${helper('c/deep/helper.f90')})`,
    'a call of a name the caller cannot see is not linked into a module it does not use; an external procedure goes to '
      + 'the copy fewest folders away');

  // ---- Used by: each copy lists the units that use it
  eq([line(sharedA, 'Used by'), line(sharedB, 'Used by')],
    [`**Used by:** [\`main\` · a](${mainA})`, `**Used by:** [\`main\` · b](${mainB})`],
    'each copy of the module is used by its own program');

  // ---- every Calls link is a node of the page's call graphs
  for (const p of r.pages) {
    const hrefs = new Set([...p.mdx.matchAll(/^ {2}click n\d+ href "([^"]*)"$/gm)].map((m) => m[1]));
    for (const l of p.mdx.split('\n').filter((x) => x.startsWith('**Calls:**'))) {
      for (const m of l.matchAll(/\]\(([^)]+)\)/g)) {
        ok(hrefs.has(m[1]), `${p.url}: the Calls line's ${m[1]} is in its call graph`);
      }
    }
  }

  // ---- the note, once per name, which --strict does not fail on, and doctor's section
  const dup = r.diagnostics.filter((d) => d.code === 'duplicate-name');
  eq(dup.map((d) => [d.severity, d.file, d.line]), [['info', 'a/helper.f90', 1], ['info', 'a/main.f90', 1],
    ['info', 'a/shared.f90', 1]], 'one note (info) per name several files define, at its first copy');
  eq(failed(dup, { strict: true }), false, '--strict does not fail on copies a project means to have');
  eq(dup[0]?.message, 'subroutine helper is defined in 3 files (a/helper.f90, b/helper.f90, c/deep/helper.f90): each '
    + 'copy is labelled by its folder, and links and graphs take the copy nearest the file that names it',
  'it lists the files, says that the copies are labelled and which copy links take');
  const report = doctorReport(ir, [...ir.diagnostics, ...r.diagnostics]);
  eq([report.duplicateNames, report.otherDiagnostics], [dup, []], 'doctor: a section of their own');
  const text = doctorText(report).split('\n');
  ok(text.includes('Names defined in several files: 3') && text.includes(`  a/shared.f90:1: ${dup[2]?.message}`),
    `doctor's text lists them: ${text.join('\n')}`);

  // ---- a separate module procedure of a module takes the interface body of that module, not the first of its name:
  // module m in two folders, and m1 and m2 that each implement their own s (m2's body has no doc comment)
  const mod = (name, type, doc) => [`module ${name}`, '  interface', ...(doc ? [`    !> ${doc}`] : []),
    '    module subroutine s(x)', `      ${type}, intent(in) :: x`, '    end subroutine', '  end interface', 'contains',
    '  module procedure s', '  end procedure', 'end module'];
  const sep = { 'a/m.f90': mod('m', 'real', 'The real one.'), 'b/m.f90': mod('m', 'integer', 'The integer one.'),
    'c/m1.f90': mod('m1', 'real', 'Starts m1.'), 'c/m2.f90': mod('m2', 'complex', '') };
  const sepIr = extractFiles(Object.keys(sep), { root: out },
    (abs) => sep[path.relative(out, abs).split(path.sep).join('/')].join('\n'));
  const sepPages = buildPages(sepIr, {}).pages;
  const rows = (file) => [...(sepPages.find((p) => p.mdx.includes(`from ${file}.`))?.mdx ?? '')
    .matchAll(/<FortranArg name="x" type="(\w+)"/g)].map((m) => m[1]);
  eq(['a/m.f90', 'b/m.f90', 'c/m1.f90', 'c/m2.f90'].map(rows),
    [['real', 'real'], ['integer', 'integer'], ['real', 'real'], ['complex', 'complex']],
    "each separate procedure's argument rows are its own module's interface body's, as the call graphs take them");
  const m2 = sepPages.find((p) => p.mdx.includes('from c/m2.f90.'))?.mdx ?? 'none';
  ok(!/The real one|The integer one|Starts m1/.test(m2), `m2's s shows no other module's doc comment: ${m2}`);
  const undocumented = doctorReport(sepIr).undocumented.filter((u) => u.name === 's').map((u) => u.ref);
  eq(undocumented, ['m2::s', 'm2::s'], "doctor: m2's s and its body are undocumented, as m1's doc is not theirs");
}
