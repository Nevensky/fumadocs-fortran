// fumadocs-fortran/source. Typed without fumadocs-core's types, so that it fits any version of them: the plugin is a
// LoaderPlugin of fumadocs-core/source, for loader({ plugins }).

export interface FortranPluginOptions {
  /** Give the generated pages' tables of contents a letter for each entry's kind (default true). */
  toc?: boolean;
  /**
   * The sidebar (default true): the generated pages get a letter for their kind, where they have no icon; the parts of
   * a split unit (`fortran.part`) are named by their range, `<first> to <last>`; and a run of more than `group`
   * generated pages between separators (default 60) becomes folders of at most that many, named by the range of their
   * names (`a–c`, `gb–ge`). `group: 0` keeps runs whole, and `false` leaves the sidebar as it is.
   */
  sidebar?: boolean | { group?: number };
}

/**
 * The loader plugin: the letter of each entry's kind in the generated pages' tables of contents (t type, s subroutine,
 * f function, …), as fortranToc gives it, and in the sidebar the kind of each generated page (mod, smod, prog, bd,
 * proc), the parts of a split unit named by their range, and long runs of generated pages grouped into folders. All
 * read the `fortran` field of a page's frontmatter, which the collection's schema keeps with fortranPageSchema
 * (fumadocs-fortran/mdx). It throws a TypeError for a `sidebar.group` that is not a whole number of at least 0.
 */
export declare function fortranPlugin(options?: FortranPluginOptions): LoaderPlugin;

/** A loader plugin, as fumadocs-core's loader() takes it. */
interface LoaderPlugin {
  name: string;
  enforce?: 'pre' | 'post';
  transformStorage?: (context: { storage: any }) => void;
  transformPageTree?: {
    file?: (this: any, node: any, filePath?: string) => any;
    folder?: (this: any, node: any, folderPath: string, metaPath?: string) => any;
    root?: (this: any, node: any) => any;
  };
}

// only what is exported above is public
export {};
