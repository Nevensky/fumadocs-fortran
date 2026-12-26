// The package in sites whose Fumadocs is not the one it was written for. The sites are made in the run's folder, each
// with the package in its node_modules, as npm installs it, beside a stand-in for fumadocs-core:
// - a fumadocs-core/mdx-plugins without a name that withFortran uses, each in turn: the module loads, and the options
//   do without what the name is for;
// - the plugin that takes the place of fumadocs-core's remarkMdxMermaid, against that one where it can be imported;
// - fortranPageSchema in a site's own bundle, which takes nothing else of the package (where esbuild can be imported).
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { remarkMermaid } from '../remark/mermaid.js';

const optional = async (spec) => {
  try {
    return await import(spec);
  } catch {
    return null;
  }
};
const nameOf = (entry) => (Array.isArray(entry) ? entry[0] : entry).name;

export default async function ({ ok, eq, here, out }) {
  const root = path.dirname(here);
  // A site with the package and a fumadocs-core whose mdx-plugins has these names, each by its text. Its package.json
  // keeps the imports of fumadocs-fortran in it from finding this repository.
  const site = (name, plugins) => {
    const dir = path.join(out, 'fumadocs-versions', name);
    const put = (file, text) => {
      fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
      fs.writeFileSync(path.join(dir, file), text);
    };
    put('package.json', JSON.stringify({ name: 'site', private: true, type: 'module' }));
    put('node_modules/fumadocs-core/package.json', JSON.stringify({
      name: 'fumadocs-core',
      version: '99.0.0',
      type: 'module',
      sideEffects: false,
      exports: { './mdx-plugins': './plugins.js' },
    }));
    put('node_modules/fumadocs-core/plugins.js',
      Object.entries(plugins).map(([key, text]) => `export const ${key} = ${text};\n`).join('') || 'export {};\n');
    for (const part of ['package.json', 'fumadocs', 'react', 'registry', 'remark', 'shiki', 'src']) {
      fs.cpSync(path.join(root, part), path.join(dir, 'node_modules/fumadocs-fortran', part), { recursive: true });
    }
    return { dir, url: (file) => pathToFileURL(path.join(dir, 'node_modules', file)).href };
  };

  // ---------------------------------------------------------------- a fumadocs-core without one of the names
  {
    const NAMES = {
      rehypeCode: 'function rehypeCode() {}',
      rehypeCodeDefaultOptions: "{ defaultLanguage: 'plaintext', transformers: [{ name: 'theirs' }] }",
      remarkMdxMermaid: 'function remarkMdxMermaid() {}',
      remarkStructure: 'function remarkStructure() {}',
      remarkStructureDefaultOptions: "{ filterElement: (node) => node.name === 'Theirs' }",
    };
    const remarkMath = function remarkMath() {};
    const rehypeKatex = function rehypeKatex() {};
    const remarkGfm = function remarkGfm() {};
    const rehypeToc = function rehypeToc() {};
    const mine = function mine() {};
    // What withFortran makes of all its options with a fumadocs-core that lacks the names of `gone`: the plugins of the
    // lists, given fumadocs' own, the elements that the search records keep, whether the code blocks have fumadocs'
    // transformers and the package's, and an option of the site's own
    const made = async (...gone) => {
      const names = Object.entries(NAMES).filter(([name]) => !gone.includes(name));
      const { url } = site(`without-${gone.join('-') || 'nothing'}`, Object.fromEntries(names));
      try {
        const theirs = await import(url('fumadocs-core/plugins.js'));
        const { withFortran } = await import(url('fumadocs-fortran/fumadocs/mdx.js'));
        const o = withFortran({
          math: { remarkMath, rehypeKatex },
          graphs: true,
          api: 'api',
          codeLinks: true,
          search: 'arguments',
          remarkPlugins: [mine],
          rehypePlugins: [mine],
          rehypeCodeOptions: { defaultLanguage: 'fortran' },
        });
        const { transformers, defaultLanguage } = o.rehypeCodeOptions;
        return {
          remark: o.remarkPlugins([remarkGfm, theirs.remarkStructure].filter(Boolean)).map(nameOf),
          rehype: o.rehypePlugins([theirs.rehypeCode, rehypeToc].filter(Boolean)).map(nameOf),
          keeps: ['Theirs', 'Callout', 'FortranArg'].filter((name) => o.remarkStructureOptions.filterElement({ name })),
          transformers: [transformers.some((t) => t.name === 'theirs'), transformers.some((t) => t.name !== 'theirs')],
          defaultLanguage,
        };
      } catch (e) {
        return `${e.name}: ${e.message}`;
      }
    };
    const all = {
      remark: ['remarkFortran', 'remarkGfm', 'mine', 'remarkMath', 'remarkMdxMermaid', 'remarkFortranCodeLinks',
        'remarkFortranFences', 'remarkFortranSearch', 'remarkStructure'],
      rehype: ['rehypeKatex', 'rehypeCode', 'mine', 'rehypeToc'],
      keeps: ['Theirs'],
      transformers: [true, true],
      defaultLanguage: 'fortran',
    };
    const less = (list, name) => list.filter((n) => n !== name);
    const drawn = all.remark.map((n) => (n === 'remarkMdxMermaid' ? 'remarkMermaid' : n));
    const plain = less(all.rehype, 'rehypeCode');
    eq(await made(), all, 'withFortran with all the names of fumadocs-core/mdx-plugins that it uses');
    eq(await made('remarkMdxMermaid'), { ...all, remark: drawn },
      "without remarkMdxMermaid: the package's own draws the graphs");
    eq(await made('remarkStructure'), { ...all, remark: less(all.remark, 'remarkStructure') },
      'without remarkStructure: what goes before it is at the end');
    eq(await made('remarkStructureDefaultOptions'), { ...all, keeps: ['Callout'] },
      'without remarkStructureDefaultOptions: the elements it has had');
    eq(await made('rehypeCode'), { ...all, rehype: plain }, 'without rehypeCode: KaTeX first all the same');
    eq(await made('rehypeCodeDefaultOptions'), { ...all, transformers: [false, true] },
      "without rehypeCodeDefaultOptions: the Fortran transformers and the site's own options");
    eq(await made(...Object.keys(NAMES)), {
      ...all, remark: less(drawn, 'remarkStructure'), rehype: plain, keeps: ['Callout'], transformers: [false, true],
    }, 'without any of them');
  }

  // Turbopack and webpack stop a build at a member that a namespace lacks, where it is named
  ok(!/\bfumadocs\.\w/.test(fs.readFileSync(path.join(root, 'fumadocs/mdx.js'), 'utf8').replace(/^\/\/.*$/gm, '')),
    'fumadocs/mdx.js hands over the namespace whole, and names no member of it');

  // ---------------------------------------------------------------- the graphs without fumadocs-core's plugin
  {
    const code = (lang, value) => ({ type: 'code', lang, value });
    const element = (name, attributes, children) => ({ type: 'mdxJsxFlowElement', name, attributes, children });
    const mermaid = (value) => element('Mermaid', [{ type: 'mdxJsxAttribute', name: 'chart', value }], []);
    const run = (plugin) => {
      const tree = {
        type: 'root',
        children: [code('mermaid', 'graph LR\n  a --> b\n'), code('text', 'x'), code('mermaid', ''),
          element('FortranGraph', [], [code('mermaid', 'graph TD')])],
      };
      plugin()(tree, {});
      return tree.children;
    };
    eq(run(remarkMermaid), [mermaid('graph LR\n  a --> b'), code('text', 'x'), code('mermaid', ''),
      element('FortranGraph', [], [mermaid('graph TD')])],
    'remarkMermaid: each ```mermaid block with text a Mermaid element');
    const theirs = (await optional('fumadocs-core/mdx-plugins'))?.remarkMdxMermaid;
    if (!theirs) console.log("remarkMermaid against fumadocs-core's own skipped: fumadocs-core is not installed");
    else eq(run(remarkMermaid), run(theirs), "what fumadocs-core's own remarkMdxMermaid makes");
  }

  // ---------------------------------------------------------------- the schema in a site's own bundle
  // fumadocs-mdx 16 and later validate the front matter there, where the plugins and the grammars have no use
  {
    const text = (file) => fs.readFileSync(path.join(root, 'fumadocs', file), 'utf8');
    ok(!/^(?:import\b|export\b.*\bfrom\b)|\bimport\(/m.test(text('schema.js')), 'fumadocs/schema.js imports nothing');
    ok(/^import \{ wrapSchema \} from '\.\/schema\.js';$/m.test(text('mdx.js')),
      'fumadocs/mdx.js takes the schema from it');
    const esbuild = await optional('esbuild');
    if (!esbuild) {
      console.log('the bundle of fortranPageSchema skipped: esbuild is not installed');
    } else {
      const { dir } = site('bundle', { rehypeCode: 'function rehypeCode() {}' });
      const contents = "export { fortranPageSchema } from 'fumadocs-fortran/mdx';\n";
      const { metafile } = esbuild.buildSync({
        stdin: { contents, resolveDir: dir },
        absWorkingDir: path.join(dir, 'node_modules'),
        external: ['fumadocs-core/mdx-plugins/*'],
        bundle: true,
        format: 'esm',
        platform: 'node',
        metafile: true,
        write: false,
        logLevel: 'silent',
      });
      const [{ inputs }] = Object.values(metafile.outputs);
      eq(Object.keys(inputs).filter((file) => inputs[file].bytesInOutput > 0).sort(),
        ['fumadocs-fortran/fumadocs/mdx.js', 'fumadocs-fortran/fumadocs/schema.js'],
        'a bundle of it holds the schema alone');
    }
  }
}
