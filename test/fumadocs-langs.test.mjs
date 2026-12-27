// The languages of code blocks: the list of src/emit/code-langs.js, which holds what the generator may write, the
// Fortran names, and remarkFortranFences (fumadocs/compose.js), which withFortran adds. With the fumadocs-core that is
// installed, each language goes through its rehypeCode, so that a version that lacks one, or that takes the colours of
// directives, the notations or the links away, fails here before a site meets it (canary.yml runs this with the oldest
// version supported and with the latest), and pages with Fortran blocks through fumadocs-mdx's preset and MDX. What
// cannot run is skipped with one line.
import fs from 'node:fs';
import path from 'node:path';
import { remarkFortranFences } from '../fumadocs/compose.js';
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
const pre = (lang, value = 'x\n') => element('pre', {},
  element('code', { className: [`language-${lang}`] }, { type: 'text', value }));

export default async function ({ ok, eq, out }) {
  // ---------------------------------------------------------------- the list, and the generator
  const common = ['f90', 'f77', 'mermaid', 'json', 'toml', 'bash', 'python', 'c', 'cpp'];
  ok(CODE_LANGS.size > 300 && common.every((l) => CODE_LANGS.has(l)),
    'the list has the languages of the generated pages and of common doc comments');
  eq([...CODE_LANGS].filter((l) => l !== l.toLowerCase()), [], 'in lower case');
  eq(SHIKI_ONLY.map((l) => codeLang(l)), SHIKI_ONLY.map(() => 'text'), 'a language only Shiki has becomes text');
  eq(codeLang('logo', { languages: ['logo'] }), 'logo', 'unless output.languages names it');
  eq(FREE_IDS.map((l) => codeLang(l)), FREE_IDS.map(() => 'f90'), 'every free-form id is f90 in a doc comment');
  eq(FIXED_IDS.map((l) => codeLang(l)), FIXED_IDS.map(() => 'f77'), 'every fixed-form id is f77');

  // ---------------------------------------------------------------- the plugin that withFortran adds
  {
    const written = [...FREE_IDS, 'Fortran', 'F90', 'FYPP', ...FIXED_IDS, 'Fortran-Fixed', 'F', 'F77'];
    const others = ['JS', 'Python', 'Pyton', 'F#', '', null];
    const blocks = [...written, ...others].map((lang) => ({ type: 'code', lang, value: 'X' }));
    // inline code, and a node of a plugin's own
    const rest = [{ type: 'inlineCode', value: 'X{:F90}' }, { type: 'snippet', lang: 'F90' }];
    const before = JSON.stringify(rest);
    const list = { type: 'list', children: [...blocks.slice(1), ...rest] };
    remarkFortranFences()({ type: 'root', children: [blocks[0], list] });
    eq(blocks.map((b) => b.lang), [...written.map((l) => l.toLowerCase()), ...others],
      "a Fortran block's language goes into lower case, in a list too; another language stays as it is");
    eq([blocks[0], JSON.stringify(rest)], [{ type: 'code', lang: 'fortran', value: 'X' }, before],
      'and nothing else changes');
  }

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
  // a highlighter that takes neither the grammars nor transformerFortranSyntax's tokens stops nothing: the block has
  // that highlighter's own colours, one for a whole directive, and nothing else would tell of the loss
  for (const [lang, code, ...words] of [['f90', '!$omp parallel private(i) ! c\n#:if k == 4\n', 'parallel', 'private', '! c', '4'],
    ['f77', 'C$OMP PARALLEL PRIVATE(I)\nD     X = Y\n      X = 4\n', 'PARALLEL', 'PRIVATE', 'D     X = Y', '4']]) {
    const tree = { type: 'root', children: [pre(lang, code)] };
    await core.rehypeCode(withFortran().rehypeCodeOptions)(tree, { data: {} });
    const styles = {};
    (function visit({ tagName, properties, children = [] }) {
      if (tagName === 'span' && children[0]?.type === 'text') styles[children[0].value.trim()] = properties.style;
      children.forEach(visit);
    })(tree);
    const found = words.map((word) => styles[word]);
    ok(new Set(found.filter(Boolean)).size === 4,
      `${lang}: the parts of a directive and of fypp have their colours: ${JSON.stringify(found)}`);
  }

  // ---------------------------------------------------------------- pages of a site, through fumadocs-mdx's preset
  const config = await optional('fumadocs-mdx/config');
  const mdx = await optional('@mdx-js/mdx');
  if (!config || !mdx) {
    console.log('  (no page was compiled: fumadocs-mdx or @mdx-js/mdx is not installed)');
    return;
  }
  const folder = path.join(out, 'fumadocs-langs');
  fs.mkdirSync(folder, { recursive: true });
  const options = await config.applyMdxPreset(withFortran({ codeLinks: true }))('bundler');
  // as fumadocs-mdx's loader has it, <include> before the preset's plugins
  const remarkPlugins = [config.remarkInclude, ...options.remarkPlugins];
  const processor = mdx.createProcessor({ ...options, remarkPlugins });
  const file = path.join(folder, 'page.mdx');
  const compile = (value) => processor.process({ value, path: file, data: { frontmatter: {} } })
    .then(String, (e) => `stopped: ${e.message}`);
  const code = (id) => (FIXED_IDS.includes(id.toLowerCase()) ? 'C$OMP PARALLEL\n      X = 1\n'
    : '!$omp parallel\nx = 1\n');
  const lacking = async (pages) => {
    const lost = [];
    for (const [name, page] of Object.entries(pages)) {
      if (!(await compile(page)).includes('fdf-directive')) lost.push(name);
    }
    return lost;
  };
  const ids = [...FREE_IDS, ...FIXED_IDS, 'Fortran', 'F90', 'FYPP', 'F77', 'FOR'];
  eq(await lacking(Object.fromEntries(ids.map((id) => [id, `\`\`\`${id}\n${code(id)}\`\`\``]))), [],
    'the Fortran ids, also in capitals, whose blocks do not build with their directive lines');
  // <include> names the block of a file after its extension
  const files = ['solver.f90', 'solver.F90', 'mesh.fypp', 'mesh.FYPP', 'dscal.f', 'dscal.F', 'dscal.FOR'];
  for (const name of files) fs.writeFileSync(path.join(folder, name), code(path.extname(name).slice(1)));
  eq(await lacking(Object.fromEntries(files.map((name) => [name, `<include>./${name}</include>`]))), [],
    'the files that a page cannot include, by their extension');
  // the other hooks of the transformers, which a highlighter could leave out without a word too
  const marked = await compile('```f90\ncall dgemm(a) ! [!code highlight]\n!$omp barrier\n```');
  eq(['[!code', ' highlighted', 'fdf-directive', 'fdf-code-link'].map((part) => marked.includes(part)), [false, true, true, true],
    'a notation marks its line, a directive has its tint and codeLinks links a library routine');
  ok(/^stopped: .*pyton/is.test(await compile('```pyton\nx\n```')),
    "a misspelt language stops the build, as Fumadocs' own error");
}
