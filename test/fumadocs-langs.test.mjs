// The languages of code blocks: the list of src/emit/code-langs.js, which holds what the generator may write, and the
// Fortran names. With the fumadocs-core that is installed, each goes through its rehypeCode, so that a version that
// lacks one fails here before a site meets it (canary.yml runs this with the oldest version supported and with the
// latest). Without it, that part is skipped with one line.
import { CODE_LANGS } from '../src/emit/code-langs.js';
import { codeLang } from '../src/emit/mdx.js';
import { free, fixed } from '../shiki/grammars.js';

const optional = async (spec) => {
  try {
    return await import(spec);
  } catch {
    return null;
  }
};
const PLAIN = ['text', 'txt', 'plain', 'plaintext', 'ansi'];
const FREE_IDS = [free.name, ...free.aliases];
const FIXED_IDS = [fixed.name, ...fixed.aliases];
// Shiki 4.6.0 has them, Highlights 0.7.0 does not
const SHIKI_ONLY = ['closure-templates', 'fsl', 'jison', 'jssm', 'logo', 'nar', 'narrat', 'polar', 'rel', 'soy', 'tasl',
  'wenyan', '文言'];
const element = (tagName, properties, child) => ({ type: 'element', tagName, properties, children: [child] });
const pre = (lang) => element('pre', {},
  element('code', { className: [`language-${lang}`] }, { type: 'text', value: 'x\n' }));

export default async function ({ ok, eq }) {
  // ---------------------------------------------------------------- the list, and the generator
  const common = ['f90', 'f77', 'mermaid', 'json', 'toml', 'bash', 'python', 'c', 'cpp'];
  ok(CODE_LANGS.size > 300 && common.every((l) => CODE_LANGS.has(l)),
    'the list has the languages of the generated pages and of common doc comments');
  eq([...CODE_LANGS].filter((l) => l !== l.toLowerCase()), [], 'in lower case');
  eq(SHIKI_ONLY.map((l) => codeLang(l)), SHIKI_ONLY.map(() => 'text'), 'a language only Shiki has becomes text');
  eq(codeLang('logo', { languages: ['logo'] }), 'logo', 'unless output.languages names it');
  eq(FREE_IDS.map((l) => codeLang(l)), FREE_IDS.map(() => 'f90'), 'every free-form id is f90 in a doc comment');
  eq(FIXED_IDS.map((l) => codeLang(l)), FIXED_IDS.map(() => 'f77'), 'every fixed-form id is f77');

  // ---------------------------------------------------------------- the installed fumadocs-core
  const core = await optional('fumadocs-core/mdx-plugins');
  if (!core) {
    console.log('  (the languages were not tried: fumadocs-core is not installed)');
    return;
  }
  const { withFortran } = await import('../fumadocs/mdx.js');
  const refused = async (langs, options) => {
    const plugin = core.rehypeCode(options);
    const works = (list) => plugin({ type: 'root', children: list.map(pre) }, { data: {} })
      .then(() => true, () => false);
    if (await works(langs)) return [];
    const out = [];
    for (const lang of langs) if (!await works([lang])) out.push(lang);
    return out;
  };
  // without the package's own options too, as a generated page needs none; output.languages' and math, which
  // rehype-katex sets, aside
  eq(await refused([...PLAIN, ...CODE_LANGS], core.rehypeCodeDefaultOptions), [],
    'languages the generator writes that the installed fumadocs-core refuses');
  eq(await refused([...PLAIN, ...CODE_LANGS, ...FREE_IDS, ...FIXED_IDS], withFortran().rehypeCodeOptions), [],
    'the same with withFortran, and the ids of the grammars');
}
