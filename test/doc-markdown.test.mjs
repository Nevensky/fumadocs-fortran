// Doc comments and the Markdown that they become, as fixtures/doc-comments/*.txt list them, a file for each style:
// lists, code, HTML, notes, formulas and summaries. Each page is compiled too, as a site compiles it, where @mdx-js/mdx,
// remark-gfm and remark-math can be imported.
import fs from 'node:fs';
import path from 'node:path';
import { renderDoc } from '../src/docs/index.js';

const block = (text) => [{ dir: 'before', line: 1, lines: text.split('\n').map((l) => ` ${l}`) }];

export default async function ({ ok, eq, here }) {
  let mdx = null;
  let remarkPlugins;
  try {
    remarkPlugins = [(await import('remark-gfm')).default, (await import('remark-math')).default];
    mdx = await import('@mdx-js/mdx');
  } catch {
    console.log('MDX checks of the doc comments skipped: @mdx-js/mdx, remark-gfm or remark-math is not installed');
  }
  const errorOf = async (body) => {
    try {
      await mdx.compile(body, { remarkPlugins });
      return '';
    } catch (e) {
      return e.message;
    }
  };
  const dir = path.join(here, 'fixtures', 'doc-comments');
  for (const file of fs.readdirSync(dir).sort()) {
    const style = path.basename(file, '.txt');
    const cases = fs.readFileSync(path.join(dir, file), 'utf8').split(/^==== /m).slice(1);
    ok(cases.length > 20, `${file} lists its cases`);
    for (const text of cases) {
      const [, title, comment, sections] = /^(.*)\n([\s\S]*?)\n(?=---- )([\s\S]*)$/.exec(text);
      const d = renderDoc(block(comment));
      const said = {
        page: d.body,
        summary: d.summary,
        returns: d.returns,
        arguments: Object.entries(d.params)
          .map(([name, doc]) => `${name}${d.paramIntents[name] ? ` (${d.paramIntents[name]})` : ''}:${doc && ` ${doc}`}`).join('\n'),
      };
      eq(d.style, style, `the style: ${title}`);
      for (const section of sections.split(/^---- /m).slice(1)) {
        const [, name, expected] = /^(\w+)\n([\s\S]*)$/.exec(section);
        eq(said[name], expected.trimEnd(), `${style}, ${name}: ${title}`);
      }
      if (mdx) eq(await errorOf(d.body), '', `${style}, the page compiles: ${title}`);
    }
  }
}
