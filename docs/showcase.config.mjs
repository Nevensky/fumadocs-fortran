// The Showcase's configuration: the reference of examples/modern, which docs/scripts/gen-showcase.mjs generates, and
// which `fumadocs-fortran generate --config docs/showcase.config.mjs` writes too. `root` is the repository's top
// folder, against this file's folder; every other path is against it.

/** @type {import('fumadocs-fortran').Config} */
export default {
  root: '..',
  sources: { dirs: ['examples/modern/src'] },
  // the HPC guards examples/modern uses, -D_OPENMP and -DUSE_MPI on the command line
  cpp: { macros: { _OPENMP: 1, USE_MPI: 1 } },
  output: {
    dir: 'docs/content/docs/showcase/modern',
    baseUrl: '/docs/showcase/modern',
    title: 'examples/modern',
    description: 'The reference generated for examples/modern: FORD, Doxygen and LAPACK comments, OpenMP, OpenACC '
      + 'and MPI.',
    // private entities too (--display public,protected,private)
    display: ['public', 'protected', 'private'],
  },
  repo: { url: 'https://github.com/Nevensky/fumadocs-fortran', rev: 'main' },
};
