# fumadocs-fortran

Fortran API reference for [Fumadocs](https://www.fumadocs.dev/), the documentation framework by
[Fuma Nama](https://github.com/fuma-nama) that it extends. It reads your Fortran with its own parser, and the doc
comments the code already has in FORD, Doxygen or LAPACK style. It writes pages that your Fumadocs site builds with its
own, showing what high-performance computing (HPC) code uses: OpenMP, OpenACC, MPI and calls into BLAS, LAPACK and
ScaLAPACK.

fumadocs-fortran 0.1.0 installs from GitHub, and its pages, options and components can change in any 0.x version.

## Try it

In your Fumadocs site's folder, such as `docs/` beside the Fortran in `src/`:

```bash
npm install fumadocs-fortran
```

```bash
npx fumadocs-fortran init --root ..
```

`init` writes `fumadocs-fortran.config.mjs` in your project's top folder, and prints the next commands and the edits
your site needs. The commands add a script that generates the reference from the top folder, and run it:

```bash
npm pkg set scripts.reference="cd .. && fumadocs-fortran generate"
```

```bash
npm run reference
```

It writes the reference into the site's `content/docs/api`. Then make the edits `init` prints, as
[Get started](https://nevensky.github.io/fumadocs-fortran/docs/get-started/#source) does: without them the site does
not build.

## Documentation

The documentation is at [nevensky.github.io/fumadocs-fortran](https://nevensky.github.io/fumadocs-fortran/):

- [Get started](https://nevensky.github.io/fumadocs-fortran/docs/get-started/), with your Fumadocs site or a new one;
- [Showcase](https://nevensky.github.io/fumadocs-fortran/docs/showcase/), references generated for an example and for
  real libraries;
- [Changelog](https://nevensky.github.io/fumadocs-fortran/docs/changelog/), what each release changed;
- [For AI agents](https://nevensky.github.io/fumadocs-fortran/docs/agents/), the commands, invariants and exit codes,
  with links to the complete rules.

## Licence

MIT ([LICENSE](https://github.com/Nevensky/fumadocs-fortran/blob/main/LICENSE)), by
[Neven Golenić](https://github.com/Nevensky), who maintains it. The HPC registry and the code-block grammars hold
material from other projects under their own licences, given in
[registry/NOTICE](https://github.com/Nevensky/fumadocs-fortran/blob/main/registry/NOTICE) and
[shiki/NOTICE](https://github.com/Nevensky/fumadocs-fortran/blob/main/shiki/NOTICE).

## Cite, report, contribute

- Cite it with [CITATION.cff](https://github.com/Nevensky/fumadocs-fortran/blob/main/CITATION.cff), or GitHub's
  "Cite this repository".
- Report a problem in the [issues](https://github.com/Nevensky/fumadocs-fortran/issues), or one in the documentation
  with its [form](https://github.com/Nevensky/fumadocs-fortran/issues/new?template=documentation.yml).
- [docs/CONTRIBUTING.md](https://github.com/Nevensky/fumadocs-fortran/blob/main/docs/CONTRIBUTING.md) says how to
  work on the package and its documentation.
