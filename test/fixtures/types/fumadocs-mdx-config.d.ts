// fumadocs-mdx/config's applyMdxPreset as fumadocs-mdx 15 and 16 declare it, with unified 11's plugins: what
// types.test.mjs reads mdx.ts with where fumadocs-mdx is not installed.

interface Processor { data(key: string): unknown }
type Plugin = (this: Processor, ...options: any[]) => ((tree: { type: string }, file: object) => unknown) | undefined | void;
interface Preset { plugins?: Pluggable[] | undefined; settings?: { [setting: symbol]: never } | undefined }
type Pluggable = Plugin | [plugin: Plugin, ...options: any[]] | Preset;
type ResolvePlugins = Pluggable[] | ((v: Pluggable[]) => Pluggable[]);
type MDXPresetOptions =
  | {
    preset?: 'fumadocs'; jsx?: boolean; remarkPlugins?: ResolvePlugins; rehypePlugins?: ResolvePlugins;
    rehypeCodeOptions?: object | false;
  }
  | { preset: 'minimal'; jsx?: boolean; remarkPlugins?: Pluggable[] | null; rehypePlugins?: Pluggable[] | null };

export declare function applyMdxPreset(options?: MDXPresetOptions): () => Promise<object>;
