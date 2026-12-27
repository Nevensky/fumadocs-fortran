// transformerFortranLinks() on Shiki's codeToHast, and withFortran's codeLinks: the names a site's own Fortran code
// blocks use link to their entities (a reference's inventory) and to library routines (the HPC registry), a project's
// name winning over a library's; names in comments, strings and directives stay plain. Through fumadocs' rehypeCode
// as well, where fumadocs-core is installed.
import fs from 'node:fs';
import path from 'node:path';
import { transformerFortranLinks, transformerFortranNotation, transformerFortranDirectives } from '../../shiki/index.js';
import { composeMdx, remarkFortranCodeLinks } from '../../fumadocs/compose.js';
import { findLink, readInventory } from '../../remark/inventory.js';
import { highlighter } from './helpers.mjs';

const textOf = (n) => (n.type === 'text' ? n.value : (n.children ?? []).map(textOf).join(''));
const classes = (n) => [n.properties?.class ?? []].flat().join(' ').split(/\s+/).filter(Boolean);
/** The links of a tree, in order: [text, href]. */
const linksOf = (node, out = []) => {
  if (node.tagName === 'a') out.push([textOf(node), node.properties.href]);
  else for (const child of node.children ?? []) linksOf(child, out);
  return out;
};
const anchors = (node, out = []) => {
  if (node.tagName === 'a') out.push(node);
  else for (const child of node.children ?? []) anchors(child, out);
  return out;
};

const entity = (ref, kind, url) => ({ ref, kind, name: ref.split(/::|%/).pop(), url, file: 'x.mdx', anchor: '' });
const API = '/docs/api';
// a reference with a project dgemm (a BLAS of its own), which shadows BLAS's
const INVENTORY = {
  version: 1,
  aliases: {},
  entities: [
    entity('linalg', 'module', `${API}/linalg`),
    entity('linalg::solve', 'subroutine', `${API}/linalg#solve`),
    entity('linalg::dense_matrix', 'type', `${API}/linalg#dense_matrix`),
    entity('linalg::dense_matrix%norm', 'binding', `${API}/linalg#dense_matrix`),
    entity('linalg::dense_matrix%rows', 'component', `${API}/linalg#dense_matrix`),
    entity('kinds::dp', 'variable', `${API}/kinds#dp`),
    entity('kinds::value', 'variable', `${API}/kinds#value`),
    entity('blas_shim::dgemm', 'subroutine', `${API}/blas_shim#dgemm`),
    entity('demo', 'program', `${API}/demo`),
  ],
};
// a stand-in for the registry: two routines and a function, as the registry's lookup gives them
const LIBRARY = {
  dgemm: { href: 'https://lib.test/dgemm', title: 'subroutine dgemm (BLAS)' },
  dgesv: { href: 'https://lib.test/dgesv', title: 'subroutine dgesv (LAPACK)' },
  ddot: { href: 'https://lib.test/ddot', title: 'function ddot (BLAS)', fn: true },
};

export default async function ({ ok, eq, out }) {
  const hl = await highlighter('js');
  const asked = [];
  const routines = (name, { call }) => {
    asked.push([name, call]);
    const hit = LIBRARY[name];
    return hit && !(call && hit.fn) ? { href: hit.href, title: hit.title } : null;
  };
  const render = (code, lang = 'fortran', options = { inventories: [INVENTORY], routines }, extra = []) => {
    // as fumadocs does, the code block's final newline is not a line
    const root = hl.codeToHast(code.replace(/\n$/, ''), {
      lang, themes: { light: 'github-light', dark: 'github-dark' }, defaultColor: false,
      transformers: [...extra, transformerFortranLinks(options)],
    });
    const lines = root.children[0].children[0].children.filter((c) => c.type === 'element');
    return { root, lines, text: lines.map(textOf).join('\n'), links: lines.map((l) => linksOf(l)) };
  };

  // ---- project names, and a library routine
  {
    const code = [
      'use linalg, only: solve, dense_matrix',
      'type(dense_matrix) :: a',
      'real(dp) :: x = 1.0_dp, y = 2.5d0',
      'call solve(a, b)',
      'call dgesv(n, 1, a, n, ipiv, b, n, info)',
      'end subroutine solve',
    ].join('\n');
    const r = render(code);
    eq(r.text, code, 'the code is unchanged');
    eq(r.links, [
      [['linalg', `${API}/linalg`], ['solve', `${API}/linalg#solve`], ['dense_matrix', `${API}/linalg#dense_matrix`]],
      [['dense_matrix', `${API}/linalg#dense_matrix`]],
      [['dp', `${API}/kinds#dp`], ['dp', `${API}/kinds#dp`]],
      [['solve', `${API}/linalg#solve`]],
      [['dgesv', 'https://lib.test/dgesv']],
      [['solve', `${API}/linalg#solve`]],
    ], "a project's names (a module, a subroutine, a type, a kind, a number's kind) and a library routine link");
    const [solve] = anchors(r.lines[3]);
    eq([solve.properties.title, classes(solve)], ['subroutine linalg::solve', ['fdf-code-link']],
      "a project's link: its title is the entity's kind and reference, its class fdf-code-link");
    eq(anchors(r.lines[4])[0].properties.title, 'subroutine dgesv (LAPACK)', "a library routine's link has the title it is given");
    ok(solve.children.every((c) => c.tagName === 'span' && /--shiki-light:/.test(c.properties.style ?? '')),
      'the link holds the name\'s tokens, which keep their colours');
  }

  // ---- the shadowing dgemm: the project's own dgemm wins over BLAS's; without it, BLAS's
  {
    const code = "call dgemm('N', 'N', m, n, k, 1.0d0, a, m, b, k, 0.0d0, c, m)";
    eq(render(code).links, [[['dgemm', `${API}/blas_shim#dgemm`]]], "a project's dgemm links to the project's page");
    const other = { ...INVENTORY, entities: INVENTORY.entities.filter((e) => e.name !== 'dgemm') };
    eq(render(code, 'fortran', { inventories: [other], routines }).links, [[['dgemm', 'https://lib.test/dgemm']]],
      "without one, BLAS's dgemm");
  }

  // ---- what the library is asked: whether a CALL statement names it; a function a CALL names does not link
  {
    asked.length = 0;
    const r = render('x = ddot(n, u, 1, v, 1)\ncall ddot(n)\ncall &\n  dgesv(n)\n');
    eq(r.links, [[['ddot', 'https://lib.test/ddot']], [], [], [['dgesv', 'https://lib.test/dgesv']]],
      'a function reference links; a CALL of a function does not; a CALL continued on the next line is a CALL');
    eq(asked.filter(([n]) => n !== 'x' && n !== 'n' && n !== 'u' && n !== 'v'),
      [['ddot', false], ['ddot', true], ['dgesv', true]], 'the library is asked with call: true for a CALL');
  }

  // ---- left alone: comments, strings, directives, preprocessor and fypp lines
  {
    const code = [
      '! call solve(a, b) and dgemm',
      'x = 1 ! solve dgemm',
      "print *, 'solve dgemm', \"dgesv\", 'it''s solve'",
      "print *, 'continued &",
      "    &solve dgemm'",
      '!$omp parallel do private(solve)',
      '!$acc routine(dgemm)',
      '#define solve dgemm',
      '#:for k in solve',
      '$:solve(1)',
      'call ${solve}$(a)',
      '!!$ call solve(a)',
    ].join('\n');
    const r = render(code);
    eq(r.links.flat(), [], 'no name links in comments, strings (continued too), directives, cpp and fypp lines');
    eq(r.text, code, 'and the code is unchanged');
  }

  // ---- left alone in code: keywords, members, local names, keyword arguments, a program; a conditional line is code
  {
    const r = render([
      'integer, value :: n',
      'x = a%solve(b) + norm(a) + rows',
      'call solve(a, b, solve=x, info=info)',
      'use linalg, only: my_solve => solve',
      'procedure(), pointer :: p => null()',
      'program demo',
      '!$ call solve(a, b)',
      'if (x .eq. 1.0) call solve(a, b)',
      "z = z'ff' + b'01' + o'7'",
    ].join('\n'));
    eq(r.links, [
      [],
      [],
      [['solve', `${API}/linalg#solve`]],
      [['linalg', `${API}/linalg`], ['solve', `${API}/linalg#solve`]],
      [],
      [],
      [['solve', `${API}/linalg#solve`]],
      [['solve', `${API}/linalg#solve`]],
      [],
    ], 'keywords (value), a name after %, a binding or component named alone, a keyword argument, a name before =>, a '
      + 'program, BOZ literals: plain; a conditional line (!$) and code after .eq. link');
  }

  // ---- fixed form: comment lines, a string continued, the columns after 72; any case
  {
    const code = [
      '      PROGRAM T',
      'C     CALL SOLVE(A, B)',
      '*     CALL DGEMM',
      '      CALL SOLVE(A, B)',
      "      PRINT *, 'ABC",
      "     &SOLVE'",
      // SOLVE in columns 76 to 80, where sequence numbers go
      `${'      CALL DGESV(N,'.padEnd(75)}SOLVE`,
      '     &  NRHS)',
    ].join('\n');
    const r = render(code, 'f77');
    eq(r.links, [[], [], [], [['SOLVE', `${API}/linalg#solve`]], [], [], [['DGESV', 'https://lib.test/dgesv']], []],
      'fixed form: comment lines, a string continued with column 6 and the text after column 72 stay plain');
    const wide = render(code, 'f77', { inventories: [INVENTORY], routines, fixedLineLength: 132 });
    eq(wide.links[6], [['DGESV', 'https://lib.test/dgesv'], ['SOLVE', `${API}/linalg#solve`]],
      'with fixedLineLength 132, a name after column 72 links');
  }

  // ---- with the other transformers: notations and directive lines
  {
    const r = render('call solve(a, b) ! [!code highlight]\n! [!code word:solve]\nx = solve\n!$omp parallel\n', 'fortran',
      undefined, [transformerFortranNotation(), transformerFortranDirectives()]);
    eq(r.text, 'call solve(a, b)\nx = solve\n!$omp parallel', 'the notations are removed');
    eq(r.links, [[['solve', `${API}/linalg#solve`]], [['solve', `${API}/linalg#solve`]], []], 'names link after notations');
    ok(classes(r.lines[0]).includes('highlighted'), 'the highlighted line keeps its class');
    ok(anchors(r.lines[1])[0].children.some((c) => classes(c).includes('highlighted-word')),
      'a highlighted word that links keeps its class inside the link');
  }

  // ---- the inventories: the first that has a name wins; a manifest; read again when the list changes
  {
    const v2 = { entities: [entity('linalg::solve', 'subroutine', '/docs/v2/linalg#solve')] };
    eq(render('call solve(a)', 'fortran', { inventories: [v2, INVENTORY] }).links, [[['solve', '/docs/v2/linalg#solve']]],
      'the first inventory that has the name wins');
    eq(render('call solve(a)', 'fortran', { inventories: [{ generator: 'fumadocs-fortran', inventory: INVENTORY }] }).links,
      [[['solve', `${API}/linalg#solve`]]], 'a manifest stands for its inventory');
    let current = [INVENTORY];
    const links = transformerFortranLinks({ inventories: () => current });
    const run = () => linksOf(hl.codeToHast('call solve(a)', { lang: 'f90', theme: 'github-light', transformers: [links] }));
    const before = run();
    current = [v2];
    eq([before, run()], [[['solve', `${API}/linalg#solve`]], [['solve', '/docs/v2/linalg#solve']]],
      'inventories as a function: asked again for each block');
    eq(render('call solve(a)', 'fortran', {}).links, [[]], 'no inventories, no routines: nothing links');
  }

  // ---- entities of one name: FORD's order of kinds, as remarkFortran's [[name]] takes them, ties in inventory order
  {
    const ranked = { entities: [
      entity('kinds::norm', 'variable', `${API}/kinds#norm`),
      entity('norm', 'module', `${API}/norm`),
      entity('linalg::dense', 'variable', `${API}/linalg#dense`),
      entity('linalg::dense', 'type', `${API}/linalg#dense-type`),
      entity('a::twice', 'function', `${API}/a#twice`),
      entity('b::twice', 'subroutine', `${API}/b#twice`),
    ] };
    eq(render('y = norm(dense) + twice(x)', 'fortran', { inventories: [ranked] }).links,
      [[['norm', `${API}/norm`], ['dense', `${API}/linalg#dense-type`], ['twice', `${API}/a#twice`]]],
      'a module before a variable and a type before a variable, though later in the inventory; of one rank, the first');
    // every pair of the kinds that link, in both orders: the code link is the entity remarkFortran's [[name]] finds
    const kinds = ['module', 'submodule', 'type', 'interface', 'absinterface', 'subroutine', 'function', 'procedure',
      'variable', 'parameter', 'enum', 'enumerator'];
    const entities = [];
    const names = [];
    for (const a of kinds) {
      for (const b of kinds) {
        if (a === b) continue;
        const name = `x_${a}_${b}`;
        names.push(name);
        for (const k of [a, b]) entities.push(entity(k === 'module' ? name : `m_${k}::${name}`, k, `/u/${name}/${k}`));
      }
    }
    const folder = path.join(out, 'shiki-rank');
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, '.fumadocs-fortran.json'),
      JSON.stringify({ generator: 'fumadocs-fortran', inventory: { version: 1, aliases: {}, entities } }));
    const inventory = readInventory(folder);
    const want = names.map((name) => [[name, findLink(inventory, { name })?.url]]);
    eq(render(names.map((n) => `y = ${n}`).join('\n'), 'fortran', { inventories: [{ entities }] }).links
      .map((line) => line.filter(([text]) => text !== 'y')), want,
      "each pair of linked kinds, in either order: the entity remarkFortran's [[name]] takes");
  }

  // ---- other languages, and the options
  {
    await hl.loadLanguage('python');
    const py = hl.codeToHast('solve(a)\n', { lang: 'python', theme: 'github-light', transformers: [transformerFortranLinks({ inventories: [INVENTORY] })] });
    eq(linksOf(py), [], 'other languages are left alone');
    const thrown = (options) => {
      try {
        transformerFortranLinks(options);
        return '';
      } catch (e) {
        return `${e.name}: ${e.message}`;
      }
    };
    eq([thrown({ inventories: 'api' }), thrown({ routines: {} }), thrown({ fixedLineLength: 0 })], [
      'TypeError: transformerFortranLinks: inventories must be a list of inventories, or a function that returns one',
      'TypeError: transformerFortranLinks: routines must be a function of a name',
      'TypeError: fixedLineLength must be a positive integer or false, not 0',
    ], 'options that are not of their kind');
  }

  // ---------------------------------------------------------------- withFortran({ api, codeLinks: true })
  const dir = path.join(out, 'links');
  fs.rmSync(dir, { recursive: true, force: true });
  const api = path.join(dir, 'api');
  fs.mkdirSync(api, { recursive: true });
  const manifest = path.join(api, '.fumadocs-fortran.json');
  const writeManifest = (inventory) => fs.writeFileSync(manifest, `${JSON.stringify({
    generator: 'fumadocs-fortran', version: '0.9.0', baseUrl: API, files: [], inventory,
  }, null, 2)}\n`);
  writeManifest(INVENTORY);
  const notation = { name: 'fumadocs-notation' };
  const remarkStructure = function remarkStructure() {};
  const plugins = { remarkStructure, rehypeCodeDefaultOptions: { engine: 'js', transformers: [notation] } };
  {
    const o = composeMdx({ api, codeLinks: true }, plugins);
    const transformers = o.rehypeCodeOptions.transformers;
    eq(transformers.map((t) => t.name),
      ['fumadocs-notation', 'fumadocs-fortran:notation', 'fumadocs-fortran:directives', 'fumadocs-fortran:links'],
      "codeLinks: the links' transformer after fumadocs' and the Fortran ones");
    const list = o.remarkPlugins([remarkStructure]);
    ok(list.some((e) => Array.isArray(e) && e[0] === remarkFortranCodeLinks && e[1].api[0] === path.resolve(api)),
      'and its remark plugin, with the api folders');
    ok(!composeMdx({ api }, plugins).rehypeCodeOptions.transformers.some((t) => t.name === 'fumadocs-fortran:links'),
      'without codeLinks, no links');

    // a page with Fortran code: the plugin loads the registry and makes the page depend on the manifest
    const deps = [];
    const page = (children) => remarkFortranCodeLinks({ api: [path.resolve(api)] })({ type: 'root', children },
      { data: { _compiler: { addDependency: (file) => deps.push(file) } } });
    await page([{ type: 'paragraph', children: [{ type: 'text', value: 'no code' }] }, { type: 'code', lang: 'python', value: 'x' }]);
    eq(deps, [], 'a page without Fortran code depends on no manifest');
    await page([{ type: 'paragraph', children: [{ type: 'inlineCode', value: 'call dgemm(){:fortran}' }] }]);
    await page([{ type: 'code', lang: 'f90', value: 'call dgemm()' }]);
    eq(deps, [path.resolve(manifest), path.resolve(manifest)], 'a page with Fortran code (a block, or inline code) depends on the manifest');
    await page([{ type: 'paragraph', children: [{ type: 'inlineCode', value: 'call dgemm(){:Fortran}' }] }]);
    await page([{ type: 'code', lang: 'F77', value: '      CALL DGEMM()' }]);
    eq(deps.length, 4, 'also where the language has capitals, which Highlights takes');

    const highlight = (options, code) => linksOf(hl.codeToHast(code, {
      lang: 'fortran', theme: 'github-light', transformers: options.rehypeCodeOptions.transformers.slice(1),
    }));
    const code = 'call dgemm(a)\ncall dgesv(n)\nx = ddot(n) + size(a)\ncall ddot(n)\ncall MPI_Allreduce(a)\nt = omp_get_wtime()\n';
    const netlib = /^https:\/\/netlib\.org\/lapack\/explore-html\/.*gesv/;
    const found = highlight(o, code);
    eq(found[0], ['dgemm', `${API}/blas_shim#dgemm`], "withFortran: a project's dgemm links to the project's page");
    ok(netlib.test(found[1]?.[1] ?? ''), `a LAPACK routine links to Netlib's page: ${found[1]?.[1]}`);
    eq(found.slice(2).map(([text]) => text), ['ddot', 'MPI_Allreduce', 'omp_get_wtime'],
      'BLAS, MPI and OpenMP routines link; an intrinsic (size) and a function a CALL names (ddot) do not');
    const titled = anchors(hl.codeToHast('call dgesv(n)', { lang: 'f90', theme: 'github-light', transformers: [o.rehypeCodeOptions.transformers.at(-1)] }));
    eq(titled.map((a) => a.properties.title), ['subroutine dgesv (LAPACK)'], "a library routine's link has its card's title");
    const plain = composeMdx({ codeLinks: true }, plugins);
    eq(highlight(plain, 'call dgemm(a)\ncall solve(a)')[0]?.[0], 'dgemm', "without api, library routines only: BLAS's dgemm");
    ok(!/blas_shim/.test(highlight(plain, 'call dgemm(a)')[0]?.[1] ?? ''), 'at its library page');

    // a reference generated again: the manifest is read again
    writeManifest({ ...INVENTORY, entities: INVENTORY.entities.map((e) => (e.name === 'dgemm' ? { ...e, url: '/docs/v2/blas_shim#dgemm' } : e)) });
    const later = new Date(Date.now() + 5000);
    fs.utimesSync(manifest, later, later);
    eq(highlight(o, 'call dgemm(a)'), [['dgemm', '/docs/v2/blas_shim#dgemm']], 'a manifest that changed is read again');
    writeManifest(INVENTORY);
  }
  {
    const thrown = (options) => {
      try {
        composeMdx(options, plugins);
        return '';
      } catch (e) {
        return `${e.name}: ${e.message}`;
      }
    };
    eq([thrown({ codeLinks: 'yes' }), thrown({ codeLinks: true, preset: 'minimal' }), thrown({ codeLinks: true, rehypeCodeOptions: false })], [
      'TypeError: withFortran: codeLinks must be true or false',
      "TypeError: withFortran: codeLinks needs fumadocs' code blocks, which preset 'minimal' leaves out; add "
        + 'transformerFortranLinks (fumadocs-fortran/shiki) to the transformers of your own rehypeCode instead',
      "TypeError: withFortran: codeLinks needs fumadocs' code blocks, which rehypeCodeOptions: false turns off; add "
        + 'transformerFortranLinks (fumadocs-fortran/shiki) to the transformers of your own rehypeCode instead',
    ], 'codeLinks: not a boolean, and without fumadocs\' code blocks');
    eq(thrown({ codeLinks: false, preset: 'minimal' }), '', 'codeLinks: false asks for nothing');
  }
  // Shiki counts the highlighters alive and warns at ten; fumadocs' own, below, stays
  hl.dispose();

  // ---------------------------------------------------------------- through fumadocs' rehypeCode
  let mdx;
  try {
    mdx = await import('../../fumadocs/mdx.js');
  } catch {
    console.log('  (skipped: fumadocs-core is not installed, for the links through rehypeCode)');
    return;
  }
  const { rehypeCode } = await import('fumadocs-core/mdx-plugins');
  const options = mdx.withFortran({ api, codeLinks: true });
  const block = (lang, value) => ({
    type: 'element', tagName: 'pre', properties: {},
    children: [{ type: 'element', tagName: 'code', properties: { className: [`language-${lang}`] }, children: [{ type: 'text', value }] }],
  });
  const tree = {
    type: 'root',
    children: [block('fortran', 'use linalg\ncall dgemm(a) ! dgemm\n'), block('f77', '      CALL SOLVE(A)\n'), block('python', 'solve(a)\n')],
  };
  await rehypeCode(options.rehypeCodeOptions)(tree, { data: {}, path: 'page.mdx', value: '' });
  eq(tree.children.map((pre) => linksOf(pre)), [
    [['linalg', `${API}/linalg`], ['dgemm', `${API}/blas_shim#dgemm`]],
    [['SOLVE', `${API}/linalg#solve`]],
    [],
  ], "fumadocs' rehypeCode, with withFortran({ api, codeLinks: true }): the names link in Fortran blocks only");
}
