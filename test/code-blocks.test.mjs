// Many Fortran code blocks: what fumadocs-fortran adds to fumadocs' code blocks keeps nothing per block or per page.
// The grammars are the same objects on every call, so Shiki, which registers a language by its name, registers them
// once; the code links' index of names is built once for a list of inventories, however many blocks use it; and,
// where fumadocs-core, fumadocs-mdx and MDX can be imported, compiling a page of many blocks again and again with
// withFortran and codeLinks holds no more heap after each page. next dev's own memory on such pages (React's
// development stacks, one per element) is the Large references guide's to settle, not this file's.
import fs from 'node:fs';
import path from 'node:path';
import v8 from 'node:v8';
import vm from 'node:vm';
import { fortranRehypeCode, getFortranLanguages, transformerFortranLinks } from '../shiki/index.js';

const optional = async (spec) => {
  try {
    return await import(spec);
  } catch {
    return null;
  }
};

// a block of free-form code: a procedure with a loop, a directive, a library call and a module's names
const block = (i) => `subroutine step_${i}(n, a, b, c)
  use solver_kernels, only: solve_tridiag
  integer, intent(in) :: n
  real(8), intent(inout) :: a(n, n), b(n, n), c(n, n)
  integer :: k
  !$omp parallel do
  do k = 1, n
    c(k, k) = a(k, k) + b(k, k) * ${i}.0d0
  end do
  call dgemm('N', 'N', n, n, n, 1.0d0, a, n, b, n, 0.0d0, c, n)
  call solve_tridiag(n, a, c)
end subroutine step_${i}`;

// Shiki's hast of a block, as the links' transformer gets it: a line, a token
const hastOf = (code) => ({
  type: 'element', tagName: 'code', properties: {},
  children: code.split('\n').map((text) => ({
    type: 'element', tagName: 'span', properties: { className: ['line'] },
    children: [{ type: 'element', tagName: 'span', properties: {}, children: [{ type: 'text', value: text }] }],
  })),
});

export default async function ({ ok, eq, out }) {
  // ---------------------------------------------------------------- the grammars: the same objects on every call
  const same = (a, b) => a.length === b.length && a.every((lang, i) => lang === b[i]);
  ok(same(getFortranLanguages(), getFortranLanguages()), 'the grammars are the same objects on every call');
  ok(same(getFortranLanguages({ fixedLineLength: 132 }), getFortranLanguages({ fixedLineLength: 132 })),
    'a fixed-form grammar of another column limit is made once');
  ok(same(getFortranLanguages({ fixedLineLength: false }), getFortranLanguages({ fixedLineLength: false })),
    'a fixed-form grammar without a column limit is made once');
  const langs = (options) => fortranRehypeCode({ langs: ['js'] }, options).langs;
  ok(same(langs(), langs()), "fortranRehypeCode gives rehypeCode the same grammars on every call");

  // ---------------------------------------------------------------- the code links: one index for many blocks
  let reads = 0;
  const entities = [
    { ref: 'solver_kernels', name: 'solver_kernels', kind: 'module', url: '/docs/api/solver_kernels' },
    { ref: 'solver_kernels::solve_tridiag', name: 'solve_tridiag', kind: 'subroutine', url: '/docs/api/solver_kernels#solve_tridiag' },
  ];
  let inventory = { get entities() { reads++; return entities; } };
  const links = transformerFortranLinks({ inventories: () => [inventory] });
  const context = { options: { lang: 'f90' }, addClassToHast: (node, c) => { node.properties.className = [c]; } };
  const hrefs = [];
  const BLOCKS = 200;
  for (let i = 0; i < BLOCKS; i++) {
    const node = hastOf(block(i));
    links.code.call(context, node);
    if (i === 0) {
      const walk = (n) => (n.tagName === 'a' ? [n.properties.href] : (n.children ?? []).flatMap(walk));
      hrefs.push(...walk(node));
    }
  }
  const tridiag = '/docs/api/solver_kernels#solve_tridiag';
  eq(hrefs, ['/docs/api/solver_kernels', tridiag, tridiag], "a block links the inventory's names");
  eq(reads, 1, `the links' index is built once for ${BLOCKS} blocks`);
  // Highlights takes a fence's language in any letter case; a C in column 1 is a comment in fixed form alone
  const linked = ['F90', 'F77'].map((lang) => {
    const node = hastOf('      call solve_tridiag(n)\nC = solve_tridiag(n)');
    links.code.call({ ...context, options: { lang } }, node);
    return node.children.map((line) => JSON.stringify(line).includes(tridiag));
  });
  eq(linked, [[true, true], [true, false]], 'blocks whose language is in capitals link too, in the form it names');
  inventory = { get entities() { reads++; return entities; } };
  links.code.call(context, hastOf(block(0)));
  eq(reads, 2, 'and again for an inventory read again');

  // ---------------------------------------------------------------- a page of many blocks, compiled again and again
  const mdx = await optional('../fumadocs/mdx.js');
  const preset = await optional('fumadocs-mdx/config');
  const compiler = await optional('@mdx-js/mdx');
  if (!mdx || !preset || !compiler) {
    console.log('code-block heap checks skipped: fumadocs-core, fumadocs-mdx or @mdx-js/mdx is not installed');
    return;
  }
  v8.setFlagsFromString('--expose-gc');
  const gc = vm.runInNewContext('gc');
  const api = path.join(out, 'code-blocks-api');
  fs.mkdirSync(api, { recursive: true });
  const options = await preset.applyMdxPreset(mdx.withFortran({ codeLinks: true, api }))('runtime');
  const page = Array.from({ length: 60 }, (_, i) => `## step_${i}\n\n\`\`\`f90 lineNumbers=${i * 12 + 1}\n${block(i)}\n\`\`\``)
    .join('\n\n');
  const compile = async () => String(await compiler.compile({ value: page, path: 'page.mdx' }, options));
  const heap = () => {
    gc();
    gc();
    return process.memoryUsage().heapUsed / 2 ** 20;
  };
  const first = await compile();
  // each block's call of dgemm links to its page in the HPC registry
  eq(first.split('group__gemm').length - 1, 60, 'the page compiles, with a link on each block\'s dgemm');
  await compile();
  const before = heap();
  for (let i = 0; i < 10; i++) await compile();
  const grown = heap() - before;
  console.log(`  a page of 60 Fortran blocks compiled 10 more times: the heap grew ${grown.toFixed(1)} MB`);
  ok(grown < 4, `compiling a page of 60 Fortran blocks 10 more times grew the heap by ${grown.toFixed(1)} MB, over 4 MB`);
}
