// fumadocs-mdx/config's applyMdxPreset as fumadocs-mdx 15 and 16 declare it, with unified 11's plugins: what
// types.test.mjs reads mdx.ts with where fumadocs-mdx is not installed.

interface Processor { data(key: string): unknown }
type Plugin = (this: Processor, ...options: any[]) => ((tree: { type: string }, file: object) => unknown) | undefined | void;
interface Preset { plugins?: Pluggable[] | undefined; settings?: { [setting: symbol]: never } | undefined }
type Pluggable = Plugin | [plugin: Plugin, ...options: any[]] | Preset;
type ResolvePlugins = Pluggable[] | ((v: Pluggable[]) => Pluggable[]);
interface Mdx { jsx?: boolean; format?: 'detect' | 'mdx' | 'md' }
type MDXPresetOptions =
  | (Mdx & {
    preset?: 'fumadocs'; remarkPlugins?: ResolvePlugins; rehypePlugins?: ResolvePlugins;
    rehypeCodeOptions?: object | false; remarkHeadingOptions?: { slug?: (root: object, heading: object, text: string) => string };
    remarkImageOptions?: { placeholder?: 'blur' | 'none'; onError?: 'ignore' | ((error: Error) => void) } | false;
    remarkNpmOptions?: { packageManagers?: { name: string; command: (command: string) => string | undefined }[] } | false;
    remarkStructureOptions?: { filterElement?: (node: { name?: string | null }) => boolean } | false;
  })
  | (Mdx & { preset: 'minimal'; remarkPlugins?: Pluggable[] | null; rehypePlugins?: Pluggable[] | null });

export declare function applyMdxPreset(options?: MDXPresetOptions): () => Promise<object>;
