// The package in sites whose Fumadocs is not the one it was written for. The sites are made in the run's folder, each
// with the package in its node_modules, as npm installs it, beside a stand-in for fumadocs-core:
// - a fumadocs-core/mdx-plugins without a name that withFortran uses, each in turn: the module loads, and the options
//   do without what the name is for, which the terminal says where a site shows it by no error;
// - a fumadocs-core without the module of its stringifier, which the terminal says too;
// - two copies of fumadocs-core, the package's and the site's: the plugins go to their places among the site's, which
//   have other functions of the same names (stand-ins, and fumadocs-core itself through applyMdxPreset and MDX, where
//   those can be imported);
// - the plugin that takes the place of fumadocs-core's remarkMdxMermaid, against that one where it can be imported;
// - codeLinks' registry, from the package's own place and from a bundle in the site's .source folder, which
//   fumadocs-mdx 16 makes of a linked package, and a warning where it cannot be found;
// - fortranPageSchema in a site's own bundle, which takes nothing else of the package (where esbuild can be imported).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { composeMdx } from '../fumadocs/compose.js';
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
    // What withFortran makes of all its options with a fumadocs-core that has these names: the plugins of the lists,
    // given fumadocs' own, the elements that the search records keep, whether the code blocks have fumadocs'
    // transformers and the package's, and an option of the site's own; and what the terminal shows of two collections
    let shown = [];
    const madeOf = async (folder, names) => {
      const { url } = site(folder, names);
      const { warn } = console;
      shown = [];
      console.warn = (text) => shown.push(text);
      try {
        const theirs = await import(url('fumadocs-core/plugins.js'));
        const { withFortran } = await import(url('fumadocs-fortran/fumadocs/mdx.js'));
        withFortran();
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
      } finally {
        console.warn = warn;
      }
    };
    /** The same with one that lacks the names of `gone`. */
    const made = (...gone) => madeOf(`without-${gone.join('-') || 'nothing'}`,
      Object.fromEntries(Object.entries(NAMES).filter(([name]) => !gone.includes(name))));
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
    eq(shown, [], 'and the terminal shows nothing');
    eq(await made('rehypeCodeDefaultOptions'), { ...all, transformers: [false, true] },
      "without rehypeCodeDefaultOptions: the Fortran transformers and the site's own options");
    eq([shown.length, /^withFortran: .* no rehypeCodeDefaultOptions, .* \[!code highlight\]/.test(shown[0])], [1, true],
      'and the terminal says once what the code blocks lose');
    // as fumadocs-core/mdx-plugins/rehype-code.core has them
    const { rehypeCodeDefaultOptions } = NAMES;
    eq(await madeOf('defaults-function', { ...NAMES, rehypeCodeDefaultOptions: `() => (${rehypeCodeDefaultOptions})` }), all,
      'rehypeCodeDefaultOptions as a function: what it gives');
    eq(shown, [], 'and nothing is lost');
    eq(await made(...Object.keys(NAMES)), {
      ...all, remark: less(drawn, 'remarkStructure'), rehype: plain, keeps: ['Callout'], transformers: [false, true],
    }, 'without any of them');
  }

  // Turbopack and webpack stop a build at a member that a namespace lacks, where it is named
  ok(!/\bfumadocs\.\w/.test(fs.readFileSync(path.join(root, 'fumadocs/mdx.js'), 'utf8').replace(/^\/\/.*$/gm, '')),
    'fumadocs/mdx.js hands over the namespace whole, and names no member of it');
  // and at an import() of a module that is not there, unless it stands in a try block; Vite does so there too, unless
  // the name is no single string and has its mark. The other import() has the marks of all three
  const calls = ['fumadocs', 'react', 'remark', 'shiki'].flatMap((dir) => fs.readdirSync(path.join(root, dir))
    .filter((file) => file.endsWith('.js')).flatMap((file) => {
      const text = fs.readFileSync(path.join(root, dir, file), 'utf8');
      return [...text.matchAll(/\bimport\(([^)]+)\)/g)]
        .map(({ index, 1: name }) => [`${dir}/${file}`, name, /\btry \{[^{}]*$/.test(text.slice(0, index))]);
    }));
  eq(calls, [['fumadocs/compose.js', '/* webpackIgnore: true */ /* turbopackIgnore: true */ /* @vite-ignore */ LIBRARY', false],
    ['remark/index.js', "/* @vite-ignore */ 'fumadocs-core/mdx-plugins/' + 'stringifier'", true]],
  'no import() of a module stops the build of a site that lacks the module');
  {
    // What the terminal shows of two pages with an alias, in a site whose fumadocs-core has a stringifier module of
    // this text, or none; or that has no fumadocs-core, as another pipeline
    const shownWith = async (name, text) => {
      const { dir, url } = site(`stringifier-${name}`, {});
      const core = path.join(dir, 'node_modules/fumadocs-core');
      if (name === 'no-core') fs.rmSync(core, { recursive: true });
      else if (text !== undefined) {
        fs.writeFileSync(path.join(core, 'package.json'), JSON.stringify({ name: 'fumadocs-core', type: 'module',
          exports: { './mdx-plugins/stringifier': './stringifier.js' } }));
        fs.writeFileSync(path.join(core, 'stringifier.js'), text);
      }
      const { remarkFortran } = await import(url('fumadocs-fortran/remark/index.js'));
      const plugin = remarkFortran.call({ parse() {} }, { aliases: { a: 'b' } });
      const { warn } = console;
      const shown = [];
      console.warn = (line) => shown.push(line);
      try {
        await Promise.all([1, 2].map(() => (
          plugin({ type: 'root', children: [{ type: 'text', value: '|a|' }] }, { data: {}, message() {} }))));
      } finally {
        console.warn = warn;
      }
      return shown.map((line) => /^remarkFortran: .* no mdx-plugins\/stringifier, .* as written/.test(line));
    };
    eq([await shownWith('gone'), await shownWith('other', 'export const createStringifier = () => {};\n'),
      await shownWith('there', 'export const embedSource = () => {}, replaceSource = () => {};\n'), await shownWith('no-core')],
    [[true], [true], [], []],
    "a fumadocs-core without its stringifier's functions: the terminal says once what the site's own pages lose");
  }

  // ---------------------------------------------------------------- two copies of fumadocs-core
  {
    // the plugins of one copy; another's are other functions of the same names
    const copy = () => ({
      remarkStructure: function remarkStructure() {}, rehypeCode: function rehypeCode() {}, rehypeCodeDefaultOptions: {},
    });
    const ours = copy();
    const site = copy();
    const remarkGfm = function remarkGfm() {};
    const rehypeToc = function rehypeToc() {};
    const mine = function mine() {};
    const last = function last() {};
    const math = { remarkMath: function remarkMath() {}, rehypeKatex: function rehypeKatex() {} };
    const remark = (options, list) => composeMdx(options, ours).remarkPlugins(list).map(nameOf);
    const rehype = (options, list) => composeMdx({ math, ...options }, ours).rehypePlugins(list).map(nameOf);
    const theirs = [remarkGfm, [site.remarkStructure, {}], last];
    eq(remark({ api: 'a', remarkPlugins: [mine] }, theirs),
      ['remarkFortran', 'remarkGfm', 'mine', 'remarkFortranFences', 'remarkFortranSearch', 'remarkStructure', 'last'],
      "api and a list: the site's plugins and the search levels before the other copy's remark-structure");
    eq(remark({ remarkPlugins: (list) => [mine, ...list] }, theirs),
      ['mine', 'remarkGfm', 'remarkFortranFences', 'remarkFortranSearch', 'remarkStructure', 'last'],
      'a function: the search levels before it');
    eq(remark({ math, remarkStructureOptions: false, remarkPlugins: (list) => [...list, mine] }, theirs),
      ['remarkGfm', 'remarkMath', 'remarkFortranFences', 'remarkStructure', 'last', 'mine'],
      'and the plugins that go into the list it is given');
    const code = [[site.rehypeCode, {}], rehypeToc];
    eq(rehype({ rehypePlugins: [mine] }, code), ['rehypeKatex', 'rehypeCode', 'mine', 'rehypeToc'],
      "maths and a list: the site's plugins after the other copy's rehypeCode");
    eq(rehype({ rehypePlugins: (list) => [mine, ...list] }, code), ['mine', 'rehypeKatex', 'rehypeCode', 'rehypeToc'],
      'a function: KaTeX right before it');
    // the function itself where the list has it: a plugin of the site's own can have its name
    eq(remark({ api: 'a', remarkPlugins: [mine] }, [[site.remarkStructure, {}], remarkGfm, ours.remarkStructure]),
      ['remarkFortran', 'remarkStructure', 'remarkGfm', 'mine', 'remarkFortranFences', 'remarkFortranSearch',
        'remarkStructure'],
      "the package's copy of remark-structure in the list, after another of its name: that one counts");
    eq(rehype({ rehypePlugins: (list) => list }, [site.rehypeCode, mine, ours.rehypeCode]),
      ['rehypeCode', 'mine', 'rehypeKatex', 'rehypeCode'], 'and of rehypeCode');
    // fumadocs-core has none, and an entry of the list is none either
    const { remarkPlugins } = composeMdx({ remarkPlugins: (list) => [undefined, ...list] }, {
      rehypeCodeDefaultOptions: {},
    });
    eq(remarkPlugins([remarkGfm]).map((entry) => entry && nameOf(entry)),
      [undefined, 'remarkGfm', 'remarkFortranFences', 'remarkFortranSearch'],
      'without remarkStructure, an undefined entry is not that one');
  }
  {
    const preset = await optional('fumadocs-mdx/config');
    const mdx = await optional('@mdx-js/mdx');
    const core = await optional('fumadocs-core/mdx-plugins');
    if (!preset || !mdx || !core) {
      console.log('two copies of fumadocs-core skipped: fumadocs-core, fumadocs-mdx or @mdx-js/mdx is not installed');
    } else {
      eq([core.remarkStructure.name, core.rehypeCode.name], ['remarkStructure', 'rehypeCode'],
        "the names that fumadocs-core's functions have");
      // the package with a copy of fumadocs-core of its own; its other packages are this repository's
      const { dir, url } = site('two-copies', {});
      const installed = path.dirname(createRequire(import.meta.url).resolve('fumadocs-core/package.json'));
      const second = 'node_modules/fumadocs-fortran/node_modules/fumadocs-core';
      fs.cpSync(installed, path.join(dir, second), { recursive: true });
      const { withFortran } = await import(url('fumadocs-fortran/fumadocs/mdx.js'));
      const page = ['## solve [#solve]', '', 'Solves it.', '', '<FortranArgs>', '<FortranArg name="x" type="real">', '',
        'The solution.', '', '</FortranArg>', '</FortranArgs>', ''].join('\n');
      const records = async (options) => {
        const processor = await preset.applyMdxPreset(withFortran({ rehypeCodeOptions: false, ...options }))('runtime');
        const data = { frontmatter: { title: 'm' }, unstable_runtimeOutputs: true };
        const file = await mdx.compile({ value: page, path: 'page.mdx', data }, processor);
        return file.data.structuredData.contents.map((record) => record.content);
      };
      const forms = [[], (list) => list];
      eq(await Promise.all(forms.map((remarkPlugins) => records({ api: 'api', remarkPlugins }))),
        Array(2).fill(['Solves it.', 'The solution.']),
        "two copies, the records at the level full, with the site's plugins in a list and a function");
      eq(await Promise.all(forms.map((remarkPlugins) => records({ api: 'api', search: 'entities', remarkPlugins }))),
        Array(2).fill(['Solves it.']), 'and at the level entities, without the argument');
    }
  }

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

  // ---------------------------------------------------------------- the registry of codeLinks
  {
    const element = (tagName, children) => ({ type: 'element', tagName, properties: {}, children });
    // the links of a page's `call dgesv(n)`, by their titles: codeLinks' remark plugin, then its transformer
    const titles = async ({ composeMdx: compose, remarkFortranCodeLinks }) => {
      const value = 'call dgesv(n)';
      await remarkFortranCodeLinks()({ type: 'root', children: [{ type: 'code', lang: 'fortran', value }] }, {});
      const line = element('span', [element('span', [{ type: 'text', value }])]);
      const links = compose({ codeLinks: true }, { rehypeCodeDefaultOptions: {} }).rehypeCodeOptions.transformers
        .find((t) => t.name === 'fumadocs-fortran:links');
      links.code.call({ options: { lang: 'fortran' }, addClassToHast() {} }, element('code', [line]));
      return line.children.filter((node) => node.tagName === 'a').map((a) => a.properties.title);
    };
    // the module as a bundle has it: in a file of the site, with what it imports by a path
    const bundled = async (dir) => {
      const from = pathToFileURL(path.join(root, 'fumadocs/compose.js'));
      const text = fs.readFileSync(from, 'utf8')
        .replace(/ from '(\.[^']+)'/g, (_, file) => ` from '${new URL(file, from).href}'`);
      const file = path.join(dir, '.source/evaluate.mjs');
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, text);
      return import(pathToFileURL(file).href);
    };
    const warned = async (fn) => {
      const { warn } = console;
      const lines = [];
      console.warn = (line) => lines.push(line);
      try {
        return [await fn(), lines];
      } finally {
        console.warn = warn;
      }
    };
    const { dir, url } = site('library', {});
    const link = 'subroutine dgesv (LAPACK)';
    const installed = await import(url('fumadocs-fortran/fumadocs/compose.js'));
    eq(await warned(() => titles(installed)), [[link], []],
      "codeLinks: a library routine's link, from the package's own place");
    eq(await warned(async () => titles(await bundled(dir))), [[link], []],
      "and from a bundle in the site's .source folder");
    // outside the repository, whose node_modules has the package once docs/ is installed
    const without = fs.mkdtempSync(path.join(os.tmpdir(), 'fdf-no-package-'));
    try {
      const [found, lines] = await warned(async () => {
        const module = await bundled(without);
        return [await titles(module), await titles(module)];
      });
      eq([found, lines.length], [[[], []], 1],
        'a bundle that cannot find the package: no link to a routine, and one warning for all pages');
      ok(/^withFortran: codeLinks leaves out the links to library routines: .*'fumadocs-fortran'/.test(lines[0]),
        `which says why: ${lines[0]}`);
    } finally {
      fs.rmSync(without, { recursive: true, force: true });
    }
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
