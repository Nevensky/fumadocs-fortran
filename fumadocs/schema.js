// The page schema of fumadocs-fortran/mdx. It imports nothing: fumadocs-mdx 16 and later validate the front matter in
// the site's own bundle, which has no use for the MDX plugins and the grammars.

/** The search levels of a page, richest first: its front matter's `fortran.search`, or withFortran's `search`. */
export const SEARCH_LEVELS = ['full', 'arguments', 'entities'];

export const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** The `fortran` field of a page's frontmatter: { value }, or { issues }. */
function readFortran(data) {
  if (!isObject(data) || data.fortran === undefined) return { value: undefined };
  const f = data.fortran;
  const issue = (message, ...path) => ({ issues: [{ message, path: ['fortran', ...path] }] });
  if (!isObject(f)) return issue('Expected an object, as fumadocs-fortran writes it');
  if (f.kind !== undefined && typeof f.kind !== 'string') return issue('Expected a string', 'kind');
  if (f.toc !== undefined) {
    if (!isObject(f.toc)) return issue('Expected an object of anchors and kinds', 'toc');
    for (const [anchor, kind] of Object.entries(f.toc)) {
      if (typeof kind !== 'string') return issue('Expected a string', 'toc', anchor);
    }
  }
  if (f.search !== undefined && !SEARCH_LEVELS.includes(f.search)) {
    return issue("Expected 'full', 'arguments' or 'entities'", 'search');
  }
  if (f.part !== undefined && typeof f.part !== 'string') return issue('Expected a string', 'part');
  if (f.split !== undefined && typeof f.split !== 'boolean') return issue('Expected true or false', 'split');
  return { value: f };
}

/** What `fn` makes of a schema's result, which can be a promise. */
const after = (result, fn) => (typeof result?.then === 'function' ? result.then(fn) : fn(result));

/**
 * A Standard Schema that validates as `base` does and keeps the `fortran` field, which a schema such as fumadocs'
 * pageSchema drops and a strict one refuses. `base` is a Standard Schema (Zod, Valibot, ArkType, …), or a function of
 * fumadocs-mdx's context that returns one.
 */
export function wrapSchema(base) {
  if (typeof base === 'function' && !('~standard' in base)) return (context) => wrapSchema(base(context));
  const std = base?.['~standard'];
  if (!std || typeof std.validate !== 'function') {
    throw new TypeError('fortranPageSchema: give it the schema of your pages, such as pageSchema from '
      + 'fumadocs-core/source/schema');
  }
  const merge = (result, own) => {
    if (result.issues || own.issues) return { issues: [...(result.issues ?? []), ...(own.issues ?? [])] };
    if (own.value === undefined || !isObject(result.value)) return result;
    return { value: { ...result.value, fortran: own.value } };
  };
  return {
    '~standard': {
      version: 1,
      vendor: 'fumadocs-fortran',
      validate(value, ...rest) {
        const own = readFortran(value);
        const { fortran, ...others } = isObject(value) ? value : {};
        return after(std.validate(value, ...rest), (result) => {
          if (!result.issues || fortran === undefined) return merge(result, own);
          // a schema that takes no other keys refuses the field: what it says without it, unless it wants the field
          return after(std.validate(others, ...rest), (again) => (
            merge((again.issues ?? []).some(({ path }) => (path?.[0]?.key ?? path?.[0]) === 'fortran') ? result : again, own)));
        });
      },
    },
  };
}
