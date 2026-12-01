A small project for test/check.test.mjs: two modules, src/kinds.f90 and src/solver.f90, which uses it, so that the
overview holds module cards and a dependency graph; solver's doc holds maths and a FORD note, which becomes a Callout.
fumadocs-fortran.config.mjs writes the reference to site/content/docs/api, and site/package.json makes site/ the
site's folder, which check --render imports @mdx-js/mdx, React and remark-gfm from.
