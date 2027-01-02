// The Fumadocs integration: withFortran and fortranPageSchema (fumadocs-fortran/mdx), fortranPlugin
// (fumadocs-fortran/source), the Mermaid component (fumadocs-fortran/mermaid) and createFortranComponents
// (fumadocs-fortran/react). The options (remarkFortran's place among them too: test/remark.test.mjs checks the plugin
// itself), the search levels' plugin and the schema are checked against stand-ins for
// fumadocs-core's plugins, everywhere; the plugin and the components where React can be imported, the sidebar through
// fumadocs-core's loader on files in memory where it can be imported too, the Mermaid component where Pele can, and
// withFortran with fumadocs-core itself, through fumadocs-mdx's applyMdxPreset and MDX, where those can be imported,
// as in the docs site's node_modules. What cannot run is skipped with one line.
import { createRequire } from 'node:module';
import {
  composeMdx, remarkFortranCodeLinks, remarkFortranFences, remarkFortranSearch,
} from '../fumadocs/compose.js';
import { wrapSchema } from '../fumadocs/schema.js';
import { katexMacros } from '../src/docs/math.js';
import { remarkFortran } from '../remark/index.js';

const optional = async (spec) => {
  try {
    return await import(spec);
  } catch {
    return null;
  }
};

// The installed fumadocs-core's version, as [major, minor, patch], or null
const fumadocsVersion = () => {
  try {
    return createRequire(import.meta.url)('fumadocs-core/package.json').version.split(/[.-]/).slice(0, 3).map(Number);
  } catch {
    return null;
  }
};
const atLeast = (v, min) => {
  for (let i = 0; i < 3; i++) if (v[i] !== min[i]) return v[i] > min[i];
  return true;
};

export default async function ({ ok, eq }) {
  // ---------------------------------------------------------------- withFortran, against stand-ins
  const rehypeCode = function rehypeCode() {};
  const rehypeToc = function rehypeToc() {};
  const rehypeHeading = function rehypeHeading() {};
  const remarkGfm = function remarkGfm() {};
  const remarkStructure = function remarkStructure() {};
  const remarkMdxMermaid = function remarkMdxMermaid() {};
  const remarkMath = function remarkMath() {};
  const rehypeKatex = function rehypeKatex() {};
  const mine = function mine() {};
  const notation = { name: 'fumadocs-notation' };
  const plugins = {
    rehypeCode, remarkMdxMermaid, remarkStructure,
    // fumadocs 16's: Shiki, by its default regex engine
    rehypeCodeDefaultOptions: {
      engine: 'js', themes: { light: 'a', dark: 'b' }, defaultLanguage: 'plaintext', transformers: [notation],
    },
    remarkStructureDefaultOptions: { filterElement: (node) => /^(File|TypeTable|Callout|Card)$/.test(node.name ?? '') },
  };
  const compose = (options) => composeMdx(options, plugins);
  // the lists applyMdxPreset hands a function form: fumadocs' own plugins
  const remarkDefaults = () => [remarkGfm, [remarkStructure, { exportAs: 'structuredData' }]];
  const rehypeDefaults = () => [[rehypeCode, {}], rehypeToc, rehypeHeading];
  // the plugins of a list, and whether they are those given (eq compares JSON, where every function is null)
  const names = (list) => list.map((e) => (Array.isArray(e) ? e[0] : e));
  const same = (list, want) => Array.isArray(list) && list.length === want.length && names(list).every((p, i) => p === want[i]);
  // the level the search levels' plugin of a list is given, for the pages whose front matter has none
  const levelIn = (list) => list.find((e) => Array.isArray(e) && e[0] === remarkFortranSearch)?.[1]?.level;
  const S = remarkFortranSearch;
  const L = remarkFortranFences;

  {
    const o = compose();
    eq(Object.keys(o).sort(), ['rehypeCodeOptions', 'remarkPlugins', 'remarkStructureOptions'],
      'withFortran() sets the code blocks, the search records and the search levels only');
    ok(same(o.remarkPlugins, [L, S]) && levelIn(o.remarkPlugins) === 'full',
      'the search levels: a remark plugin, full for a page whose front matter gives no level');
    const code = o.rehypeCodeOptions;
    eq(code.themes, { light: 'a', dark: 'b' }, "the code blocks keep fumadocs' themes");
    eq(code.defaultLanguage, 'plaintext', "and fumadocs' other defaults");
    eq(code.tokenizeTimeLimit, 0, "without Shiki's time limit for a line, which a busy machine reaches");
    eq(code.transformers.map((t) => t.name), ['fumadocs-notation', 'fumadocs-fortran:notation', 'fumadocs-fortran:directives'],
      "fumadocs' transformers, then the two Fortran ones");
    ok(code.langs.some((l) => l.name === 'fortran') && code.langs.some((l) => l.name === 'fortran-fixed'), 'the Fortran grammars are loaded');
    const keep = o.remarkStructureOptions.filterElement;
    eq(['FortranArg', 'FortranRef', 'FortranBadge', 'Callout', 'Card', 'Accordion', 'Fortran', 'fortranish'].map((name) => keep({ name })),
      [false, false, false, true, true, false, false, false], "search keeps fumadocs' default tags, and gives the components' text");
  }
  {
    const o = compose({
      rehypeCodeOptions: { themes: { light: 'x', dark: 'y' }, tokenizeTimeLimit: 900 },
      remarkStructureOptions: { filterElement: (n) => /^[A-Z]/.test(n.name), exportAs: 'sd' },
    });
    eq([o.rehypeCodeOptions.themes, o.rehypeCodeOptions.tokenizeTimeLimit], [{ light: 'x', dark: 'y' }, 900], "the site's own code options win");
    eq(o.rehypeCodeOptions.transformers.length, 3, "and keep fumadocs' transformers, as rehypeCode would");
    eq(['FortranArg', 'Accordion', 'tabs'].map((name) => o.remarkStructureOptions.filterElement({ name })), [false, true, false],
      "the site's own filter, without the Fortran components");
    eq(o.remarkStructureOptions.exportAs, 'sd', "the site's other structure options stay");
  }
  {
    // the grammars' own options, such as fixed form's 132 columns
    const wide = compose({ grammars: { fixedLineLength: 132, fypp: false } });
    ok(!('grammars' in wide), 'grammars is not passed on');
    const fixed = wide.rehypeCodeOptions.langs.find((l) => l.name === 'fortran-fixed');
    ok(JSON.stringify(fixed).includes('132') && !wide.rehypeCodeOptions.langs.some((l) => l.name === 'fortran-fypp'),
      'grammars: the fixed-form grammar ends at column 132, and fypp is left out');
    const o = compose({ rehypeCodeOptions: false, remarkStructureOptions: false, valueToExport: ['x'] });
    eq([o.rehypeCodeOptions, o.remarkStructureOptions, o.valueToExport], [false, false, ['x']], 'false stays false, other options pass through');
    ok(!('remarkPlugins' in o), 'remarkStructureOptions: false, without search records: no search levels either');
    const noDefault = composeMdx({}, { ...plugins, remarkStructureDefaultOptions: undefined });
    eq(['Card', 'Accordion', 'FortranRef'].map((name) => noDefault.remarkStructureOptions.filterElement({ name })), [true, false, false],
      "without fumadocs' default filter, the same default");
  }
  {
    // fumadocs 17 highlights with Highlights, which takes no TextMate grammars, and its defaults name no engine. A
    // later release's may name one that is not Shiki's
    const { engine, ...defaults } = plugins.rehypeCodeDefaultOptions;
    const mine = { name: 'mine', aliases: { mine: 1 }, wasm: '' }; // a Language of Highlights
    const grammar = { name: 'x', scopeName: 'source.x', patterns: [] };
    // a 16's: a name, a grammar, a list of them, as the packages of Shiki's languages export, and a condition's false
    const langs = ['tsx', grammar, [grammar], false, mine];
    for (const later of [defaults, { ...defaults, engine: 'highlights' }]) {
      for (const own of [undefined, { engine: 'oniguruma', langAlias: { fypp: 'text' }, langs }]) {
        const { rehypeCodeOptions: code } = composeMdx({ rehypeCodeOptions: own, grammars: { fixedLineLength: 132 } },
          { ...plugins, rehypeCodeDefaultOptions: later });
        const what = `fumadocs 17, defaults ${later.engine ?? 'without an engine'}, ${own ? "a 16's" : 'no'} options`;
        eq([code.langs, code.tokenizeTimeLimit], [own ? [mine] : [], undefined],
          `${what}: no grammars, no names of Shiki's languages, and no time limit`);
        eq(code.transformers.map((t) => t.name),
          ['fumadocs-fortran:syntax', 'fumadocs-notation', 'fumadocs-fortran:notation', 'fumadocs-fortran:directives'],
          `${what}: the directives and fypp by a transformer, before every other`);
        eq([code.langAlias.f23, code.langAlias.fypp, code.langAlias.ftn], ['f90', own ? 'text' : 'f90', 'f77'],
          `${what}: the fence names that Highlights does not know, the site's own first`);
        eq(code.themes, { light: 'a', dark: 'b' }, `${what}: fumadocs' themes`);
      }
    }
    const none = composeMdx({}, { ...plugins, rehypeCodeDefaultOptions: {} }).rehypeCodeOptions;
    eq([none.langs, none.transformers.length], [[], 3], 'empty defaults: no grammars');
  }
  // maths and graphs
  {
    const o = compose({ math: { remarkMath, rehypeKatex }, graphs: true });
    ok(same(o.remarkPlugins, [remarkMath, remarkMdxMermaid, L, S]), 'maths and graphs: remark-math and remarkMdxMermaid, then the search levels');
    ok(!('math' in o) && !('graphs' in o), 'math and graphs are not passed on');
    const list = o.rehypePlugins(rehypeDefaults());
    ok(same(list, [rehypeKatex, rehypeCode, rehypeToc, rehypeHeading]), 'KaTeX before the code blocks');
    const macros = list[0][1].macros;
    ok(Object.keys(katexMacros).every((k) => macros[k] === katexMacros[k]), 'with katexMacros');
    ok(macros !== katexMacros, 'a copy of katexMacros, which KaTeX adds the \\gdef of a page to');
    const own = compose({ math: { remarkMath, rehypeKatex: [rehypeKatex, { strict: false, macros: { '\\norm': 'mine' } }] } });
    const k = own.rehypePlugins(rehypeDefaults())[0][1];
    eq([k.strict, k.macros['\\norm'], k.macros['\\abs'] === katexMacros['\\abs']], [false, 'mine', true],
      "rehype-katex's own options, and its macros over katexMacros");
    ok(same(compose({ graphs: true }).remarkPlugins, [remarkMdxMermaid, L, S]), 'graphs alone');
    ok(same(compose({ graphs: false }).remarkPlugins, [L, S]), 'graphs: false adds no plugin of its own');
  }
  {
    // the site's own lists: after them, without what they have already
    const o = compose({ math: { remarkMath, rehypeKatex }, graphs: true, remarkPlugins: [mine, remarkMath], rehypePlugins: [mine] });
    ok(same(o.remarkPlugins, [mine, remarkMath, remarkMdxMermaid, L, S]), "the site's remark list first, nothing twice, the search levels last");
    ok(same(o.rehypePlugins(rehypeDefaults()), [rehypeKatex, rehypeCode, mine, rehypeToc, rehypeHeading]),
      "the site's rehype list where applyMdxPreset puts it, after rehypeCode");
    // a rehype-katex of the site's own list moves before rehypeCode, its options over math's, katexMacros under its own
    const has = compose({ math: { remarkMath, rehypeKatex }, rehypePlugins: [mine, [rehypeKatex, { strict: false, macros: { '\\norm': 'mine' } }]] });
    const moved = has.rehypePlugins(rehypeDefaults());
    ok(same(moved, [rehypeKatex, rehypeCode, mine, rehypeToc, rehypeHeading]),
      "the site's own rehype-katex moves before rehypeCode, and the rest of its list stays after it");
    eq([moved[0][1].strict, moved[0][1].macros['\\norm'], moved[0][1].macros['\\abs'] === katexMacros['\\abs']], [false, 'mine', true],
      'with its own options, and katexMacros under its macros');
    // function forms: the plugins go into the list they are given, and the search levels right before remarkStructure
    // in what the function makes of it
    const fn = compose({ graphs: true, math: { remarkMath, rehypeKatex }, remarkPlugins: (v) => [...v, mine], rehypePlugins: (v) => [mine, ...v] });
    ok(same(fn.remarkPlugins(remarkDefaults()), [remarkGfm, remarkMath, remarkMdxMermaid, L, S, remarkStructure, mine]),
      'a remark function gets the list with the plugins before remarkStructure, and the search levels go right before it');
    ok(same(fn.rehypePlugins(rehypeDefaults()), [mine, rehypeKatex, rehypeCode, rehypeToc, rehypeHeading]),
      'KaTeX right before rehypeCode in what a rehype function makes');
    // the function is given fumadocs' own list, as shadcn/ui's form needs it, which takes rehypeCode off its start; one
    // rehype-katex comes out, before rehypeCode, with the site's options over those of math
    const withMath = (rehypePlugins) => compose({ math: { remarkMath, rehypeKatex }, rehypePlugins })
      .rehypePlugins(rehypeDefaults());
    const theirs = [rehypeKatex, { strict: false, macros: { '\\norm': 'mine' } }];
    ok(same(withMath((v) => { v.shift(); v.push(mine); return v; }), [rehypeKatex, rehypeToc, rehypeHeading, mine]),
      'a function that takes rehypeCode off the start of the list: KaTeX first');
    for (const [make, order] of [[(v) => [theirs, mine, ...v], [rehypeKatex, mine, rehypeCode, rehypeToc, rehypeHeading]],
      [(v) => [mine, ...v, theirs], [mine, rehypeKatex, rehypeCode, rehypeToc, rehypeHeading]],
      [() => [mine, theirs], [mine, rehypeKatex]]]) {
      const list = withMath(make);
      const [, given] = list[names(list).indexOf(rehypeKatex)];
      ok(same(list, order), `a function's own rehype-katex: once, where it is or before rehypeCode: ${make}`);
      eq([given.strict, given.macros['\\norm'], given.macros['\\abs'] === katexMacros['\\abs']], [false, 'mine', true],
        'with its options, and katexMacros under its macros');
    }
    eq([null, false, undefined].map((macros) => withMath([[rehypeKatex, { macros }]])[0][1].macros?.['\\abs']),
      Array(3).fill(katexMacros['\\abs']), 'macros of the site that are none: katexMacros');
    eq(withMath(() => 'x'), 'x', 'a rehype function that makes no list: what it makes');
    const before = compose({ remarkPlugins: (v) => [...v.slice(0, -1), mine, v[v.length - 1]] });
    ok(same(before.remarkPlugins(remarkDefaults()), [remarkGfm, mine, L, S, remarkStructure]),
      "a remark function's own plugin before remarkStructure: the search levels after it");
    ok(same(compose({ remarkPlugins: () => [remarkGfm] }).remarkPlugins(remarkDefaults()), [remarkGfm, L, S]),
      'a list without remarkStructure: the search levels at its end');
    const minimal = compose({ preset: 'minimal', math: { remarkMath, rehypeKatex }, rehypePlugins: [mine] });
    ok(same(minimal.rehypePlugins, [rehypeKatex, mine]) && !('rehypeCodeOptions' in minimal),
      "preset 'minimal': lists, and no fumadocs options");
    ok(same(minimal.remarkPlugins, [remarkMath]), "preset 'minimal', without remark-structure: no search levels");
  }
  {
    // search: the level of the pages whose front matter gives none
    const o = compose({ search: 'entities', remarkPlugins: [mine] });
    ok(same(o.remarkPlugins, [mine, L, S]) && levelIn(o.remarkPlugins) === 'entities' && !('search' in o),
      'search: the level the plugin is given, and search is not passed on');
    const twice = compose(compose({ search: 'arguments' }));
    ok(same(twice.remarkPlugins, [L, S]) && levelIn(twice.remarkPlugins) === 'arguments', 'withFortran twice: the plugin once, as first given');
  }
  {
    // api: remarkFortran first among fumadocs' remark plugins, before remarkHeading (here remarkGfm stands for those
    // before the site's list), through a function form that places the site's list where applyMdxPreset places one
    const F = remarkFortran;
    const optionsOf = (list) => list.find((e) => Array.isArray(e) && e[0] === F)?.[1];
    const a = compose({ api: 'content/docs/api' });
    ok(typeof a.remarkPlugins === 'function' && !('api' in a), 'api: remarkPlugins becomes a function form, and api is not passed on');
    const made = a.remarkPlugins(remarkDefaults());
    ok(same(made, [F, remarkGfm, L, S, remarkStructure]), "api: remarkFortran first, the search levels before remarkStructure");
    eq(optionsOf(made), { api: 'content/docs/api' }, 'remarkFortran gets the folders of api');
    const list = compose({ api: ['a', 'b'], graphs: true, remarkPlugins: [mine] });
    ok(same(list.remarkPlugins(remarkDefaults()), [F, remarkGfm, mine, remarkMdxMermaid, L, S, remarkStructure]),
      "the site's list where applyMdxPreset puts it, before remarkStructure, with the plugins withFortran adds");
    // entries that a condition makes false: left out, as fumadocs-mdx leaves them out of a list, not of a function's
    const some = compose({ api: 'a', math: { remarkMath, rehypeKatex }, remarkPlugins: [false, mine], rehypePlugins: [mine, null] });
    ok(same(some.remarkPlugins(remarkDefaults()), [F, remarkGfm, mine, remarkMath, L, S, remarkStructure])
      && same(some.rehypePlugins(rehypeDefaults()), [rehypeKatex, rehypeCode, mine, rehypeToc, rehypeHeading]),
    'a false entry of a list is left out where the list becomes a function form');
    // the site's own remarkFortran, with its options: moved first, its options over api's
    const moved = compose({ api: 'a', remarkPlugins: [mine, [F, { root: 'site', api: 'b' }]] }).remarkPlugins(remarkDefaults());
    ok(same(moved, [F, remarkGfm, mine, L, S, remarkStructure]), "the site's own remarkFortran moves first, once");
    eq(optionsOf(moved), { api: 'b', root: 'site' }, 'with its own options over those of api');
    const filled = compose({ api: 'a', remarkPlugins: [[F, { root: 'site' }]] }).remarkPlugins(remarkDefaults());
    eq(optionsOf(filled), { api: 'a', root: 'site' }, "and api's folders where it names none");
    const alone = compose({ remarkPlugins: [mine, F] }).remarkPlugins(remarkDefaults());
    ok(same(alone, [F, remarkGfm, mine, L, S, remarkStructure]) && JSON.stringify(optionsOf(alone)) === '{}',
      "without api, the site's own remarkFortran moves first all the same");
    // a function form: remarkFortran before what it makes, with the options of one it makes, which moves there too, so
    // that a plugin the site puts first sees the code blocks of an embed or an include
    const fn = compose({ api: 'a', remarkPlugins: (v) => [...v, mine] });
    ok(same(fn.remarkPlugins(remarkDefaults()), [F, remarkGfm, L, S, remarkStructure, mine]), 'a function form: remarkFortran before what it makes');
    const theirs = compose({ api: 'a', remarkPlugins: (v) => [mine, [F, { root: 'x' }], ...v] }).remarkPlugins(remarkDefaults());
    ok(same(theirs, [F, mine, remarkGfm, L, S, remarkStructure]), 'a function form with its own: that one, moved first');
    eq(optionsOf(theirs), { api: 'a', root: 'x' }, "with its own options over api's, as in a list");
    const without = compose({ remarkPlugins: (v) => [mine, [F, { api: 'b' }], ...v] }).remarkPlugins(remarkDefaults());
    ok(same(without, [F, mine, remarkGfm, L, S, remarkStructure]) && optionsOf(without).api === 'b', 'and without api all the same');
    ok(same(compose({ remarkPlugins: (v) => [mine, ...v] }).remarkPlugins(remarkDefaults()), [mine, remarkGfm, L, S, remarkStructure]),
      'a function form without one, and no api: as it makes it');
    const last = compose({ codeLinks: true, remarkPlugins: (v) => [...v, [F, { api: 'b' }]] }).remarkPlugins(remarkDefaults());
    ok(same(last, [F, remarkGfm, remarkFortranCodeLinks, L, S, remarkStructure]), 'before the plugins of codeLinks and the search levels too');
    const given = remarkDefaults();
    ok(same(compose({ api: 'a', remarkPlugins: (v) => v }).remarkPlugins(given), [F, remarkGfm, L, S, remarkStructure])
      && same(given, [remarkGfm, remarkStructure]), "a function form that gives fumadocs' list back: that list stays as it was");
    eq(compose({ api: 'a', remarkPlugins: () => 'x' }).remarkPlugins(remarkDefaults()), 'x', 'a function form that makes no list: what it makes');
    // two of the site's own, as options put together from two places can have: neither's options are lost
    const two = [[F, { api: 'b', root: 'x', aliases: { a: 1, b: 1 } }], mine, [F, { root: 'y', aliases: { b: 2 } }]];
    eq([two, (v) => [...two, ...v]].map((remarkPlugins) => {
      const both = compose({ api: 'a', remarkPlugins }).remarkPlugins(remarkDefaults());
      return [names(both).filter((p) => p === F).length, optionsOf(both)];
    }), Array(2).fill([1, { api: 'b', root: 'y', aliases: { a: 1, b: 2 } }]),
    "two remarkFortran of the site's own, in a list or a function form: one, the later one's options over the earlier one's");
    eq(optionsOf(compose({ api: 'a', remarkPlugins: [[F, { aliases: 'x' }]] }).remarkPlugins(remarkDefaults())), { api: 'a', aliases: 'x' },
      'aliases that are no object stay as given, for remarkFortran to refuse');
    eq(optionsOf(compose({ remarkPlugins: [[F, { aliases: { a: 1 } }], [F, { aliases: 'x' }]] }).remarkPlugins(remarkDefaults())), { aliases: 'x' },
      'also beside an object');
    const twice = compose({ ...compose({ api: 'a' }), api: 'b' }).remarkPlugins(remarkDefaults());
    ok(same(twice, [F, remarkGfm, L, S, remarkStructure]) && optionsOf(twice).api === 'a', 'withFortran twice: remarkFortran once, as first given');
    const again = compose({ ...compose({ remarkPlugins: (v) => [mine, [F, { root: 'x' }], ...v] }), api: 'b' }).remarkPlugins(remarkDefaults());
    ok(same(again, [F, mine, remarkGfm, L, S, remarkStructure]), "withFortran twice, with the site's own in the first call's function form: once");
    eq(optionsOf(again), { api: 'b', root: 'x' }, "and with the second call's api");
    // without remark-structure: the site's list before the export of valueToExport, which applyMdxPreset puts last
    const exportValues = function exportValues() {};
    ok(same(compose({ api: 'a', remarkStructureOptions: false, valueToExport: ['x'], remarkPlugins: [mine] }).remarkPlugins([remarkGfm, exportValues]),
      [F, remarkGfm, mine, L, exportValues]), 'without remark-structure, before the export of valueToExport');
    ok(same(compose({ api: 'a', remarkStructureOptions: false, remarkPlugins: [mine] }).remarkPlugins([remarkGfm]), [F, remarkGfm, mine, L]),
      'and at the end without it');
    // preset 'minimal': a list, remarkFortran first
    const minimal = compose({ preset: 'minimal', api: 'a', remarkPlugins: [mine] });
    ok(same(minimal.remarkPlugins, [F, mine]) && optionsOf(minimal.remarkPlugins).api === 'a', "preset 'minimal': a list, remarkFortran first");
  }
  {
    const throws = (f) => {
      try {
        f();
        return '';
      } catch (e) {
        return e.message;
      }
    };
    ok(/remark-math and rehype-katex/.test(throws(() => compose({ math: { remarkMath } }))), 'math without rehype-katex says what it needs');
    ok(/options must be an object/.test(throws(() => compose('yes'))), 'options that are not an object');
    ok(/remarkPlugins must be a list or a function/.test(throws(() => compose({ graphs: true, remarkPlugins: 'x' }))), 'a remarkPlugins that is neither');
    ok(/remarkPlugins must be a list or a function/.test(throws(() => compose({ remarkPlugins: 'x' }))),
      'a remarkPlugins that is neither, where the search levels add to it');
    ok(/with preset 'minimal', remarkPlugins must be a list/.test(throws(() => compose({ preset: 'minimal', graphs: true, remarkPlugins: (v) => v }))),
      "preset 'minimal' with a remark function, which MDX cannot take");
    eq(['all', 'Full', 1].map((level) => throws(() => compose({ search: level }))),
      Array(3).fill("withFortran: search must be 'full', 'arguments' or 'entities'"), 'a search level of no name');
    eq([3, '', ['a', ''], { api: 'a' }].map((api) => throws(() => compose({ api }))),
      Array(4).fill('withFortran: api must be a folder or a list of folders, those generate wrote'), 'an api of no folders');
    eq([{ api: 'a' }, {}].map((o) => throws(() => compose({ ...o, preset: 'minimal', remarkPlugins: (v) => v }))),
      Array(2).fill("withFortran: with preset 'minimal', remarkPlugins must be a list"), "preset 'minimal' with a remark function, with api or without");
    ok(/remarkPlugins must be a list or a function/.test(throws(() => compose({ api: 'a', remarkStructureOptions: false, remarkPlugins: 'x' }))),
      'a remarkPlugins that is neither, where remarkFortran goes first');
    eq([{ rehypePlugins: 'x' }, { preset: 'minimal', rehypePlugins: (v) => v }].map((o) =>
      throws(() => compose({ math: { remarkMath, rehypeKatex }, ...o }))), ['withFortran: rehypePlugins must be a list or a function',
      "withFortran: with preset 'minimal', rehypePlugins must be a list"], 'a rehypePlugins that is neither, or a function MDX cannot take, beside math');
  }

  // ---- the module for browsers: none of the package's plugins, in the form that mdx.js gives, which a site may read
  {
    const { withFortran } = await import('../fumadocs/mdx.browser.js');
    const list = remarkDefaults();
    const [none, some] = [withFortran(), withFortran({ api: 'content/docs/api', graphs: true, remarkPlugins: [mine],
      rehypeCodeOptions: { transformers: [notation] } })];
    eq([none, some].map((o) => [o.remarkPlugins(list) === list, o.rehypePlugins(list) === list, o.rehypeCodeOptions]),
      [[true, true, { langs: [], transformers: [] }], [true, true, { langs: [], transformers: [notation] }]],
      "in a browser, functions that return fumadocs' lists, and the site's own code options");
  }

  // ---------------------------------------------------------------- the search levels' plugin, on a tree made by hand
  {
    // only what the plugin reads: positions, names, the heading ids remarkHeading sets
    const at = { start: { line: 1, column: 1, offset: 0 }, end: { line: 1, column: 2, offset: 1 } };
    const el = (name, children = [], attrs = {}, position = at) => ({
      type: 'mdxJsxFlowElement', name, position, children,
      attributes: Object.entries(attrs).map(([k, value]) => ({ type: 'mdxJsxAttribute', name: k, value })),
    });
    const para = (...children) => ({ type: 'paragraph', position: at, children });
    const text = (value) => ({ type: 'text', value });
    const tree = () => ({
      type: 'root',
      children: [
        { type: 'heading', depth: 3, data: { hProperties: { id: 'solve' } }, children: [text('solve')] },
        el('FortranArgs', [el('FortranArg', [para(text('The order. Not this.'))], { name: 'n' }), el('FortranArg', [], { name: 'lda' })]),
        el('FortranArg', [para(text('Alone.'))], { name: 'x' }),
        el('FortranIndex', [para(text('row'))]), el('FortranSource', []), el('FortranGraph', [para(text('a caption'))]),
        el('FortranArgs', [el('FortranArg', [para(text('Made.'))], { name: 'y' }, null)], {}, null),
        el('Callout', [para(text('kept'))]),
      ],
    });
    const run = (level, own) => {
      const t = tree();
      remarkFortranSearch(level === undefined ? undefined : { level })(t, { data: { frontmatter: own === undefined ? {} : { fortran: { search: own } } } });
      return t.children.slice(1).map((n) => n.data?.structuredData?.contents ?? null);
    };
    eq(run(), [null, null, [], [], [], null, null], 'full: argument tables as they are; an index, a source block and a graph give nothing');
    eq(run('arguments'), [[{ heading: 'solve', content: 'n: The order.' }], [{ heading: 'solve', content: 'x: Alone.' }], [], [], [], null, null],
      'arguments: one record per documented argument, under its heading; a node a plugin made (no position) is left be');
    eq(run('entities'), [[], [], [], [], [], null, null], 'entities: argument tables and rows give nothing');
    eq(run('entities', 'arguments')[0], [{ heading: 'solve', content: 'n: The order.' }], "the front matter's level beats the option's");
    eq(run('entities', 'everything')[0], [], 'a front matter level of no name: the option');
    // the source that a plugin shows beside the diagram it draws from a block is a code block without a position
    const code = (value, position) => ({ type: 'code', lang: 'feynman', value, position });
    const drawn = (...children) => ({ type: 'root', children: [el('FortranArg', children, { name: 'c' })] });
    const record = (t) => (remarkFortranSearch({ level: 'arguments' })(t, {}), t.children[0].data.structuredData.contents);
    eq([record(drawn(el('Tabs', [code('propagator dressed')], {}, undefined), para(text('The dressed line.')))),
      record(drawn(code('propagator dressed', at), para(text('The dressed line.')))), record(drawn(code('propagator dressed')))],
    [[{ content: 'c: The dressed line.' }], [{ content: 'c: propagator dressed' }], []],
    'a code block that a plugin made is no text of an argument, one in its doc comment is');
  }

  // ---------------------------------------------------------------- fortranPageSchema
  {
    // a stand-in for Zod's pageSchema: title is required, and fields it does not know are dropped
    const issue = (message, path) => ({ issues: [{ message, path }] });
    const check = (v) => (typeof v?.title === 'string' ? { value: { title: v.title } } : issue('Required', ['title']));
    const base = { '~standard': { version: 1, vendor: 'stand-in', validate: check } };
    const async = { '~standard': { version: 1, vendor: 'stand-in', validate: async (v) => check(v) } };
    const schema = wrapSchema(base);
    eq([schema['~standard'].version, schema['~standard'].vendor], [1, 'fumadocs-fortran'], 'a Standard Schema of its own');
    const fortran = { kind: 'module', toc: { solve: 'subroutine', dense_matrix: 'type' } };
    eq(schema['~standard'].validate({ title: 'm', fortran, other: 1 }), { value: { title: 'm', fortran } }, 'keeps fortran, drops what the base drops');
    eq(schema['~standard'].validate({ title: 'Intro' }), { value: { title: 'Intro' } }, 'a page without fortran is the base\'s');
    eq(await wrapSchema(async)['~standard'].validate({ title: 'm', fortran }), { value: { title: 'm', fortran } }, 'an async base');
    // a base that takes no keys but its own, as Zod's strictObject, with one issue for them all, and one that wants the field
    const others = (v) => Object.keys(v).filter((key) => key !== 'title');
    const strictly = (v) => (others(v).length ? issue(`Unrecognized: ${others(v)}`, []) : check(v));
    const said = async (validate, value) => {
      const result = await wrapSchema({ '~standard': { version: 1, vendor: 'stand-in', validate } })['~standard'].validate(value);
      return result.value ?? result.issues.map((i) => [i.message, ...i.path].join(' '));
    };
    for (const validate of [strictly, async (v) => strictly(v)]) {
      eq(await Promise.all([{ title: 'm', fortran }, { title: 'm', other: 1, fortran }, { title: 'm', fortran: { kind: 3 } }, { title: 'm' }]
        .map((v) => said(validate, v))),
      [{ title: 'm', fortran }, ['Unrecognized: other'], ['Expected a string fortran kind'], { title: 'm' }],
      'a base that refuses other keys takes the field, and no other');
    }
    for (const path of ['fortran', { key: 'fortran' }]) {
      const wants = (v) => {
        const issues = [...(check(v).issues ?? []), ...(v.fortran ? [] : issue('Required', [path]).issues)];
        return issues.length ? { issues } : check(v);
      };
      eq((await Promise.all([{ title: 'm', fortran }, { fortran }].map((v) => said(wants, v)))),
        [{ title: 'm', fortran }, ['Required title']], 'a base that wants the field gets it');
    }
    // and one that has a rule about the field: of its kinds, or of what else a generated page has to have
    for (const path of [['fortran', 'kind'], ['fortran'], ['title'], []]) {
      const limits = (v) => (v.fortran?.kind === 'program' ? issue('No programs', path) : strictly({ title: v.title }));
      eq(await Promise.all([limits, async (v) => limits(v)].flatMap((validate) => [{ kind: 'program' }, { kind: 'module' }]
        .map((f) => said(validate, { title: 'm', fortran: f })))), [1, 2].flatMap(() => [[['No programs', ...path].join(' ')],
        { title: 'm', fortran: { kind: 'module' } }]), `a base's own rule about the field holds, told of ${path.join('.') || 'the page'}`);
    }
    // an issue without a path, which Standard Schema allows
    const no = { issues: [{ message: 'No' }] };
    eq(await wrapSchema({ '~standard': { version: 1, vendor: 'stand-in', validate: () => no } })['~standard'].validate({ fortran }), no,
      'an issue that has no path is told as it is');
    eq(schema['~standard'].validate({ title: 'm', fortran: { toc: [] } }), issue('Expected an object of anchors and kinds', ['fortran', 'toc']), 'a toc that is no object');
    eq(schema['~standard'].validate({ title: 'm', fortran: { kind: 3 } }), issue('Expected a string', ['fortran', 'kind']), 'a kind that is no string');
    eq(schema['~standard'].validate({ title: 'm', fortran: { toc: { a: 1 } } }), issue('Expected a string', ['fortran', 'toc', 'a']), 'a kind in toc that is no string');
    eq(schema['~standard'].validate({ fortran: 'x' }).issues.map((i) => i.path.join('.')), ['title', 'fortran'], "the base's issues and the field's");
    // the search level, and the fields of a split unit's index and part pages
    const index = { kind: 'module', split: true, toc: {}, search: 'entities' };
    const part = { kind: 'module', part: 'big', toc: { mean: 'interface' }, search: 'arguments' };
    eq([index, part, { search: 'full' }].map((f) => schema['~standard'].validate({ title: 'm', fortran: f })),
      [index, part, { search: 'full' }].map((f) => ({ value: { title: 'm', fortran: f } })), 'keeps search, split and part');
    eq(schema['~standard'].validate({ title: 'm', fortran: { search: 'all' } }),
      issue("Expected 'full', 'arguments' or 'entities'", ['fortran', 'search']), 'a search level of no name');
    eq(schema['~standard'].validate({ title: 'm', fortran: { part: 2 } }), issue('Expected a string', ['fortran', 'part']), 'a part that is no string');
    eq(schema['~standard'].validate({ title: 'm', fortran: { split: 'yes' } }), issue('Expected true or false', ['fortran', 'split']),
      'a split that is no boolean');
    const fn = wrapSchema((context) => (context.ok ? base : null));
    ok(typeof fn === 'function' && fn({ ok: true })['~standard'].vendor === 'fumadocs-fortran', "a function of fumadocs-mdx's context gives one");
    let msg = '';
    try {
      wrapSchema({});
    } catch (e) {
      msg = e.message;
    }
    ok(/pageSchema from fumadocs-core\/source\/schema/.test(msg), 'no schema: it says what to give');
    // ArkType's schemas are functions
    const callable = wrapSchema(Object.assign((v) => check(v), base));
    eq(await callable['~standard']?.validate({ title: 'm', fortran }), { value: { title: 'm', fortran } },
      'a schema that is a function itself is a schema');
  }

  // ---------------------------------------------------------------- fortranPlugin and the components (React)
  const React = await optional('react');
  const server = await optional('react-dom/server');
  if (!React || !server) {
    console.log('fortranPlugin and component checks skipped: react and react-dom are not installed');
    return;
  }
  const { renderToStaticMarkup } = server;
  const { fortranPlugin } = await import('../fumadocs/source.js');
  const html = (node) => renderToStaticMarkup(React.createElement(React.Fragment, null, node));
  {
    const plugin = fortranPlugin();
    const kindsOf = (transform) => ['file', 'folder', 'root'].map((name) => typeof transform[name]);
    eq([plugin.name, plugin.enforce, typeof plugin.transformStorage, ...kindsOf(plugin.transformPageTree)],
      ['fumadocs-fortran', 'pre', 'function', 'function', 'function', 'function'], 'a loader plugin that runs first');
    eq([fortranPlugin({ toc: false }).transformStorage, fortranPlugin({ sidebar: false }).transformPageTree], [undefined, undefined],
      'toc: false and sidebar: false leave their parts out');
    eq(kindsOf(fortranPlugin({ sidebar: { group: 0 } }).transformPageTree), ['function', 'undefined', 'undefined'],
      'sidebar: { group: 0 } keeps the letters and leaves runs whole');
    const groupError = (group) => {
      try {
        fortranPlugin({ sidebar: { group } });
        return '';
      } catch (e) {
        return `${e.name}: ${e.message}`;
      }
    };
    eq([-1, 1.5, '60', null].map(groupError),
      Array(4).fill('TypeError: fortranPlugin: sidebar.group must be a whole number of pages, or 0 to keep runs whole'), 'a group of no size');

    // the page data as fumadocs-mdx gives it: toc a getter that runs the page when first read
    let reads = 0;
    const lazyToc = (items) => {
      const data = { title: 'solver_kernels', fortran: { kind: 'module', toc: { solve: 'subroutine', 'operator-plus': 'interface' } } };
      Object.defineProperty(data, 'toc', {
        enumerable: true, configurable: true, get() {
          reads++;
          return items;
        },
      });
      return data;
    };
    const items = [{ title: 'solve', url: '#solve', depth: 3 }, { title: 'operator(+)', url: '#operator-plus', depth: 3 }, { title: 'Types', url: '#types', depth: 2 }];
    const page = lazyToc(items);
    const intro = { title: 'Intro', toc: items };
    let loads = 0;
    const asyncPage = {
      title: 'gtsv',
      fortran: { kind: 'procedures', toc: { solve: 'subroutine' } },
      load() {
        loads++;
        return Promise.resolve(lazyToc(items));
      },
    };
    // pages whose data getPage(slugs, { props }) makes again, with dataAt: as fumadocs-mdx does, which runs the page
    // again for the props, eager and async, as a copy, whose toc has its letters, as the same data, and not at all
    const { load, ...unloaded } = asyncPage;
    const again = [
      ['api/eager.mdx', lazyToc(items), () => lazyToc(items)],
      ['api/async.mdx', { ...unloaded, load }, (params, { data }) => ({ ...data, load: async () => lazyToc(items) })],
      ['api/copy.mdx', lazyToc(items), (params, { data }) => ({ ...data, title: params.title })],
      ['api/same.mdx', lazyToc(items), function same() {
        return this.data;
      }],
      ['api/none.mdx', lazyToc(items), () => undefined],
    ];
    const files = new Map([...again.map(([path, data, dataAt]) => [path, { format: 'page', data, dataAt }]),
      ['api/solver_kernels.mdx', { format: 'page', data: page }], ['index.mdx', { format: 'page', data: intro }],
      ['api/gtsv.mdx', { format: 'page', data: asyncPage }], ['api/meta.json', { format: 'meta', data: { pages: [] } }]]);
    const storage = { getFiles: () => [...files.keys()], read: (p) => files.get(p) };
    plugin.transformStorage({ storage });
    eq(reads, 0, 'the table of contents is not read when the loader is made');
    const toc = page.toc;
    eq([reads, page.toc === toc], [1, true], 'it is read once, when first asked for, and kept');
    eq(toc.map((i) => html(i.title)), [
      '<span class="fdf-toc"><span class="fdf-toc-kind fdf-toc-subroutine" aria-hidden="true">s</span> <span class="fdf-toc-name">solve</span></span>',
      '<span class="fdf-toc"><span class="fdf-toc-kind fdf-toc-interface" aria-hidden="true">i</span> <span class="fdf-toc-name">operator(+)</span></span>',
      'Types'], 'the entries get their letters, a heading without a kind none');
    ok(intro.toc === items, 'a page without fortran keeps its table of contents');
    const letters = (list) => list.map((i) => html(i.title).split('fdf-toc-kind').length - 1);
    const wrapped = () => [Object.getOwnPropertyDescriptor(page, 'toc').get, asyncPage.load,
      ...again.map(([path]) => storage.read(path).dataAt)];
    const first = wrapped();
    fortranPlugin().transformStorage({ storage });
    eq(letters(page.toc), [1, 1, 0], 'a second loader adds no second letter');
    ok(wrapped().every((fn, i) => fn === first[i]), 'and nothing of its own to a page that has the letters');
    const at = (path) => storage.read(path).dataAt({ title: 'copy' }, { props: {}, data: storage.read(path).data });
    reads = 0;
    const eager = at('api/eager.mdx');
    eq([reads, letters(eager.toc), reads], [0, [1, 1, 0], 1],
      'a page made again for props has its letters, and its table of contents is read when asked for');
    eq(letters((await at('api/async.mdx').load()).toc), [1, 0, 0], "and so has what an async page's load() then gives");
    const copy = at('api/copy.mdx');
    eq([copy.title, letters(copy.toc)], ['copy', [1, 1, 0]], 'a copy of data with letters gets no second ones');
    eq([letters(at('api/same.mdx').toc), at('api/none.mdx')], [[1, 1, 0], undefined],
      'nor does the data itself, and none stays none');
    ok(!('dataAt' in storage.read('api/solver_kernels.mdx')), 'a page that cannot be made again is left so');
    {
      const dataAt = () => lazyToc(items);
      const kept = [Object.freeze({ format: 'page', data: lazyToc(items), dataAt }),
        { format: 'page', data: lazyToc(items), get dataAt() { return dataAt; } }];
      fortranPlugin().transformStorage({ storage: { getFiles: () => [0, 1], read: (i) => kept[i] } });
      eq(kept.map(({ data }) => letters(data.toc)), Array(2).fill([1, 1, 0]), 'files that cannot be changed: their own data has the letters');
    }
    const [a, b] = await Promise.all([asyncPage.load(), asyncPage.load()]);
    eq([loads, a === b, html(a.toc[0].title).includes('fdf-toc-subroutine')], [1, true, true], "an async page's load() gives the letters, and loads once");

    // the sidebar
    const file = plugin.transformPageTree.file;
    const ctx = { storage };
    const node = (name, icon) => ({ type: 'page', name, url: `/docs/${name}`, ...(icon === undefined ? {} : { icon }) });
    eq(html(file.call(ctx, node('solver_kernels'), 'api/solver_kernels.mdx').icon),
      '<span class="fdf-nav-kind fdf-nav-module" aria-hidden="true">mod</span>', 'a module page: mod in the place of its icon');
    eq(html(file.call(ctx, node('gtsv'), 'api/gtsv.mdx').icon),
      '<span class="fdf-nav-kind fdf-nav-procedures" aria-hidden="true">proc</span>', 'a page of procedures: proc');
    eq(file.call(ctx, node('solver_kernels', 'Box'), 'api/solver_kernels.mdx').icon, 'Box', 'a page with an icon keeps it');
    eq('icon' in file.call(ctx, node('intro'), 'index.mdx'), false, 'a page without fortran gets none');
    eq('icon' in file.call(ctx, node('x')), false, 'a node without a file gets none');
    // entries that no page tree has yet
    const odd = { type: 'root', children: ['text', null, { type: 'folder' }] };
    const { folder, root } = plugin.transformPageTree;
    eq(root.call(ctx, folder.call(ctx, structuredClone(odd))), odd, 'entries of no known kind stay as they are');
    // a loader that hands its storage over in another way
    const page60 = { type: 'folder', children: Array.from({ length: 61 }, (_, i) => ({ ...node(`p${i}`), $ref: 'api/gtsv.mdx' })) };
    for (const context of [undefined, {}]) {
      eq([file.call(context, node('gtsv'), 'api/gtsv.mdx'), folder.call(context, structuredClone(page60)),
        root.call(context, structuredClone(page60))], [node('gtsv'), page60, page60],
      `${context ? 'no storage' : 'no context'}: the page tree stays as it is`);
    }
    // a part of a split unit (sidebar option B): named by its range, under its unit's folder, which has the letter
    files.set('api/big/mean.mdx', { format: 'page', data: { title: 'big: mean to median', fortran: { kind: 'module', part: 'big' } } });
    files.set('api/big/var.mdx', { format: 'page', data: { title: 'big: var', fortran: { kind: 'module', part: 'big' } } });
    const partNode = (p) => file.call(ctx, node(storage.read(p).data.title), p);
    eq([partNode('api/big/mean.mdx'), partNode('api/big/var.mdx')].map((n) => [n.name, 'icon' in n]),
      [['mean to median', false], ['var', false]], 'a part: its range, or its one name, for a name, and no letter');
  }

  // the sidebar through fumadocs-core's loader, on files in memory
  const fumadocsSource = await optional('fumadocs-core/source');
  if (!fumadocsSource?.loader) {
    console.log("sidebar checks with fumadocs-core's loader skipped: fumadocs-core is not installed");
  } else {
    const { loader } = fumadocsSource;
    const pageFile = (path, title, fortran) => ({ type: 'page', path, data: { title, ...(fortran ? { fortran } : {}) } });
    const modules = (n, name = (i) => `m${String(i).padStart(3, '0')}`) => Array.from({ length: n }, (_, i) => name(i));
    // a reference folder: an overview, a separator, the modules, then a separator and a program
    const reference = (list, extra = [], pages = ['index', '---Modules---', ...list, '---Programs---', 'prog']) => [
      { type: 'meta', path: 'api/meta.json', data: { title: 'API', pages } },
      pageFile('api/index.mdx', 'API reference', { search: 'full' }),
      ...list.map((m) => pageFile(`api/${m}.mdx`, m, { kind: 'module', toc: {} })),
      pageFile('api/prog.mdx', 'prog', { kind: 'program', toc: {} }),
      ...extra,
    ];
    const tree = (files, options) => loader({ baseUrl: '/docs', source: { files }, plugins: [fortranPlugin(options)] }).pageTree;
    const api = (t) => t.children.find((n) => n.type === 'folder' && n.$id === 'api');
    const shape = (nodes) => nodes.map((n) => (n.type === 'separator' ? `--- ${n.name}`
      : n.type === 'folder' ? `${n.name} (${n.children.length})` : n.name));
    const urls = (nodes) => nodes.flatMap((n) => (n.type === 'folder' ? [n.index?.url, ...urls(n.children)].filter(Boolean)
      : n.type === 'page' ? [n.url] : []));

    const list = modules(130);
    const grouped = api(tree(reference(list)));
    eq(shape(grouped.children), ['API reference', '--- Modules', 'm00–m05 (60)', 'm0–m1 (60)', 'm120–m129 (10)', '--- Programs', 'prog'],
      '130 pages between separators: folders of 60, 60 and 10, in order, named by their range; the separators kept');
    const folders = grouped.children.filter((n) => n.type === 'folder');
    eq(folders.map((f) => [f.$id, f.defaultOpen, f.index]), [['fortran-range:api/m000.mdx', false, undefined],
      ['fortran-range:api/m060.mdx', false, undefined], ['fortran-range:api/m120.mdx', false, undefined]],
    "each folder's $id from its first page's, closed but for the one that holds the page shown, and no page of its own");
    eq(urls(folders), list.map((m) => `/docs/api/${m}`), 'the pages in their order, at their URLs');
    ok(folders[0].children.every((n) => n.icon), 'the pages keep their letters');
    const plain = loader({ baseUrl: '/docs', source: { files: reference(list) } }).pageTree;
    eq(urls(api(plain).children), urls(grouped.children), "the sidebar's pages are those without the plugin, in the same order");
    eq(JSON.stringify(api(tree(reference(list))).children.map((n) => n.$id)), JSON.stringify(grouped.children.map((n) => n.$id)),
      'the same $ids on a second loader');
    const elsewhere = tree([...reference(list), { type: 'meta', path: 'meta.json', data: { pages: ['guide', 'api'] } }, pageFile('guide.mdx', 'Guide')]);
    eq(api(elsewhere).children.filter((n) => n.type === 'folder').map((f) => f.$id), folders.map((f) => f.$id),
      'and with a page added elsewhere');

    const sixty = api(tree(reference(modules(60))));
    eq(shape(sixty.children), ['API reference', '--- Modules', ...modules(60), '--- Programs', 'prog'], 'a run of 60: nothing changes');
    eq(shape(api(tree(reference(list), { sidebar: { group: 50 } })).children).slice(2, 5), ['m00–m04 (50)', 'm05–m09 (50)', 'm10–m12 (30)'],
      'sidebar: { group: 50 }: folders of 50');
    eq(shape(api(tree(reference(list), { sidebar: { group: 65 } })).children).slice(2, 5), ['m00–m06 (65)', 'm0–m1 (65)', '--- Programs'],
      'a run of two full folders: no empty third');
    eq(shape(api(tree(reference(modules(70, (i) => `${i % 2 ? 'M' : 'm'}${String(i).padStart(3, '0')}`)))).children).slice(2, 4),
      ['m00–M05 (60)', 'm060–M069 (10)'], "a folder's name: the first letters that differ in more than their case");
    eq(shape(api(tree(reference(list), { sidebar: { group: 0 } })).children).length, 134, 'group: 0 keeps the run whole');
    eq(shape(api(tree(reference(list), { sidebar: false })).children).length, 134, 'sidebar: false leaves the sidebar as it is');
    // another entry ends a run: a page written by hand, here among 140 modules
    const split = [...modules(70), 'guide', ...modules(70, (i) => `n${String(i).padStart(3, '0')}`)];
    const hand = api(tree(reference(split.filter((m) => m !== 'guide'), [pageFile('api/guide.mdx', 'Guide')],
      ['index', ...split, '---Programs---', 'prog'])));
    eq(shape(hand.children), ['API reference', 'm00–m05 (60)', 'm060–m069 (10)', 'Guide', 'n00–n05 (60)', 'n060–n069 (10)', '--- Programs', 'prog'],
      'a page that is not generated ends a run, as a separator does');
    // pages that another folder claims while the tree is built, after the reference's own folder is done: each is
    // listed once, where it is without the plugin
    const meta = (folder, data) => ({ type: 'meta', path: `${folder}meta.json`, data });
    const claims = {
      pagesIndex: [meta('work/', { pagesIndex: '../api/m005' })],
      'a path among its pages': [meta('work/', { pages: ['../api/m005', '...'] })],
      'the entries of the folder, in two others': [meta('', { pages: ['...api', 'work'] }),
        meta('work/', { pages: ['...../api'] })],
    };
    for (const [how, metas] of Object.entries(claims)) {
      const files = [...reference(list, [], ['index', '...']), pageFile('work/own.mdx', 'Own'), ...metas];
      const listed = urls(tree(files).children);
      eq([listed, new Set(listed).size], [urls(tree(files, { sidebar: false }).children), listed.length],
        `pages claimed by another folder, ${how}: listed once, in the order without the plugin`);
      if (how === 'pagesIndex') {
        eq(shape(api(tree(files)).children), ['API reference', 'm00–m06 (60)', 'm0–m1 (60)', 'm–p (10)'],
          "and the folders of the reference's own hold the others");
      }
    }
    // the builder deletes $ref, which says what an entry is, before the tree is done; a plugin can make its nodes anew
    const others = (options, ...plugins) => shape(api(loader({
      baseUrl: '/docs', source: { files: reference(list) }, plugins: [fortranPlugin(), ...plugins], ...options,
    }).pageTree).children);
    eq(others({ pageTree: { noRef: true } }), shape(grouped.children), 'pageTree: { noRef: true }: the same folders');
    const copies = { folder: (node) => ({ ...node, children: node.children.map((item) => ({ ...item })) }) };
    eq(others({}, { transformPageTree: copies }), shape(grouped.children),
      "and beside a plugin that copies a folder's entries");
    // the letters of a page made again for props, in the versions whose getPage takes them
    const solver = (title) => ({
      ...pageFile('', title, { kind: 'module', toc: { solve: 'subroutine' } }).data,
      toc: [{ title: 'solve', url: '#solve', depth: 3 }],
    });
    const dataAt = (_, { props }) => solver(props.title);
    const file = { type: 'page', path: 'solver.mdx', data: solver('solver'), dataAt };
    const { data } = loader({ baseUrl: '/docs', source: { files: [file] }, plugins: [fortranPlugin()] })
      .getPage(['solver'], { props: { title: 'again' } }) ?? {};
    if (data?.title !== 'again') console.log('getPage(slugs, { props }) skipped: fumadocs-core takes no props there');
    else ok(html(data.toc[0].title).includes('fdf-toc-subroutine'), 'getPage(slugs, { props }): the letters');
    // names: as many first letters as tell the first and last apart
    const lapack = ['abs', 'cos', 'gbtrf', 'gesv', 'gesvx'];
    eq(shape(api(tree(reference(lapack), { sidebar: { group: 2 } })).children).slice(2, 5), ['a–c (2)', 'gb–ge (2)', 'gesvx (1)'],
      'the folders a–c and gb–ge, and the name itself for one page');

    // a split unit, sidebar option B: a folder listing its parts, with the unit's index page as its own; in a run, it
    // counts as one of the generated pages
    const unit = [
      { type: 'meta', path: 'api/big/meta.json', data: { title: 'big', pages: ['alpha', 'echo'] } },
      pageFile('api/big/index.mdx', 'big', { kind: 'module', split: true, toc: {} }),
      pageFile('api/big/alpha.mdx', 'big: alpha to delta', { kind: 'module', part: 'big', toc: { alpha: 'type' } }),
      pageFile('api/big/echo.mdx', 'big: echo', { kind: 'module', part: 'big', toc: { echo: 'subroutine' } }),
    ];
    const small = api(tree(reference(['a', 'big', 'c'].filter((m) => m !== 'big'), unit, ['index', '---Modules---', 'a', 'big', 'c'])));
    const big = small.children.find((n) => n.type === 'folder');
    eq([big.name, big.index?.url, html(big.icon), big.children.map((n) => [n.name, n.url, 'icon' in n && n.icon !== undefined])],
      ['big', '/docs/api/big', '<span class="fdf-nav-kind fdf-nav-module" aria-hidden="true">mod</span>',
        [['alpha to delta', '/docs/api/big/alpha', false], ['echo', '/docs/api/big/echo', false]]],
      "a split unit: a folder at the unit's URL with its letter, its parts named by their range, without letters");
    const withUnit = api(tree(reference([...modules(60), 'big'].filter((m) => m !== 'big'), unit, ['index', '---Modules---', ...modules(60), 'big'])));
    eq(shape(withUnit.children), ['API reference', '--- Modules', 'm00–m05 (60)', 'big (1)'],
      'a split unit in a run of 61: one of its entries');
  }

  // createFortranComponents: the links to the site's pages through href
  {
    const { createFortranComponents, fortranComponents } = await import('../react/index.js');
    const plain = createFortranComponents();
    ok(Object.keys(plain).join() === Object.keys(fortranComponents).join() && plain.FortranRef === fortranComponents.FortranRef,
      'without href, the components as they are');
    const c = createFortranComponents({ href: (link) => `/base${link}/` });
    const h = React.createElement;
    const ref = html(h(c.FortranRef, { href: '/docs/api/m#t', title: 'type t' }, 't'));
    ok(ref.includes('href="/base/docs/api/m#t/"'), `FortranRef's link to the site: ${ref}`);
    ok(html(h(c.FortranRef, { href: 'https://www.netlib.org/lapack/', title: 'x' }, 'x')).includes('href="https://www.netlib.org/lapack/"'),
      'a link elsewhere stays');
    ok(html(h(c.FortranRef, { href: '//cdn.example/x', title: 'x' }, 'x')).includes('href="//cdn.example/x"'), 'so does //');
    ok(html(h(c.FortranSource, { file: 'src/m.f90', href: '/src/m.f90' })).includes('href="/base/src/m.f90/"'), "FortranSource's link");
    for (const refs of [{ t: { href: '/docs/api/m#t', title: 'type t' } }, JSON.stringify({ t: { href: '/docs/api/m#t', title: 'type t' } })]) {
      const row = html(h(c.FortranArg, { name: 'x', type: 'type(t)', refs }));
      ok(row.includes('href="/base/docs/api/m#t/"'), `FortranArg's refs, ${typeof refs === 'string' ? 'as JSON text' : 'as an object'}`);
    }
    ok(html(h(c.FortranArg, { name: 'x', type: 'type(t)', refs: 'not json' })).includes('fdf-arg'), 'refs that are not JSON are left to FortranArg');
  }

  // ---------------------------------------------------------------- the Mermaid component (React and Pele)
  if (!(await optional('pele'))) {
    console.log('Mermaid checks skipped: pele is not installed');
  } else {
    const { Mermaid } = await import('../react/mermaid.js');
    const h = React.createElement;
    const chart = 'graph LR\n  a["solver_kernels"] --> b["solver_kernels_lapack"]\n  click a href "/docs/api/solver_kernels"\n  click b href "https://example.org/x"';
    const one = html(h(Mermaid, { chart }));
    ok(/^<div class="fdf-mermaid not-prose"><svg[^>]*class="pele/.test(one), 'one diagram, as SVG, in a block that is not prose');
    ok(one.includes('href="/docs/api/solver_kernels"'), 'its links as Pele writes them');
    const moved = html(h(Mermaid, { chart, href: (link) => `/base${link}/` }));
    ok(moved.includes('href="/base/docs/api/solver_kernels/"') && moved.includes('href="https://example.org/x"'),
      'href rewrites the links to the site, and only those');
    const wide = 'graph LR\n' + Array.from({ length: 9 }, (_, i) => `  n${i}["node number ${i}"] --> n${i + 1}["node number ${i + 1}"]`).join('\n');
    const two = html(h(Mermaid, { chart: wide, narrow: 320 }));
    ok(/^<div class="fdf-mermaid fdf-mermaid-two not-prose"><div class="fdf-mermaid-wide"><svg[\s\S]*<div class="fdf-mermaid-narrow"><svg/.test(two),
      'narrow: a second layout for a narrow column');
    ok((two.match(/<svg/g) ?? []).length === 2, 'two diagrams, no more');
    // a browser measures the labels with its own fonts, so its drawing is not the server's to the last digit
    const quiet = [];
    const Seen = (props) => {
      const el = Mermaid(props);
      for (const { props: p } of [el, ...[el.props.children ?? []].flat()]) {
        if (p.dangerouslySetInnerHTML) quiet.push(p.suppressHydrationWarning);
      }
      return el;
    };
    html(h('div', null, h(Seen, { chart }), h(Seen, { chart: wide, narrow: 320 })));
    eq(quiet, [true, true, true], 'React warns of no diagram where a page renders in the browser too');
    const bad = html(h(Mermaid, { chart: 'this is <not> a diagram' }));
    eq(bad, '<figure class="fdf-mermaid-code not-prose"><figcaption>Mermaid</figcaption><pre><code>this is &lt;not&gt; a diagram</code></pre></figure>',
      'a diagram Pele cannot draw: its code');
  }

  // ---------------------------------------------------------------- withFortran with fumadocs-core, through MDX
  const real = await optional('../fumadocs/mdx.js');
  const preset = await optional('fumadocs-mdx/config');
  const mdx = await optional('@mdx-js/mdx');
  const math = await optional('remark-math');
  const katex = await optional('rehype-katex');
  if (!real || !preset || !mdx) {
    console.log('withFortran checks with fumadocs-core skipped: fumadocs-core, fumadocs-mdx or @mdx-js/mdx is not installed');
    return;
  }
  // maths, where the site's packages for it are installed
  const withMath = math && katex ? { math: { remarkMath: math.default, rehypeKatex: katex.default } } : {};
  if (!math || !katex) {
    console.log('withFortran checks of maths, graphs and code skipped: remark-math or rehype-katex is not installed');
  } else {
    const options = real.withFortran({ math: { remarkMath: math.default, rehypeKatex: katex.default }, graphs: true });
    const processor = await preset.applyMdxPreset(options)('runtime');
    const source = [
      '## Solve [#solve]', '',
      'The norm $\\norm{x}$ and', '', '$$', 'x^2', '$$', '',
      '```fortran', '!$omp parallel do', 'do i = 1, n', 'end do', '```', '',
      '```mermaid', 'graph LR', '  a --> b', '```', '',
      '<FortranRef href="/docs/api/m#t" title="type t">t</FortranRef>',
    ].join('\n');
    const file = await mdx.compile(source, processor);
    const js = String(file);
    ok(js.includes('Mermaid') && js.includes('chart'), 'graphs: the ```mermaid block is a Mermaid element');
    ok(js.includes('katex') && !js.includes('katex-error'), 'maths: set by KaTeX, with the macros (\\norm)');
    ok(js.includes('fdf-directive'), 'Fortran code: the directive line is marked');
    ok(!js.includes('language-math'), 'the maths block is not highlighted as code');
    const structured = file.data.structuredData ?? null;
    const text = JSON.stringify(structured ?? {});
    ok(structured !== null && !/<FortranRef/.test(text), `search: the FortranRef gives its text, not its tag: ${text.slice(0, 200)}`);
  }

  // ---------------------------------------------------------------- the search levels, through fumadocs-mdx's pipeline
  // A page as fumadocs-mdx compiles a collection's: the VFile carries the validated front matter, which the remark
  // plugins see (SPIKE.md: so on 16.18.4 with fumadocs-mdx 15.5.3, and on 16.19.4 with 15.6.3, where remark-structure
  // takes a node's data.structuredData and skips its children).
  const version = fumadocsVersion();
  if (!version || !atLeast(version, [16, 18, 4])) {
    console.log(`search level checks skipped: fumadocs-core ${version?.join('.') ?? '(no version)'} is older than 16.18.4, the oldest where SPIKE.md saw them work`);
    return;
  }
  {
    const page = [
      '## Subroutines [#subroutines]', '',
      '### solve [#solve]', '',
      'Solves `A x = b` for $x$. It overwrites b.', '',
      '<FortranArgs columns="type shape intent">',
      '<FortranArg name="A" type="real(dp)" dims="(:,:)" intent="in">', '',
      '*A is DOUBLE PRECISION array, dimension (LDA,N).*', '',
      'On entry, the N-by-N matrix [`A`](/docs/api/m#a) (a <FortranRef href="/docs/api/m#t" title="type t">`t`</FortranRef>). On exit, its factors.', '',
      '</FortranArg>',
      '<FortranArg name="info" type="integer" intent="out">', '',
      '```text', '= 0:  successful exit', '< 0:  if INFO = -i', '```', '',
      '</FortranArg>',
      '<FortranArg name="n" type="integer" intent="in" />',
      '</FortranArgs>', '',
      '<FortranGraph title="Call graph" collapsed>', '', 'A caption.', '', '```mermaid', 'flowchart LR', '  a --> b', '```', '', '</FortranGraph>', '',
      '<FortranSource file="m.f90" line={1}>', '', 'A note.', '', '```f90', 'subroutine solve', 'end', '```', '', '</FortranSource>', '',
      '## Index [#index]', '',
      '<FortranIndex>', '', '| Name | Kind | Summary |', '| --- | --- | --- |',
      '| <span id="x" />[`x`](/docs/api/m/x#x) | subroutine | Does x. |', '', '</FortranIndex>', '',
      '| Name | Kind |', '| --- | --- |', '| `y` | function |', '',
    ].join('\n');
    const records = async (search, level) => {
      const options = real.withFortran({ ...withMath, graphs: true, search });
      const processor = await preset.applyMdxPreset(options)('runtime');
      const frontmatter = { title: 'm', ...(level ? { fortran: { kind: 'module', toc: { solve: 'subroutine' }, search: level } } : {}) };
      const file = await mdx.compile({ value: page, path: 'page.mdx', data: { frontmatter, unstable_runtimeOutputs: true } }, processor);
      return file.data.structuredData;
    };
    const doc = 'Solves `A x = b` for $x$. It overwrites b.';
    const want = {
      full: [doc, '*A is DOUBLE PRECISION array, dimension (LDA,N).*', 'On entry, the N-by-N matrix `A` (a `t`). On exit, its factors.'],
      arguments: [doc, 'A: On entry, the N-by-N matrix `A` (a `t`).', 'info: = 0: successful exit'],
      entities: [doc],
    };
    for (const level of ['full', 'arguments', 'entities']) {
      const sd = await records(undefined, level);
      const text = sd.contents.filter((r) => !r.table);
      eq(text.map((r) => r.content), want[level], `${level}: the records of a page with an argument table, count and text`);
      ok(text.every((r) => r.heading === 'solve'), `${level}: under their heading`);
      eq(sd.headings.map((h) => h.id), ['subroutines', 'solve', 'index'], `${level}: the headings`);
      const rows = sd.contents.filter((r) => r.table).map((r) => r.content);
      ok(rows.length === 1 && rows[0].includes('function') && !rows.some((r) => r.includes('Does x')),
        `${level}: an index table (FortranIndex) is never recorded, another table is: ${JSON.stringify(rows)}`);
      ok(!JSON.stringify(sd).includes('caption') && !JSON.stringify(sd).includes('A note'), `${level}: a graph and a source block give nothing`);
    }
    eq((await records()).contents.filter((r) => !r.table).map((r) => r.content), want.full, 'no level anywhere: full');
    eq((await records('arguments')).contents.filter((r) => !r.table).map((r) => r.content), want.arguments, "withFortran's search, for a page without one");
    eq((await records('entities', 'arguments')).contents.filter((r) => !r.table).map((r) => r.content), want.arguments,
      "the front matter's level beats withFortran's");
    eq((await records('entities', 'full')).contents.filter((r) => !r.table).map((r) => r.content), want.full, 'full in the front matter, too');
  }
}
