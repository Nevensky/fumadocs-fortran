// fumadocs-fortran/remark. Typed without unified's and mdast's types, so that it fits any version of them: the plugin
// is a unified attacher, and its transformer takes an mdast tree and a VFile.

/** The options of remarkFortran. */
export interface RemarkFortranOptions {
  /**
   * The folders generate wrote, a folder or a list, relative to the current folder: their manifests
   * (`.fumadocs-fortran.json`) hold the inventories of the references, read when a page first needs them and again
   * when a manifest changes. A name is looked for in the folders in their order, and the first that has it wins.
   */
  api?: string | readonly string[];
  /**
   * FORD's aliases of the site's own, by name, over those of the manifests: `|name|` in a page's text, and in link and
   * image addresses, becomes the text. The manifests give `url` (the reference's root), and what docs.aliases gave.
   */
  aliases?: Readonly<Record<string, string>>;
  /**
   * The folder {!file!} reads from: a file outside it, by its path or through a symbolic link, is not read (default:
   * the current folder).
   */
  root?: string;
}

/**
 * The remark plugin that gives a site's own pages what the generated pages have:
 * - `[[name]]`, `[[name(kind)]]`, `[[name:child]]` and `[[name(kind):child(kind)]]` in text, not code, link to the
 *   entity, with FORD's kinds; one that does not resolve is inline code, with a warning on the file (link-unresolved);
 * - `|alias|` becomes the alias's text, and FORD's `|page|/a/b.html` the page `<|page|>/a/b`;
 * - `{!file!}` on a line of its own becomes the file's content, parsed as the page is: relative to the page, and only
 *   from under `root`, with its relative links and images made relative to the page; a file that is missing, outside
 *   the root or included in itself is a warning on the file, and the line stays as it is;
 * - `<auto-fortran entity="linalg::solve" />`, on a line of its own, becomes the entity's section of its generated
 *   page: its `###` heading up to the next `##` or `###` (a unit's, the head of its page). The entity is a readable
 *   reference, a bare name or `type%binding`, with a FORD kind after it to choose among entities of one name
 *   (`linalg::point(type)`); one it cannot find, or that names several, fails with its name and the page.
 *
 * A generated page, whose front matter has a `fortran` object, is left as it is: generate resolved its links and
 * aliases already, and text of it that still reads as one was escaped in its doc comments.
 *
 * withFortran({ api }) of fumadocs-fortran/mdx places it first among fumadocs' remark plugins, where it must run, before
 * remarkHeading. It throws a TypeError for an option it does not know, or of the wrong type.
 */
export declare function remarkFortran(options?: RemarkFortranOptions): (tree: object, file: object) => Promise<void>;

// only what is exported above is public
export {};
