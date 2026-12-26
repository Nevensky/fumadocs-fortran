// Highlighting's recipe for a site on fumadocs 17 that wants the colours of 16 (#shiki-on-17), run as the page prints
// it, on the fumadocs-core of 17: its code blocks are those that fortranRehypeCode gives on the one of 16.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { fortranRehypeCode } from '../../shiki/index.js';
import { fixture, fumadocsCores, pageOf } from './helpers.mjs';

const at = (file) => new URL(`../../${file}`, import.meta.url);

const highlighted = async (...block) => JSON.stringify(await pageOf(...block));

export default async function ({ ok, eq, out }) {
  const [[old], cores] = [await fumadocsCores(), await fumadocsCores(false)];
  if (!old || !cores.length) return console.log('  (skipped: it needs the fumadocs-core of 16 and of 17)');
  const page = fs.readFileSync(at('docs/content/docs/reference/highlighting.mdx'), 'utf8');
  const section = /\[#shiki-on-17\]\n[^]*?(?=\n#+ )/.exec(page)?.[0] ?? '';
  const [shiki, source, links] = [...section.matchAll(/^```ts[^\n]*\n([^]*?)^```$/gm)].map(([, code]) => code);
  // 16.19.5 has no `tokens`, which says how a page holds the block and not what is in it
  const [own, tokens, last] = ["'fumadocs-fortran/shiki'", ", { tokens: 'html' }", 'transformerFortranDirectives()]'];
  const [module, call] = ["'./shiki'", /^mdxOptions: ([^]*),\n$/m];
  const manifest = "'content/docs/api/.fumadocs-fortran.json'";
  ok([own, tokens, last].every((part) => shiki?.includes(part)) && source?.includes(module) && call.test(source)
    && links?.includes(manifest), 'the page has the recipe');
  const reference = path.join(out, 'recipe.json');
  fs.writeFileSync(reference, JSON.stringify({ generator: 'fumadocs-fortran', version: '0.9.0', baseUrl: '/api', files: [],
    inventory: { version: 1, aliases: {}, entities: [{ ref: 'm::solve', kind: 'subroutine', name: 'solve', url: '/api/m#solve' }] } }));
  const { rehypeCode, rehypeCodeDefaultOptions } = await import(`${old}/mdx-plugins/rehype-code`);
  const before = rehypeCode(fortranRehypeCode(rehypeCodeDefaultOptions));
  for (const pkg of cores) {
    // the recipe's two files, with lib/shiki.ts's transformers as they are, or with the links' beside them
    const recipe = async (name, more = '') => {
      const [first, second] = [`recipe-${pkg}-${name}-shiki.mjs`, `recipe-${pkg}-${name}.mjs`];
      fs.writeFileSync(path.join(out, first), "import { readFileSync } from 'node:fs';\n"
        + `import { transformerFortranLinks } from '${at('shiki/index.js')}';\n`
        + shiki.replaceAll("'fumadocs-core/", `'${pkg}/`).replace(own, `'${at('shiki/index.js')}'`).replace(tokens, '')
          .replace(last, `${last.slice(0, -1)}, ${more}]`));
      fs.writeFileSync(path.join(out, second), 'const applyMdxPreset = (options) => options;\n'
        + `const withFortran = applyMdxPreset;\n${source.replace(module, `'./${first}'`)
          .replace(call, 'export const { rehypePlugins } = $1;\n')}`);
      const plugins = (await import(pathToFileURL(path.join(out, second)).href)).rehypePlugins(['the defaults']);
      eq([plugins.length, plugins[1]], [2, 'the defaults'], `${pkg}: the recipe goes before fumadocs' other plugins`);
      return plugins[0]();
    };
    const after = await recipe('plain');
    for (const [lang, value] of [['f90', `${fixture('directives.f90')}! [!code highlight]\nx = 1`],
      ['f77', fixture('fixed.f')], ['fypp', fixture('generic.fypp')], ['ts', 'const n = 1; // [!code --]']]) {
      const [was, is] = [await highlighted(before, lang, value), await highlighted(after, lang, value)];
      ok(is === was && is.includes('--shiki-dark'), `${pkg}: the recipe highlights ${lang} as ${old} does`);
    }
    // what stops a build of 16
    const [capital, small] = [await highlighted(after, 'F90', 'x = 1'), await highlighted(after, 'f90', 'x = 1')];
    eq(capital, small, `${pkg}: the recipe takes the language of an included solver.F90`);
    ok((await highlighted(after, 'pyton', 'x = 1')).includes('"x = 1"'),
      `${pkg}: the recipe shows a language that Shiki lacks as plain text`);
    const linked = await recipe('links', links.replace(manifest, JSON.stringify(reference)));
    ok((await highlighted(linked, 'f90', 'call solve(x)')).includes('"href":"/api/m#solve"'),
      `${pkg}: and links the names of the reference with transformerFortranLinks`);
  }
}
