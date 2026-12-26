// The names of Fortran in code blocks.

/**
 * A Fortran block's name on a page: f90, or f77 for fixed form, which every highlighter of fumadocs-core has had; null
 * for another language. `name`, in lower case, is an id of the grammars (fumadocs-fortran/shiki) or a name that doc
 * comments use.
 */
export function fortranLang(name) {
  if (/^(f|for|ftn|f77|fortran77|fortranfixed|fortran-fixed|fortran-fixed-form)$/.test(name)) return 'f77';
  if (/^(fortran|fortran9[05]|fortran20\d\d|fortran-free-form|f9\d|f0\d|f1\d|f2\d|fpp|fypp)$/.test(name)) return 'f90';
  return null;
}
