// What a strict site gives withFortran for remarkPlugins and rehypePlugins, and applyMdxPreset with it.
import { applyMdxPreset } from 'fumadocs-mdx/config';
import { withFortran, type FortranMdxOptions } from 'fumadocs-fortran/mdx';
import { fortranRehypeCode, transformerFortranSyntax } from 'fumadocs-fortran/shiki';
import { buildPages, parseSource } from 'fumadocs-fortran';

// output.languages, for a script that writes the pages itself
buildPages(parseSource(''), { languages: ['feynman'] });

type Options = NonNullable<Parameters<typeof applyMdxPreset>[0]>;
type List = Extract<Options['remarkPlugins'], any[]>;
interface Transformer { name?: string; line?: (node: object, line: number) => void }

declare const plugin: (options?: { depth?: number } | null) => (tree: unknown) => void;
declare const list: List;
declare const change: (defaults: List) => List;
declare const options: Options;
declare const flag: boolean;
declare const transformer: Transformer;
const math = { remarkMath: plugin, rehypeKatex: plugin };
const pair = [plugin, { depth: 1 }];
const constant = [plugin, [plugin, { depth: 1 }]] as const;

// the parameter of a function form has a type, alone and beside withFortran's own options
applyMdxPreset(withFortran({ remarkPlugins: (defaults) => [plugin, ...defaults] }));
applyMdxPreset(withFortran({ api: 'content/docs/api', remarkPlugins: (defaults) => [plugin, ...defaults] }));
applyMdxPreset(withFortran({
  math, graphs: true, codeLinks: true,
  remarkPlugins: (defaults) => [...defaults.filter((entry) => entry !== plugin), [plugin, { depth: 1 }]],
  rehypePlugins: (defaults) => change(defaults),
}));

// a list of plugins, not any
applyMdxPreset(withFortran({
  remarkPlugins: (defaults) => {
    // @ts-expect-error
    const none: number = defaults[0];
    return defaults;
  },
  rehypePlugins: (defaults) => {
    // @ts-expect-error
    const none: number = defaults[0];
    return defaults;
  },
}));

// and from applyMdxPreset's own type, where the site names it
const named: Options & FortranMdxOptions = { api: 'a', remarkPlugins: (defaults) => [plugin, ...defaults] };
applyMdxPreset(withFortran(named));
applyMdxPreset(withFortran<Options>({
  api: 'a',
  remarkPlugins: (defaults) => [plugin, ...defaults],
  rehypePlugins: (defaults) => [plugin, ...defaults],
}));

// all that applyMdxPreset takes, and lists that TypeScript has typed before the call
applyMdxPreset(withFortran({ remarkPlugins: [plugin, [plugin, { depth: 1 }], { plugins: [plugin] }, ...list] }));
applyMdxPreset(withFortran({ api: ['a', 'b'], remarkPlugins: list, rehypePlugins: change }));
applyMdxPreset(withFortran({ math, remarkPlugins: [pair], rehypePlugins: constant }));
applyMdxPreset(withFortran({ remarkPlugins: (defaults) => [pair, ...defaults], rehypePlugins: () => constant }));
applyMdxPreset(withFortran({ graphs: true, remarkPlugins: undefined, rehypePlugins: [], jsx: true }));
applyMdxPreset(withFortran({ ...options, api: 'content/docs/api' }));

// its options of one value among few
applyMdxPreset(withFortran({ remarkImageOptions: false, remarkNpmOptions: false, remarkStructureOptions: false, format: 'mdx' }));
applyMdxPreset(withFortran({ remarkImageOptions: { placeholder: 'blur', onError: 'ignore' }, rehypeCodeOptions: false }));
applyMdxPreset(withFortran({ api: 'a', preset: 'minimal', remarkPlugins: [plugin] }));

// and functions whose parameters get their types here: of a plugin in a list, and of the options of fumadocs' plugins
applyMdxPreset(withFortran({
  remarkPlugins: [() => (tree) => { tree.children.length = 0; }, [(depth) => (tree) => { tree.depth = depth; }, 1]],
  rehypePlugins: (defaults) => [...defaults, () => (tree, file) => { file.data.tree = tree; }],
  rehypeCodeOptions: { transformers: [{ name: 'mine', line(node) { this.addClassToHast(node, 'a'); } }, transformer] },
  remarkHeadingOptions: { slug: (root, heading, text) => text },
  remarkImageOptions: { onError(error) { throw error; } },
  remarkNpmOptions: { packageManagers: [{ name: 'npm', command: (command) => command }] },
  remarkStructureOptions: { filterElement: (node) => node.name === 'Card' },
  recmaPlugins: [() => (tree) => { tree.comments = []; }],
  remarkRehypeOptions: { handlers: { mine: (state, node) => state.all(node) } },
}));
applyMdxPreset(withFortran<Options>({
  api: 'a',
  remarkHeadingOptions: { slug: (root, heading, text) => text },
  remarkStructureOptions: { filterElement: (node) => node.name === 'Card' },
}));

// and what it runs, though its type refuses it: conditions in a list, and functions of a list of anything
applyMdxPreset(withFortran({ api: 'a', remarkPlugins: [plugin, flag && plugin, flag ? plugin : null] }));
applyMdxPreset(withFortran({ math, rehypePlugins: (defaults: unknown[]) => [plugin, ...defaults] }));

// a function that changes what withFortran makes, as the page JavaScript API has it for a plugin before remarkFortran
const withMine = (fortran: ReturnType<typeof withFortran>) => ({
  ...fortran,
  remarkPlugins: (defaults: object[]) => [plugin, ...fortran.remarkPlugins(defaults)],
});
applyMdxPreset(withMine(withFortran({ api: 'a' })));

// each of them also beside a function whose parameter gets its type here
applyMdxPreset(withFortran({ remarkPlugins: (defaults) => [plugin, ...defaults], rehypePlugins: [flag && plugin] }));
applyMdxPreset(withFortran({ remarkPlugins: (defaults) => [plugin, ...defaults], rehypePlugins: constant }));
applyMdxPreset(withFortran({ remarkPlugins: null, rehypePlugins: (defaults) => [plugin, ...defaults] }));

// the options of a site without withFortran, for either highlighter
const themes = { light: 'github-light', dark: 'github-dark' };
applyMdxPreset({ rehypeCodeOptions: fortranRehypeCode({ themes }) });
applyMdxPreset({ rehypeCodeOptions: fortranRehypeCode({ themes }, { highlighter: 'highlights', fypp: false }) });
applyMdxPreset({ rehypeCodeOptions: { themes, transformers: [transformerFortranSyntax({ fixedLineLength: 132 })] } });
// @ts-expect-error
fortranRehypeCode({ themes }, { highlighter: 'another' });
