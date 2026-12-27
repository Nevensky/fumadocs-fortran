// The page budget and the split (SPEC §1.1): the packing at its boundary, part slugs, index and part pages, every
// link at its part's URL, the folder's meta.json, the passes, page-over-budget, the Summary column's limit, split:
// false, regenerating over a whole page, the MDX of index and part pages, the command line, and
// scripts/scale/compare-anchors.mjs.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { buildOutputs, buildPages, extract, generate } from '../src/index.js';
import { budgetOf, clipText, MAX_BYTES, pack, rangeOf, RESERVE, slugger, splits, SUMMARY_LIMIT } from '../src/emit/split.js';
import { logLines } from '../src/emit/generate.js';
import { compareAnchors, main as compareMain, pageAnchors, readPages } from '../scripts/scale/compare-anchors.mjs';

const bytes = (s) => Buffer.byteLength(s, 'utf8');
// a page's front matter as its lines, and its body after the front matter
const frontOf = (mdx) => mdx.slice(4, mdx.indexOf('\n---\n', 4)).split('\n');
const bodyOf = (mdx) => mdx.slice(mdx.indexOf('\n---\n', 4) + 5).replace(/^\n/, '');
const headingsOf = (mdx) => [...mdx.matchAll(/^### .* \[#([\w-]+)\]$/gm)].map((m) => m[1]);
// an index page's rows: the span's id, the link, the kind
const rowsOf = (mdx) => [...mdx.matchAll(/^\| <span id="([\w-]+)" \/>\[[^\]]*\]\(([^)]*)\) \| ([a-z]+) \|/gm)]
  .map((m) => ({ id: m[1], href: m[2], kind: m[3] }));
// the entity sections of a page, by anchor: from the heading up to the next `##` or `###` heading
const sectionsOf = (mdx) => {
  const out = new Map();
  let id = null;
  let buf = [];
  const flush = () => {
    if (id) out.set(id, buf.join('\n').trim());
  };
  for (const line of bodyOf(mdx).split('\n')) {
    const h = /^### .* \[#([\w-]+)\]$/.exec(line);
    if (h || line.startsWith('## ')) {
      flush();
      id = h ? h[1] : null;
      buf = [];
    }
    if (id) buf.push(line);
  }
  flush();
  return out;
};
// links to /docs/m pages (Markdown ones, hover cards', graph nodes'), whose page or anchor (a heading's, or an index
// row's id) does not exist
const LINK = /\]\((\/docs\/m(?:\/[\w-]+)*)(?:#([\w-]+))?\)|"href":"(\/docs\/m(?:\/[\w-]+)*)(?:#([\w-]+))?"|click n\d+ href "(\/docs\/m(?:\/[\w-]+)*)(?:#([\w-]+))?"/g;
const linksOf = (mdx) => [...mdx.matchAll(LINK)].map((m) => (m[1] ? [m[1], m[2]] : m[3] ? [m[3], m[4]] : [m[5], m[6]]));
const dangling = (pages) => {
  const ids = new Map(pages.map((p) => [p.url, new Set([...p.mdx.matchAll(/\[#([\w-]+)\]|<span id="([\w-]+)" \/>/g)]
    .map((m) => m[1] ?? m[2]))]));
  return pages.flatMap((p) => linksOf(p.mdx).filter(([url, id]) => !ids.has(url) || (id && !ids.get(url).has(id)))
    .map(([url, id]) => `${p.path} -> ${url}#${id}`));
};
const thrown = (f) => {
  try {
    f();
    return null;
  } catch (e) {
    return `${e.name}: ${e.message}`;
  }
};
const write = (dir, files) => {
  fs.rmSync(dir, { recursive: true, force: true });
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), text);
  }
  return dir;
};

export default async function ({ ok, eq, here, out }) {
  const root = path.resolve(here, '..');

  // ---- split.js: the budget an option gives, the packing at its boundary, the slugs, ranges and summaries
  {
    eq([budgetOf(undefined), budgetOf(true), budgetOf({}), budgetOf({ maxBytes: 1000 }), budgetOf(false)],
      [262144, 262144, 262144, 1000, null], 'the budget: 262,144 bytes by default, maxBytes, or none for false');
    eq([thrown(() => budgetOf({ maxBytes: 0 })), thrown(() => budgetOf({ maxBytes: '256k' })), thrown(() => budgetOf(1000)),
      thrown(() => budgetOf(null))], ['TypeError: split.maxBytes takes a number of bytes, not 0',
      'TypeError: split.maxBytes takes a number of bytes, not "256k"', 'TypeError: split takes false or { maxBytes }, not 1000',
      'TypeError: split takes false or { maxBytes }, not null'], 'a budget that is no number of bytes is refused');
    eq(MAX_BYTES - RESERVE, 260096, 'parts are packed up to maxBytes - 2048');
    // which pages split (SPEC §0.6): over the budget, with two entities or more; a page of one entity stays whole, as
    // a part of one entity does, and is reported
    eq([splits(2, 1001, 1000), splits(2, 1000, 1000), splits(1, 5000, 1000), splits(0, 5000, 1000), splits(40, 1e6, null)],
      [true, false, false, false, false], 'a page splits over the budget with two entities or more; a page of one '
        + 'entity or none stays whole, and nothing splits without a budget');
    const cap = MAX_BYTES - RESERVE;
    eq(pack([cap - 100, 100], cap), [[0, 1]], 'entities that take exactly maxBytes - 2048 share a part');
    eq(pack([cap - 100, 101], cap), [[0], [1]], 'one byte over, and the second starts a part');
    eq(pack([cap, 1, cap - 1, 1, 1], cap), [[0], [1, 2], [3, 4]], 'greedy, in page order');
    eq(pack([10, cap + 5, 10, 10], cap), [[0], [1], [2, 3]], 'an entity over the budget has a part of its own');
    eq(pack([], cap), [], 'no entity, no part');
    const name = slugger();
    eq([['mean', 'interface'], ['index', 'function'], ['dup-2', 'subroutine'], ['mean', 'interface'], ['mean', 'interface'],
      ['enum-1', 'enum'], ['operator-plus', 'interface']].map(([n, k]) => name(n, k)),
    ['mean', 'function-index', 'dup-2-subroutine', 'mean-interface', 'mean-interface_2', 'enum-1-enum', 'operator-plus'],
    'part slugs: never index, never ending in -<digits>, unique in the folder');
    eq([rangeOf('mean', 'median', 3), rangeOf('mean', 'mean', 1), rangeOf('point', 'point', 2)], ['mean to median', 'mean',
      'point'], 'a range, or one name: for one entity, or for entities that share their name (type and interface point)');
    const long = `${'word '.repeat(40)}end`;
    eq([clipText('a  short\n summary'), Array.from(clipText(long)).length <= 160, clipText(long).endsWith('word…'),
      clipText('x'.repeat(170)), clipText('é'.repeat(161)).length], ['a short summary', true, true, `${'x'.repeat(159)}…`, 160],
    'a summary: at most 160 code points, the ellipsis included, cut at a word when one is near');
    eq([logLines({ pages: 0, parts: 0 }), logLines({ pages: 1, parts: 1 }), logLines({ pages: 48, parts: 312 })],
      [[], ['split 1 page into 1 part'], ['split 48 pages into 312 parts']], 'the log line: split N pages into M parts');
  }

  // ---- examples/modern split at 16 KiB: solver_kernels becomes an index page and parts
  const ir = await extract({ root, sources: ['examples/modern/src'], cpp: { macros: { _OPENMP: 1, USE_MPI: 1 } } });
  const readSource = (file) => fs.readFileSync(path.join(root, file), 'utf8');
  const options = { baseUrl: '/docs/m', display: ['public', 'protected', 'private'], readSource, math: 'code' };
  const max = 16384;
  const whole = buildPages(ir, { ...options, split: false });
  const split = buildPages(ir, { ...options, split: { maxBytes: max } });
  const page = (r, p) => r.pages.find((x) => x.path === p)?.mdx ?? '';
  // an index page whose summaries hold what a table's cell must escape (below), compiled with the others
  let summaryPage = '';
  {
    const over = whole.pages.filter((p) => p.path !== 'index.mdx' && bytes(p.mdx) > max).map((p) => p.path);
    eq(over, ['solver_kernels.mdx'], 'at 16 KiB, one page of examples/modern is over the budget');
    const sk = page(whole, 'solver_kernels.mdx');
    const index = page(split, 'solver_kernels/index.mdx');
    const rows = rowsOf(index);
    const parts = split.pages.filter((p) => p.path.startsWith('solver_kernels/') && p.path !== 'solver_kernels/index.mdx');
    ok(!split.pages.some((p) => p.path === 'solver_kernels.mdx') && split.pages.find((p) => p.path === 'solver_kernels/index.mdx')
      ?.url === '/docs/m/solver_kernels', 'the page becomes a folder whose index page has the page\'s URL');
    eq(split.pages.map((p) => p.path).filter((p) => !p.startsWith('solver_kernels/')), whole.pages.map((p) => p.path)
      .filter((p) => p !== 'solver_kernels.mdx'), 'the other pages stay where they were');
    ok(parts.length >= 3 && parts.every((p) => p.url === `/docs/m/${p.path.replace(/\.mdx$/, '')}`
      && bytes(p.mdx) <= max), `${parts.length} parts, each within the budget, at <base>/<slug>/<part>`);
    eq(split.split, { pages: 1, parts: parts.length, passes: 2 }, 'one page split, rendered twice');
    eq(split.diagnostics, [], 'nothing over the budget');

    // the index page: the head unchanged, then each section's heading and a FortranIndex table
    eq(frontOf(index).slice(2), ['fortran:', '  kind: "module"', '  split: true', '  toc: {}', '  search: "full"'],
      'the index page\'s front matter: kind, split: true, an empty toc, the search level');
    eq(rows.map((r) => r.id), headingsOf(sk), 'a row for every entity, in page order, whose id is its old anchor');
    eq(rows.map((r) => r.kind), frontOf(sk).filter((l) => /^ {4}"/.test(l)).map((l) => JSON.parse(l.split(': ')[1])),
      'its kind, as the toc words it');
    eq([...index.matchAll(/^## (.*)$/gm)].map((m) => m[1]), [...sk.matchAll(/^## (.*)$/gm)].map((m) => m[1]),
      'the sections of the page, each a ## heading');
    ok([...index.matchAll(/^## .*\n\n<FortranIndex>\n\n\| Name \| Kind \| Summary \|\n\| --- \| --- \| --- \|\n(?:\|.*\|\n)+\n<\/FortranIndex>$/gm)]
      .length === [...index.matchAll(/^## /gm)].length, 'each heading over <FortranIndex>, a blank line, the table, a blank line');
    ok(index.includes('| <span id="abstract_matrix" />[`abstract_matrix`](/docs/m/solver_kernels/')
      && index.includes('| type | An abstract matrix type. |'), 'a row: span, linked name, kind, summary');
    ok(rows.every((r) => {
      const part = split.pages.find((p) => r.href === `${p.url}#${r.id}`);
      return part && headingsOf(part.mdx).includes(r.id);
    }), 'each row links to its entity\'s heading on its part');
    const head = (mdx) => bodyOf(mdx).split('\n## ')[0];
    // where each entity moved: the old URL and the new
    const moved = (text) => text.replace(/\/docs\/m\/solver_kernels#([\w-]+)/g, (m, a) => rows.find((r) => r.id === a)?.href ?? m);
    eq(head(index), moved(head(sk)), 'the head is the page\'s, with the entities\' links at their parts');
    ok(index.includes('Start with [`dense_matrix`](/docs/m/solver_kernels/'), '[[dense_matrix]] links to its part');

    // the parts: the entity sections unchanged but for the URLs, each under its section's heading
    const was = sectionsOf(sk);
    const now = new Map(parts.flatMap((p) => [...sectionsOf(p.mdx)]));
    eq([...now.keys()], [...was.keys()], 'every entity on one part, in page order');
    eq([...was].filter(([a, s]) => moved(s) !== now.get(a)).map(([a]) => a), [], 'every entity section as on the whole page, but for the URLs');
    ok(parts.every((p) => {
      const toc = frontOf(p.mdx).filter((l) => /^ {4}"/.test(l)).map((l) => JSON.parse(l.split(': ')[0]));
      return JSON.stringify(toc) === JSON.stringify(headingsOf(p.mdx));
    }), 'a part\'s toc lists its entities');
    const first = parts[0];
    const h = headingsOf(first.mdx);
    const nameOf = (a) => new RegExp(`^### (.*) \\[#${a}\\]$`, 'm').exec(first.mdx)[1];
    const range = h.length > 1 ? `${nameOf(h[0])} to ${nameOf(h[h.length - 1])}` : nameOf(h[0]);
    eq([frontOf(first.mdx)[0], frontOf(first.mdx).slice(2, 5)], [`title: "solver_kernels: ${range}"`,
      ['fortran:', '  kind: "module"', '  part: "solver_kernels"']], 'a part\'s title is its range; its front matter names its unit');
    ok(bodyOf(first.mdx).startsWith('{/* Generated by fumadocs-fortran from examples/modern/src/modern_ford.F90. Do not edit. */}\n\n'
      + `Part of [\`solver_kernels\`](/docs/m/solver_kernels): ${range}.\n\n## Types\n\n### `), 'the banner, the Part of line, its first section');
    eq(first.path, `solver_kernels/${h[0]}.mdx`, 'a part is named after its first entity\'s anchor');
    ok(parts.every((p) => (p.mdx.match(/^## /gm) ?? []).length >= 1), 'every part has the heading of each section it holds');
    eq([...new Set(split.pages.map((p) => frontOf(p.mdx).find((l) => l.startsWith('  search:'))))], ['  search: "full"'],
      'the search level is the reference\'s, on every page, the index and the parts\' too');

    // the sidebar: the folder lists its parts in order; the top meta.json is as before
    eq(split.metas.slice(1), [{ path: 'solver_kernels/meta.json',
      data: { title: 'solver_kernels', pages: parts.map((p) => p.path.slice('solver_kernels/'.length, -4)) } }],
    'the unit\'s meta.json: its title and its parts in order');
    eq(split.metas[0], whole.metas[0], 'the reference\'s meta.json is unchanged');

    // every link follows its entity: [[links]], Uses, Calls, cards and graph nodes
    eq(dangling(split.pages), [], 'every link lands, on a heading or an index row');
    eq(split.pages.flatMap((p) => linksOf(p.mdx).filter(([url, id]) => url === '/docs/m/solver_kernels' && id)
      .map(([, id]) => `${p.path}#${id}`)), [], 'no link goes to an entity on the index page: each goes to its part');
    const at = (a) => rows.find((r) => r.id === a).href;
    const demo = page(split, 'demo.mdx');
    ok(demo.includes(`**Calls:** [\`solve_dense\`](${at('solve_dense')})`), 'Calls: the generic at its part');
    ok(demo.includes('**Uses:** `iso_fortran_env` (`dp => real64`); [`solver_kernels`](/docs/m/solver_kernels)'),
      'Uses: the module at its URL, its index page');
    ok(demo.includes(`click n2 href "${at('solve_dense')}"`) && page(split, 'solver_kernels_lapack.mdx')
      .includes(`click n2 href "${at('check_length')}"`), 'graph nodes at the parts');
    ok(page(split, 'solver_kernels_lapack.mdx').includes(`declared in the interface [\`solve_dense\`](${at('solve_dense')})`),
      'the interface a separate module procedure implements, at its part');
    ok(split.pages.some((p) => p.mdx.includes(`"href":"${at('dense_matrix')}"`)), 'kind cards at the parts');
    // the pages that do not split are the whole run's, but for the URLs of the entities that moved
    eq(split.pages.filter((p) => !p.path.startsWith('solver_kernels/')).filter((p) => p.mdx !== moved(page(whole, p.path)))
      .map((p) => p.path), [], 'every other page as before, but for the moved entities\' URLs');
  }

  // ---- split: false, a huge budget, and the default all give today's pages when nothing is over the budget
  {
    const plain = buildPages(ir, { baseUrl: '/docs/m' });
    const same = (a, b) => JSON.stringify([a.pages, a.metas]) === JSON.stringify([b.pages, b.metas]);
    ok(same(plain, buildPages(ir, { baseUrl: '/docs/m', split: false }))
      && same(plain, buildPages(ir, { baseUrl: '/docs/m', split: { maxBytes: 1e9 } })),
    'split: false, the default and a budget nothing reaches give the same pages');
    eq([plain.split, plain.diagnostics], [{ pages: 0, parts: 0, passes: 1 }, []], 'rendered once, nothing split or over');
    ok(whole.pages.every((p) => !/^ {2}(?:split|part):/m.test(p.mdx)) && whole.metas.length === 1,
      'split: false never splits, whatever the size');
    eq(thrown(() => buildPages(ir, { split: { maxBytes: -1 } })), 'TypeError: split.maxBytes takes a number of bytes, not -1',
      'buildPages refuses a budget that is no number of bytes');
  }

  // ---- the passes: parts that their own longer URLs take over the budget are packed again
  {
    // 40 procedures with names of 60 characters, each linking to 10 others: at its part's URL, each link is 61 bytes
    // longer, which takes the parts packed by the whole page's sizes over the budget
    const long = (k) => `p${String(k).padStart(2, '0')}_${'a'.repeat(56)}`;
    const src = ['module m', 'contains'];
    for (let k = 1; k <= 40; k++) {
      const links = Array.from({ length: 10 }, (_, j) => `[[${long(((k + j) % 40) + 1)}]]`).join(', ');
      src.push(`  !> Calls on ${links}.`, `  subroutine ${long(k)}()`, `  end subroutine ${long(k)}`);
    }
    src.push('end module m', '');
    const dir = write(path.join(out, 'split-passes'), { 'm.f90': src.join('\n') });
    const pir = await extract({ root: dir });
    const budget = 20000;
    const r = buildPages(pir, { baseUrl: '/docs/m', split: { maxBytes: budget } });
    const parts = r.pages.filter((p) => /^m\/(?!index)/.test(p.path));
    eq(r.split.passes, 3, 'three passes: the whole page, the parts, the parts packed again');
    ok(parts.every((p) => bytes(p.mdx) <= budget) && !r.diagnostics.length,
      `after packing again, every part is within the budget: ${parts.map((p) => bytes(p.mdx)).join(', ')}`);
    // the first pass's packing, by the whole page's sizes, would have taken a part over the budget
    const shares = [...sectionsOf(page(buildPages(pir, { baseUrl: '/docs/m', split: false }), 'm.mdx')).values()]
      .map((s) => bytes(s) + 2 + 85);
    const firstPacking = pack(shares, budget - RESERVE);
    ok(firstPacking.length < parts.length, `packed again into more parts: ${firstPacking.length} at first, ${parts.length} now`);
    eq(dangling(r.pages), [], 'and every link lands');
    eq(rowsOf(page(r, 'm/index.mdx')).length, 40, 'the index keeps all 40');
  }

  // ---- packed again, the parts' new names lengthen the links once more: the packing keeps room for it, and a part
  // that the renames still take over the budget is packed again (SF-8). Procedures of (k * a) % 60 + 1 letters, each
  // calling `links` others and with (k * b) % 90 words more. Packed again with the measured room alone, both left a
  // part over the budget.
  {
    const unit = async (tag, { n, a, links, b }) => {
      const names = Array.from({ length: n }, (_, k) => `p${String(k).padStart(2, '0')}_${'a'.repeat(((k * a) % 60) + 1)}`);
      const src = ['module m', 'contains'];
      names.forEach((name, k) => {
        const calls = Array.from({ length: links }, (_, j) => `[[${names[(k + 1 + j * 3) % n]}]]`).join(', ');
        src.push(`  !> Calls on ${calls}. ${'word '.repeat((k * b) % 90)}`, `  subroutine ${name}()`, `  end subroutine ${name}`);
      });
      src.push('end module m', '');
      return extract({ root: write(path.join(out, `split-renames-${tag}`), { 'm.f90': src.join('\n') }) });
    };
    const within = (r, budget) => r.pages.filter((p) => /^m\//.test(p.path)).every((p) => bytes(p.mdx) <= budget)
      && !r.diagnostics.length && !dangling(r.pages).length;
    const room = buildPages(await unit('room', { n: 24, a: 23, links: 12, b: 11 }), { baseUrl: '/docs/m', split: { maxBytes: 25000 } });
    eq([room.split.passes, within(room, 25000)], [3, true], 'packed again with room for the renames: three passes, every part within');
    const again = buildPages(await unit('again', { n: 30, a: 13, links: 8, b: 29 }), { baseUrl: '/docs/m', split: { maxBytes: 27000 } });
    eq([again.split.passes, within(again, 27000)], [4, true],
      'a part that pass 3\'s renames take over the budget is packed again: four passes, every part within');
  }

  // ---- an entity over the budget has a part of its own, and page-over-budget says so; the slugs of parts
  {
    const big = Array.from({ length: 300 }, (_, k) => `  !> Line ${k} of a long account of what big does, word after word.`);
    const small = (n) => [`  !> The ${n}.`, `  subroutine small_${n}()`, `  end subroutine small_${n}`];
    const src = ['module m', 'contains', ...small('a'), ...small('c'), ...big, '  subroutine big()', '  end subroutine big',
      ...small('b'), ...small('d'), 'end module m', ''].join('\n');
    const dir = write(path.join(out, 'split-big'), { 'm.f90': src });
    const bir = await extract({ root: dir });
    const r = buildPages(bir, { baseUrl: '/docs/m', split: { maxBytes: 8000 } });
    eq(r.pages.map((p) => p.path), ['index.mdx', 'm/index.mdx', 'm/small_a.mdx', 'm/big.mdx', 'm/small_b.mdx'],
      'the entity over the budget has a part of its own, between the others');
    eq([r.split, frontOf(page(r, 'm/small_a.mdx'))[0]], [{ pages: 1, parts: 3, passes: 2 }, 'title: "m: small_a to small_c"'],
      'a part of one entity over the budget is not packed again: two passes');
    const bigPage = r.pages.find((p) => p.path === 'm/big.mdx');
    const line = bir.entities['module:m/procedure:big'].line;
    eq(r.diagnostics, [{ code: 'page-over-budget', severity: 'info', file: 'm.f90', line,
      message: `m/big.mdx is ${bytes(bigPage.mdx).toLocaleString('en-GB')} bytes of MDX, over the page budget of 8,000: it holds one `
        + 'entity, big, which is never split' }], 'page-over-budget (info) names the entity, its page and its size');
    ok(bytes(bigPage.mdx) > 8000 && r.pages.filter((p) => p !== bigPage).every((p) => bytes(p.mdx) <= 8000),
      'only that part is over the budget');
    eq(frontOf(bigPage.mdx)[0], 'title: "m: big"', 'a part of one entity is titled by its name');
    ok(bodyOf(bigPage.mdx).includes('\n\nPart of [`m`](/docs/m/m): big.\n\n'), 'and its Part of line too');
    // buildOutputs puts it after the model's diagnostics, and logs the split, then the search level auto chose
    const built = await buildOutputs({ root: dir, out: 'api', baseUrl: '/docs/m', split: { maxBytes: 8000 } });
    eq([built.diagnostics.map((d) => d.code), built.log.slice(0, 1)], [['page-over-budget'], ['split 1 page into 3 parts']],
      'buildOutputs: the pages\' diagnostics after the model\'s; the log line');
    ok(built.log.length === 2 && /^search: full \(\d+(\.\d+)? MB of index projected\)$/.test(built.log[1]),
      `buildOutputs: the search level auto chose, after the split line: ${built.log.join(' | ')}`);

    // part slugs: an entity named index, a name twice in one group (from two folders: the second's anchor takes its
    // folder, dup-b, as same-named copies do), unique ones; an anchor that ends in -<digits> takes its kind (slugger)
    const slugs = write(path.join(out, 'split-slugs'), {
      'u.f90': 'module u\ncontains\n  subroutine index()\n  end subroutine index\n  subroutine other()\n  end subroutine other\nend module u\n',
      'a/x.f90': 'subroutine dup()\nend subroutine dup\n',
      'b/x.f90': 'subroutine dup()\nend subroutine dup\n',
    });
    const s = buildPages(await extract({ root: slugs }), { baseUrl: '/docs/m', split: { maxBytes: 600 } });
    eq(s.pages.map((p) => p.path), ['index.mdx', 'u/index.mdx', 'u/subroutine-index.mdx', 'u/other.mdx', 'x/index.mdx',
      'x/dup.mdx', 'x/dup-b.mdx'], 'part slugs: index takes its kind, the second dup its folder, never -<digits>');
    eq(s.pages.filter((p) => /\/(?!index\.mdx)[^/]+$/.test(p.path)).map((p) => p.url).filter((u) => /-\d+$/.test(u)), [],
      'no part URL ends in -<number>');
    eq(rowsOf(page(s, 'x/index.mdx')).map((row) => [row.id, row.href]), [['dup', '/docs/m/x/dup#dup'],
      ['dup-b', '/docs/m/x/dup-b#dup-b']], 'the group\'s index: its rows under Procedures');
    ok(page(s, 'x/index.mdx').includes('\n## Procedures\n\n<FortranIndex>\n'), 'a group\'s table is under a Procedures heading');
    ok(!page(s, 'x/dup.mdx').includes('\n## '), 'a group\'s part has no section heading, as the group\'s page has none');
    eq(frontOf(page(s, 'x/dup-b.mdx')).slice(0, 2), ['title: "x: dup · b"', 'description: "The external procedure dup · b"'],
      'a part of a group is described by its procedures, a copy of a shared name with its folder');
    eq(dangling(s.pages), [], 'every link lands');
  }

  // ---- a page of one entity over the budget stays whole, and page-over-budget says so, as for a part of one entity
  {
    const long = Array.from({ length: 300 }, (_, k) => `  !> Line ${k} of a long account of what big does, word after word.`);
    const dir = write(path.join(out, 'split-one'), { 'm.f90': ['module m', '  !! A module of one procedure.', 'contains',
      ...long, '  subroutine big()', '  end subroutine big', 'end module m', ''].join('\n') });
    const one = await extract({ root: dir });
    const r = buildPages(one, { baseUrl: '/docs/m', split: { maxBytes: 8000 } });
    const page = r.pages.find((p) => p.path === 'm.mdx');
    eq([r.pages.map((p) => p.path), r.split, r.metas.map((m) => m.path)], [['index.mdx', 'm.mdx'],
      { pages: 0, parts: 0, passes: 1 }, ['meta.json']], 'a unit page over the budget that holds one entity stays whole');
    eq(r.diagnostics, [{ code: 'page-over-budget', severity: 'info', file: 'm.f90', line: one.entities['module:m/procedure:big'].line,
      message: `m.mdx is ${bytes(page.mdx).toLocaleString('en-GB')} bytes of MDX, over the page budget of 8,000: it holds one `
        + 'entity, big, which is never split' }], 'and is reported as a part of one entity is: its entity, its page and its size');
    const built = await buildOutputs({ root: dir, out: 'api', baseUrl: '/docs/m', split: { maxBytes: 8000 } });
    eq([built.diagnostics.map((d) => d.code), built.log.filter((l) => !l.startsWith('search: '))], [['page-over-budget'], []],
      'buildOutputs: the note, and no split to log');
  }

  // ---- the Summary column: kept up to 2,000 entities, left out over; summaries as plain text, escaped
  {
    const params = (n) => ['module big', ...Array.from({ length: n }, (_, k) => `  integer, parameter :: c${String(k).padStart(4, '0')} = ${k}`),
      'end module big', ''].join('\n');
    const rows = async (n) => {
      const dir = write(path.join(out, `split-${n}`), { 'big.f90': params(n) });
      const r = buildPages(await extract({ root: dir }), { baseUrl: '/docs/m' });
      return { r, index: page(r, 'big/index.mdx') };
    };
    const at = await rows(SUMMARY_LIMIT);
    const over = await rows(SUMMARY_LIMIT + 1);
    ok(at.index.includes('| Name | Kind | Summary |') && rowsOf(at.index).length === 2000, '2,000 entities: a Summary column');
    ok(over.index.includes('| Name | Kind |\n| --- | --- |\n| <span id="c0000" />[`c0000`](/docs/m/big/c0000#c0000) | parameter |\n')
      && !over.index.includes('Summary') && rowsOf(over.index).length === 2001, '2,001: no Summary column');
    ok(over.r.split.pages === 1 && over.r.pages.every((p) => bytes(p.mdx) <= MAX_BYTES), 'split at the default budget, 256 KiB');

    const dir = write(path.join(out, 'split-summaries'), {
      'e.f90': ['module e', 'contains',
        '  !> Pipes | and a < b and {braces} and *stars* and `code`, which a table keeps in its cell.', '  !>',
        '  !> A second paragraph, which is not the summary.', '  subroutine zero()', '  end subroutine zero',
        '  !> Second.', '  subroutine two()', '  end subroutine two', 'end module e', ''].join('\n'),
    });
    const r = buildPages(await extract({ root: dir }), { baseUrl: '/docs/m', split: { maxBytes: 600 } });
    summaryPage = page(r, 'e/index.mdx');
    eq(summaryPage.split('\n').filter((l) => l.startsWith('| <span')), [
      '| <span id="zero" />[`zero`](/docs/m/e/zero#zero) | subroutine | Pipes \\| and a &lt; b and \\{braces\\} and stars and code, '
        + 'which a table keeps in its cell. |',
      '| <span id="two" />[`two`](/docs/m/e/two#two) | subroutine | Second. |',
    ], 'a summary as plain text, its first paragraph, escaped for a table\'s cell');
  }

  // ---- an index page and a part page compile with @mdx-js/mdx and remark-gfm; the ids in table cells survive
  let mdx = null;
  let gfm = null;
  try {
    mdx = await import('@mdx-js/mdx');
    gfm = (await import('remark-gfm')).default;
  } catch {
    console.log('split MDX checks skipped: @mdx-js/mdx or remark-gfm is not installed');
  }
  if (mdx && gfm) {
    const index = page(split, 'solver_kernels/index.mdx');
    const part = split.pages.find((p) => p.path.startsWith('solver_kernels/') && p.path !== 'solver_kernels/index.mdx');
    const errors = [];
    for (const text of [index, part.mdx, summaryPage]) {
      try {
        await mdx.compile(bodyOf(text), { remarkPlugins: [gfm] });
      } catch (e) {
        errors.push(e.message);
      }
    }
    eq(errors, [], 'an index page and a part page compile');
    const nodes = (n, test, acc = []) => {
      if (test(n)) acc.push(n);
      for (const c of n.children ?? []) nodes(c, test, acc);
      return acc;
    };
    for (const text of [index, summaryPage]) {
      const tree = mdx.createProcessor({ remarkPlugins: [gfm] }).parse(bodyOf(text));
      const tables = nodes(tree, (n) => n.type === 'mdxJsxFlowElement' && n.name === 'FortranIndex')
        .map((el) => nodes(el, (n) => n.type === 'table')[0]);
      const cells = tables.flatMap((t) => t?.children.slice(1) ?? []).map((row) => row.children);
      ok(tables.length === [...text.matchAll(/^## /gm)].length && tables.every(Boolean) && cells.every((c) => c.length === 3),
        'each FortranIndex holds a table, three cells a row');
      const ids = cells.map((c) => nodes(c[0], (n) => n.type === 'mdxJsxTextElement' && n.name === 'span')[0]
        ?.attributes.find((a) => a.name === 'id')?.value);
      eq(ids, rowsOf(text).map((row) => row.id), 'each first cell holds the span with the old anchor as its id');
      eq(cells.map((c) => nodes(c[0], (n) => n.type === 'link')[0]?.url), rowsOf(text).map((row) => row.href),
        'and the link to the part');
    }
    const cell = nodes(mdx.createProcessor({ remarkPlugins: [gfm] }).parse(bodyOf(summaryPage)), (n) => n.type === 'tableCell')
      .filter((c, k) => k % 3 === 2)[1];
    eq(nodes(cell, (n) => n.type === 'text').map((n) => n.value).join(''),
      'Pipes | and a < b and {braces} and stars and code, which a table keeps in its cell.', 'a summary reads back as written');
  }

  // ---- generate: over a folder holding the whole page, a whole page again over the split one; the command line
  {
    const dir = path.join(out, 'split-generate');
    fs.rmSync(dir, { recursive: true, force: true });
    const run = (split) => generate({ root, sources: ['examples/modern/src'], cpp: { macros: { _OPENMP: 1, USE_MPI: 1 } },
      out: dir, baseUrl: '/docs/m', split });
    const a = await run(false);
    // the log's lines besides the search level's
    const splitLog = (r) => r.log.filter((l) => !l.startsWith('search: '));
    ok(fs.existsSync(path.join(dir, 'solver_kernels.mdx')) && splitLog(a).length === 0, 'whole: solver_kernels.mdx');
    const b = await run({ maxBytes: max });
    const parts = b.written.filter((f) => f.startsWith('solver_kernels/'));
    ok(!fs.existsSync(path.join(dir, 'solver_kernels.mdx')) && b.removed.includes('solver_kernels.mdx')
      && fs.existsSync(path.join(dir, 'solver_kernels/index.mdx')) && fs.existsSync(path.join(dir, 'solver_kernels/meta.json')),
    'split over the whole page: the old page is removed, the folder written');
    eq(splitLog(b), [`split 1 page into ${parts.length - 2} parts`], 'generate logs the split');
    const manifest = JSON.parse(fs.readFileSync(path.join(dir, '.fumadocs-fortran.json'), 'utf8')).files;
    ok(manifest.includes('solver_kernels/index.mdx') && manifest.includes('solver_kernels/meta.json')
      && !manifest.includes('solver_kernels.mdx'), 'the manifest lists the folder\'s files, not the old page');
    const urls = (d) => {
      const list = [];
      const visit = (rel) => {
        for (const e of fs.readdirSync(path.join(d, rel), { withFileTypes: true })) {
          const sub = rel ? `${rel}/${e.name}` : e.name;
          if (e.isDirectory()) visit(sub);
          else if (sub.endsWith('.mdx')) list.push(sub.slice(0, -4).replace(/(?:^|\/)index$/, ''));
        }
      };
      visit('');
      return list;
    };
    eq(urls(dir).filter((u, k, all) => all.indexOf(u) !== k), [], 'no two files for one URL');
    // the anchors of the whole run, all found in the split run
    const wholeDir = path.join(out, 'split-generate-whole');
    fs.rmSync(wholeDir, { recursive: true, force: true });
    await generate({ root, sources: ['examples/modern/src'], cpp: { macros: { _OPENMP: 1, USE_MPI: 1 } }, out: wholeDir,
      baseUrl: '/docs/m', split: false });
    const io = () => {
      const o = { text: '', err: '' };
      return { o, io: { cwd: out, stdout: { write: (s) => { o.text += s; } }, stderr: { write: (s) => { o.err += s; } } } };
    };
    const good = io();
    eq([compareMain([wholeDir, dir], good.io), good.o.err], [0, ''], `compare-anchors finds every anchor: ${good.o.text.trim()}`);
    ok(/^compare-anchors: all \d+ anchors of 7 pages found\n$/.test(good.o.text), 'and says so');
    // a whole page again: the folder goes, files and all
    const c = await run(false);
    ok(fs.existsSync(path.join(dir, 'solver_kernels.mdx')) && !fs.existsSync(path.join(dir, 'solver_kernels'))
      && c.removed.includes('solver_kernels/index.mdx'), 'whole again: the split page\'s folder is removed');

    // compare-anchors: what it reports
    const broken = path.join(out, 'split-generate-broken');
    fs.rmSync(broken, { recursive: true, force: true });
    await generate({ root, sources: ['examples/modern/src'], cpp: { macros: { _OPENMP: 1, USE_MPI: 1 } }, out: broken,
      baseUrl: '/docs/m', split: { maxBytes: max } });
    const idx = path.join(broken, 'solver_kernels/index.mdx');
    fs.writeFileSync(idx, fs.readFileSync(idx, 'utf8').replace('<span id="dense_matrix" />', ''));
    const firstPart = fs.readdirSync(path.join(broken, 'solver_kernels')).find((f) => f !== 'index.mdx' && f.endsWith('.mdx')
      && fs.readFileSync(path.join(broken, 'solver_kernels', f), 'utf8').includes('[#color]'));
    const partFile = path.join(broken, 'solver_kernels', firstPart);
    fs.writeFileSync(partFile, fs.readFileSync(partFile, 'utf8').replace('[#color]', '[#colour]'));
    const bad = io();
    eq(compareMain([wholeDir, broken], bad.io), 1, 'compare-anchors: exit 1 when an anchor is missing');
    eq(bad.o.text.split('\n').filter((l) => l && !l.startsWith('compare-anchors:')), [
      'solver_kernels#dense_matrix: no such anchor on the split folder\'s page',
      `solver_kernels#color: its row links to /docs/m/solver_kernels/${firstPart.slice(0, -4)}#color, which has no heading color`,
    ], 'it names the anchor missing from the index, and the row whose part lacks the heading');
    const usage = io();
    eq([compareMain([wholeDir], usage.io), usage.o.err.split('\n')[0]], [2, 'compare-anchors: two folders are needed'],
      'compare-anchors: two folders are needed');
    const none = io();
    eq([compareMain([wholeDir, 'nowhere'], none.io), none.o.err], [2, 'compare-anchors: no folder nowhere\n'], 'and folders');
    eq([...pageAnchors('---\nt: 1\n---\n## Types\n\n```f90\n## not a heading\n```\n- ```f90\n  a\n  ```\n## Types\n'
      + '### x [#x]\n<span id="y" />\n').anchors], ['types', 'types-1', 'x', 'y'], 'anchors: headings\' slugs as fumadocs makes them, explicit ones, ids; not in code');
    eq(compareAnchors(readPages(wholeDir), readPages(wholeDir)).problems, [], 'a folder against itself');

    // the command line: --split 16k
    const cli = path.join(out, 'split-cli');
    fs.rmSync(cli, { recursive: true, force: true });
    const ran = spawnSync(process.execPath, [path.join(root, 'bin/fumadocs-fortran.js'), 'generate', 'examples/modern/src',
      '-D_OPENMP', '-DUSE_MPI', '--split', '16k', '--base-url', '/docs/m', '-o', cli], { cwd: root, encoding: 'utf8' });
    ok(ran.status === 0 && fs.existsSync(path.join(cli, 'solver_kernels/index.mdx'))
      && !fs.existsSync(path.join(cli, 'solver_kernels.mdx')), `generate --split 16k splits solver_kernels: ${ran.stderr}`);
    const none2 = path.join(out, 'split-cli-none');
    const ran2 = spawnSync(process.execPath, [path.join(root, 'bin/fumadocs-fortran.js'), 'generate', 'examples/modern/src',
      '-D_OPENMP', '-DUSE_MPI', '--split', 'none', '--base-url', '/docs/m', '-o', none2], { cwd: root, encoding: 'utf8' });
    ok(ran2.status === 0 && fs.existsSync(path.join(none2, 'solver_kernels.mdx')), `generate --split none: ${ran2.stderr}`);
  }
}
