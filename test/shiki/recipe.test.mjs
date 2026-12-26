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
  const recipe = /\[#shiki-on-17\][^]*?\n```ts[^\n]*\n([^]*?),\n```\n/.exec(page)?.[1] ?? '';
  // 16.19.5 has no `tokens`, which says how a page holds the block and not what is in it
  const [own, tokens] = ["'fumadocs-fortran/shiki'", ", { tokens: 'html' }"];
  ok(recipe.includes(own) && recipe.includes(tokens), 'the page has the recipe');
  const { rehypeCode, rehypeCodeDefaultOptions } = await import(`${old}/mdx-plugins/rehype-code`);
  const before = rehypeCode(fortranRehypeCode(rehypeCodeDefaultOptions));
  for (const pkg of cores) {
    const file = path.join(out, `recipe-${pkg}.mjs`);
    fs.writeFileSync(file, 'const applyMdxPreset = (options) => options;\nconst withFortran = applyMdxPreset;\n'
      + recipe.replaceAll("'fumadocs-core/", `'${pkg}/`).replace(own, `'${at('shiki/index.js')}'`).replace(tokens, '')
        .replace(/^mdxOptions: /m, 'export const { rehypePlugins } = '));
    const plugins = (await import(pathToFileURL(file).href)).rehypePlugins(['the defaults']);
    eq([plugins.length, plugins[1]], [2, 'the defaults'], `${pkg}: the recipe goes before fumadocs' other plugins`);
    const after = plugins[0]();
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
  }
}
