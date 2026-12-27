// Shiki stops highlighting a line after tokenizeTimeLimit milliseconds, 500 by default, and the rest of it loses its
// colours. It goes by the clock, so on a busy machine each build has other such lines; fortranRehypeCode turns the limit
// off. Checked, in Shiki and through fumadocs' rehypeCode, with a clock that jumps a second each time it is read: a
// limit, where there is one, then stops every line.
import { fortranRehypeCode } from '../../shiki/index.js';
import { highlighter } from './helpers.mjs';

const CODE = {
  f90: 'subroutine s(x)\n  real, intent(in) :: x\nend subroutine s\n',
  f77: '      SUBROUTINE S(X)\n      REAL X\n      END\n',
};

/** What `run` gives with a clock that jumps a second each time it is read. */
async function onBusyMachine(run) {
  const { now } = Date;
  let time = now();
  Date.now = () => (time += 1000);
  try {
    return await run();
  } finally {
    Date.now = now;
  }
}

export default async function ({ ok }) {
  const base = { themes: { light: 'github-light', dark: 'github-dark' }, defaultColor: false };
  const hl = await highlighter();
  const ways = { Shiki: async (lang, options) => hl.codeToHtml(CODE[lang], { ...options, lang }) };
  // fumadocs: FUMADOCS_CORE lists the packages to try, as in load-order.test.mjs
  for (const pkg of (process.env.FUMADOCS_CORE ?? 'fumadocs-core').split(/[\s,]+/).filter(Boolean)) {
    try {
      const { rehypeCode, rehypeCodeDefaultOptions } = await import(`${pkg}/mdx-plugins/rehype-code`);
      ways[`rehypeCode of ${pkg}`] = async (lang, options) => {
        const code = { type: 'element', tagName: 'code', properties: { className: [`language-${lang}`] }, children: [{ type: 'text', value: CODE[lang] }] };
        const tree = { type: 'root', children: [{ type: 'element', tagName: 'pre', properties: {}, children: [code] }] };
        await rehypeCode({ ...rehypeCodeDefaultOptions, ...options })(tree, { data: {}, path: 'page.mdx', value: '' });
        return JSON.stringify(tree);
      };
    } catch {
      console.log(`  (skipped: ${pkg} is not installed)`);
    }
  }
  for (const [name, highlight] of Object.entries(ways)) {
    for (const lang of Object.keys(CODE)) {
      const options = fortranRehypeCode(base);
      const colours = await highlight(lang, options);
      const limited = await onBusyMachine(() => highlight(lang, { ...options, tokenizeTimeLimit: undefined }));
      ok(limited !== colours, `${name}, ${lang}: with Shiki's own limit, a busy machine loses colours`);
      ok(await onBusyMachine(() => highlight(lang, options)) === colours, `${name}, ${lang}: without it, it loses none`);
    }
  }
  hl.dispose();
}
