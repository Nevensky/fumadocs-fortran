// Labels of same-named units: units of one kind that share a name, whatever its case (a module in three folders, one
// of them nested; a program in two files of one folder, free and fixed form, and in two other folders; external
// procedures of one name in several folders, two of them in one file) are labelled `name · qualifier` wherever units
// are listed or titled: the page's title and the sidebar, the search records, the overview's cards and dependency
// graph, the hpc page (procedures inside a copy take its qualifier), the group pages' headings and split index rows,
// the Uses, Used by, Calls and Submodule of lines and the call graphs. The qualifier is the folder, the folder and the
// file when two copies share the folder, then a counter. The first copy in the sources keeps its plain slug or anchor;
// the others take the qualifier's, after every other unit and group has its slug. A unique name, and a name two kinds
// share, are as before; the model is not changed.
import path from 'node:path';
import { buildPages, extractFiles } from '../src/index.js';
import { pageRecords } from '../src/emit/search.js';

// links to pages of the reference, Markdown ones and those of graph nodes, whose page or heading does not exist
const dangling = (pages) => {
  const anchors = new Map(pages.map((p) => [p.url, new Set([...p.mdx.matchAll(/\[#([\w-]+)\]/g)].map((m) => m[1]))]));
  const out = [];
  for (const p of pages) {
    for (const m of p.mdx.matchAll(/\]\((\/docs\/api\/[\w/-]+)(?:#([\w-]+))?\)|click n\d+ href "(\/docs\/api\/[\w/-]+)(?:#([\w-]+))?"/g)) {
      const [url, id] = m[1] ? [m[1], m[2]] : [m[3], m[4]];
      if (!anchors.has(url) || (id && !anchors.get(url).has(id))) out.push(`${p.path} -> ${url}#${id}`);
    }
  }
  return out;
};

export default function ({ ok, eq, out }) {
  const files = {
    'Modules/legacy/grids.f90': ['module grids', '  integer :: n_old', 'end module'],
    'apps/driver.f': ['      program driver', '      use grids', '      call smooth()', '      end'],
    'apps/driver.f90': ['program driver', '  use grids', '  call smooth()', 'end program'],
    'bench/driver.f90': ['program driver', '  integer :: i', '  !$omp parallel do', '  do i = 1, 2', '  end do',
      '  !$omp end parallel do', '  call smooth()', 'end program'],
    'core/grids.f90': ['module grids', '  !! The grid.', '  integer :: n', 'contains',
      ...['refine', 'coarsen', 'resize'].flatMap((s) => [`  !> ${s[0].toUpperCase()}${s.slice(1)}s the grid, ${'and more '.repeat(20)}`,
        `  subroutine ${s}()`, '  end subroutine']), 'end module'],
    'core/smooth.f90': ['subroutine smooth()', 'end subroutine'],
    'engine.f90': ['module engine', 'end module', 'program engine', '  use engine', 'end program'],
    'extra/filters.f90': ['subroutine smooth()', 'end subroutine', 'subroutine smooth()', 'end subroutine'],
    'legacy/DRIVER.f': ['      PROGRAM DRIVER', '      CALL SMOOTH()', '      END'],
    'solvers/Grids.f90': ['module Grids', '  integer :: m', 'end module'],
    'solvers/smooth.f90': ['subroutine smooth()', 'end subroutine'],
    'solvers/solve_mod.f90': ['module solve_mod', '  use grids', 'contains', '  subroutine solve()', '    call smooth()',
      '  end subroutine', 'end module'],
    'tools/scale.f90': ['subroutine scale()', 'end subroutine'],
    'unique.f90': ['module unique_mod', '  use grids', 'end module'],
  };
  const ir = extractFiles(Object.keys(files), { root: out },
    (abs) => files[path.relative(out, abs).split(path.sep).join('/')].join('\n'));
  const before = JSON.stringify(ir);
  const r = buildPages(ir, {});
  eq(JSON.stringify(ir) === before, true, 'the model is not changed: the labels and slugs are the pages\'');
  const page = (slug) => r.pages.find((p) => p.url === `/docs/api/${slug}`);
  const mdx = (slug) => page(slug)?.mdx ?? '';
  const line = (slug, head) => mdx(slug).split('\n').find((l) => l.startsWith(`**${head}:**`)) ?? '';
  const front = (slug) => /^title: (.*)$/m.exec(mdx(slug))?.[1];
  const graphs = (slug) => [...mdx(slug).matchAll(/```mermaid\n([\s\S]*?)\n```/g)].map((m) => m[1]);
  const nodes = (src) => [...(src ?? '').matchAll(/^ {2}n\d+[[({]+"([^"]*)"/gm)].map((m) => m[1]);

  // ---- slugs, titles and the sidebar: the first copy in the sources keeps the plain slug, and every copy, the first
  // included, is titled with its qualifier: the folder (nested ones whole), or with the file where two share it
  const titles = Object.fromEntries(r.pages.slice(2).map((p) => [p.url.replace('/docs/api/', ''), p.title]));
  eq(titles, {
    engine: 'engine',
    grids: 'grids · Modules/legacy',
    'grids-core': 'grids · core',
    'grids-solvers': 'Grids · solvers',
    solve_mod: 'solve_mod',
    unique_mod: 'unique_mod',
    driver: 'driver · apps/driver.f',
    'driver-apps-driver-f90': 'driver · apps/driver.f90',
    'driver-bench': 'driver · bench',
    'driver-legacy': 'DRIVER · legacy',
    'engine-program': 'engine',
    filters: 'filters',
    scale: 'scale',
    smooth: 'smooth',
  }, 'each page\'s slug and title: copies labelled, whatever their case; a unique name and a name of two kinds as before');
  eq([front('grids'), front('driver-legacy'), front('unique_mod')], ['"grids · Modules/legacy"', '"DRIVER · legacy"',
    '"unique_mod"'], 'the front matter\'s title, which is the h1 and the sidebar\'s label');
  eq(r.metas[0].data.pages, ['index', 'hpc', '---Modules---', 'engine', 'grids', 'grids-core', 'grids-solvers',
    'solve_mod', 'unique_mod', '---Programs---', 'driver', 'driver-apps-driver-f90', 'driver-bench', 'driver-legacy',
    'engine-program', '---Procedures---', 'filters', 'scale', 'smooth'],
  'the sidebar lists the copies in the order of their files, the first at its plain slug');
  ok(!r.pages.some((p) => /-\d+$/.test(p.url)), 'no URL ends in -<number>');

  // ---- the duplicate-name note says the copies are labelled
  eq(r.diagnostics.filter((d) => d.code === 'duplicate-name').map((d) => d.message), [
    'module grids is defined in 3 files (Modules/legacy/grids.f90, core/grids.f90, solvers/Grids.f90): each copy is '
      + 'labelled by its folder, and links and graphs take the copy nearest the file that names it',
    'program driver is defined in 4 files (apps/driver.f, apps/driver.f90, bench/driver.f90, legacy/DRIVER.f): each '
      + 'copy is labelled by its folder, and links and graphs take the copy nearest the file that names it',
    'subroutine smooth is defined in 3 files (core/smooth.f90, extra/filters.f90, solvers/smooth.f90): each copy is '
      + 'labelled by its folder, and links and graphs take the copy nearest the file that names it',
  ], 'one note per name, which says that each copy is labelled');

  // ---- external procedures: on a page, the first copy keeps the plain anchor and the others take their qualifier's;
  // two copies in one file are counted. A copy alone on its page keeps the plain anchor. Headings, the toc, the
  // variants' strip and the description carry the labels
  const heads = (slug) => [...mdx(slug).matchAll(/^### (.*)$/gm)].map((m) => m[1]);
  eq(heads('smooth'), ['smooth · core [#smooth]', 'smooth · solvers [#smooth-solvers]'],
    'the copies on one page: the first keeps #smooth, the second takes its folder');
  eq(heads('filters'), ['smooth · extra/filters.f90 [#smooth]', 'smooth · extra/filters.f90 (2) [#smooth-extra-filters-f90]'],
    'two copies in one file: the folder and the file, then a counter; the anchor takes the folder and the file');
  eq(heads('scale'), ['scale [#scale]'], 'a unique external procedure is as before');
  ok(mdx('smooth').includes('  toc:\n    "smooth": "subroutine"\n    "smooth-solvers": "subroutine"\n'), 'the toc\'s anchors');
  ok(mdx('smooth').includes('<FortranVariant name="smooth · core" href="#smooth" />\n'
    + '<FortranVariant name="smooth · solvers" href="#smooth-solvers" />'), 'the variants\' strip');
  ok(mdx('smooth').includes('description: "External procedures: smooth · core, smooth · solvers"'), 'the description');

  // ---- search records: the page's title and its headings
  const rec = (slug) => pageRecords(page(slug));
  eq([rec('grids-core').page[0], rec('driver-bench').page[0], rec('unique_mod').page[0]],
    [{ content: 'grids · core', anchor: '' }, { content: 'driver · bench', anchor: '' }, { content: 'unique_mod', anchor: '' }],
    'a page\'s search record has its label');
  eq(rec('smooth').headings, [{ content: 'smooth · core', anchor: 'smooth' },
    { content: 'smooth · solvers', anchor: 'smooth-solvers' }], 'and a heading\'s');

  // ---- the overview's cards and its dependency graph
  const index = r.pages[0].mdx;
  const cards = [...index.matchAll(/<Card title="([^"]*)" href="\/docs\/api\/([^"]*)">\n(.*)/g)].map((m) => [m[2], m[1], m[3]]);
  eq(cards.filter(([s]) => /^(grids|driver|engine|unique|smooth|filters|scale)/.test(s)).map(([s, t]) => [s, t]), [
    ['engine', 'engine'], ['grids', 'grids · Modules/legacy'], ['grids-core', 'grids · core'],
    ['grids-solvers', 'Grids · solvers'], ['unique_mod', 'unique_mod'], ['driver', 'driver · apps/driver.f'],
    ['driver-apps-driver-f90', 'driver · apps/driver.f90'], ['driver-bench', 'driver · bench'],
    ['driver-legacy', 'DRIVER · legacy'], ['engine-program', 'engine'], ['filters', 'filters'], ['scale', 'scale'],
    ['smooth', 'smooth']], 'the overview\'s cards');
  eq(cards.find(([s]) => s === 'filters')?.[2],
    '{"2 external procedures: smooth · extra/filters.f90, smooth · extra/filters.f90 (2)"}', 'a Procedures card\'s text');
  const overview = nodes(/```mermaid\n([\s\S]*?)\n```/.exec(index)?.[1]);
  ok(['grids · Modules/legacy', 'grids · core', 'Grids · solvers', 'driver · apps/driver.f', 'driver · bench',
    'DRIVER · legacy', 'unique_mod', 'engine'].every((n) => overview.includes(n)), `the dependency graph's nodes: ${overview}`);

  // ---- Uses and Used by: the copy the name finds, with its qualifier; a unique module without one
  eq(line('driver', 'Uses'), '**Uses:** [`grids` · core](/docs/api/grids-core)', 'Uses: the nearest copy, labelled');
  eq(line('solve_mod', 'Uses'), '**Uses:** [`grids` · solvers](/docs/api/grids-solvers)', 'Uses: the copy in the folder');
  eq(line('grids-core', 'Used by'), '**Used by:** [`unique_mod`](/docs/api/unique_mod), [`driver` · apps/driver.f]'
    + '(/docs/api/driver), [`driver` · apps/driver.f90](/docs/api/driver-apps-driver-f90)', 'Used by: the users, labelled');
  eq(line('engine-program', 'Uses'), '**Uses:** [`engine`](/docs/api/engine)', 'a name of two kinds has no label');

  // ---- call graphs: the nodes of copies carry their labels; Calls links go to the nearest copy, labelled
  eq(nodes(graphs('smooth')[0]), ['smooth · core', 'driver · apps/driver.f', 'driver · apps/driver.f90', 'driver · bench',
    'DRIVER · legacy'], 'the call graph of the first smooth: its callers');
  eq(nodes(graphs('driver-bench').at(-1)), ['driver · bench', 'smooth · core'], 'a program\'s call graph');
  eq(line('solve_mod', 'Calls'), '**Calls:** [`smooth` · solvers](/docs/api/smooth#smooth-solvers)',
    'Calls: the copy in the folder, labelled');

  // ---- the hpc page lists its users with their labels
  ok(mdx('hpc').includes(': [`driver` · bench](/docs/api/driver-bench)\n'), `the hpc page's users: ${mdx('hpc')}`);

  // ---- a split copy: its folder's meta.json has the label
  const split = buildPages(ir, { split: { maxBytes: 1200 } });
  const meta = split.metas.find((m) => m.path === 'grids-core/meta.json');
  eq([meta?.data.title, split.pages.find((p) => p.path === 'grids-core/index.mdx')?.title], ['grids · core', 'grids · core'],
    'a split copy\'s folder and index page are titled by its label');
  ok(split.pages.some((p) => p.path.startsWith('grids-core/') && p.title.startsWith('grids · core: ')),
    'and its parts');
  ok(split.pages.filter((p) => p.path.startsWith('grids-core/') && p.path !== 'grids-core/index.mdx')
    .every((p) => p.mdx.includes('Part of [`grids` · core](/docs/api/grids-core): ')),
  'its parts\' Part of line, the qualifier after the code, as in the lists');

  eq(dangling(r.pages), [], 'every link and graph node lands on a page and heading that exist');

  // ---- the slugs of copies come after every other: a copy's folder slug never takes a unit's or a group's, which
  // keep the slugs they would have without it; the copies' Submodule of, Implements and the hpc page's procedures
  // inside them carry the qualifier; on a page of external procedures, a copy whose name is a section's slug takes
  // the first copy's anchor and its folder
  const more = {
    'a/x.f90': ['module x', 'end module'],
    'a/vars.f90': ['subroutine variables()', 'end subroutine'],
    'b/m.f90': ['module m', '  interface', '    module subroutine go()', '    end subroutine', '  end interface',
      'end module'],
    'b/s.f90': ['submodule (m) s', 'contains', '  module procedure go', '  end procedure', 'end submodule'],
    'b/vars.f90': ['subroutine variables()', 'end subroutine'],
    'core/grids.f90': ['module grids', 'contains', '  subroutine refine()', '    integer :: i', '    !$omp parallel do',
      '    do i = 1, 2', '    end do', '    !$omp end parallel do', '  end subroutine', 'end module'],
    'io-src.f90': ['subroutine reset()', 'end subroutine'],
    'legacy/io.f90': ['module io', 'end module'],
    'main/xp.f90': ['program x', 'end program'],
    'program/x.f90': ['module x', 'end module'],
    'solvers/grids.f90': ['module grids', 'contains', '  subroutine refine()', '    integer :: i',
      '    !$omp parallel do', '    do i = 1, 2', '    end do', '    !$omp end parallel do', '  end subroutine',
      'end module'],
    'src/io.f90': ['module io', 'end module'],
    'z/m.f90': ['module m', 'end module'],
  };
  const r2 = buildPages(extractFiles(Object.keys(more), { root: out },
    (abs) => more[path.relative(out, abs).split(path.sep).join('/')].join('\n')), {});
  const urls = r2.pages.map((p) => p.url);
  const mdx2 = (slug) => r2.pages.find((p) => p.url === `/docs/api/${slug}`)?.mdx ?? '';
  const title2 = (slug) => r2.pages.find((p) => p.url === `/docs/api/${slug}`)?.title;
  eq(['io', 'io-src', 'io-src_2', 'x', 'x-program', 'x-program_2'].map(title2),
    ['io · legacy', 'io-src', 'io · src', 'x · a', 'x', 'x · program'],
    `the group io-src and the unique program x keep their slugs, and the copies number theirs: ${urls.join(' ')}`);
  ok(mdx2('s').includes('Submodule of [`m` · b](/docs/api/m)'), `Submodule of, labelled: ${mdx2('s')}`);
  ok(/Implements `go`, declared in \[`m` · b\]\(\/docs\/api\/m\)/.test(mdx2('s')), 'Implements, labelled');
  ok(mdx2('hpc').includes('[`refine` · core](/docs/api/grids#refine), '
    + '[`refine` · solvers](/docs/api/grids-solvers#refine)'),
    `the hpc page's procedures inside copies: ${mdx2('hpc')}`);
  ok(['### variables · a [#variables-procedure]', '### variables · b [#variables-procedure-b]']
    .every((h) => mdx2('vars').includes(h)), `a copy named as a section: ${mdx2('vars')}`);
  eq(dangling(r2.pages), [], 'and every link lands');

  // ---- a split page of external procedures: its index rows put the qualifier after the code, as the lists do
  const smooth = { 'core/smooth.f90': ['subroutine smooth()', 'end subroutine'],
    'solvers/smooth.f90': [`!> ${'long '.repeat(300)}`, 'subroutine smooth()', 'end subroutine'] };
  const r3 = buildPages(extractFiles(Object.keys(smooth), { root: out },
    (abs) => smooth[path.relative(out, abs).split(path.sep).join('/')].join('\n')), { split: { maxBytes: 600 } });
  const rows = (r3.pages.find((p) => p.path === 'smooth/index.mdx')?.mdx ?? '').split('\n')
    .filter((l) => l.startsWith('| <span'));
  eq(rows.map((l) => /\/>(\[.*?\]\([^)]*\))/.exec(l)?.[1]), ['[`smooth` · core](/docs/api/smooth/smooth#smooth)',
    '[`smooth` · solvers](/docs/api/smooth/smooth-solvers#smooth-solvers)'], 'a split group\'s index rows');
}
